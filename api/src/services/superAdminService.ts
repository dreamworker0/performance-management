import { prisma } from '../lib/prisma.js';
import { auth } from '../lib/firebaseAdmin.js';
import { logger } from '../lib/logger.js';

/**
 * 슈퍼관리자 계정 관리 서비스 — 정본은 PG users.role (Firestore users 미러 제거, 2026-07-06).
 * 승격/강등 시 클레임을 직접 갱신하고 감사 로그를 남긴다(과거 notifyRoleChange 트리거 대체).
 *
 * 라우트(routes/superAdmins.ts)는 게이트·파싱·호출·응답만 하고, 라우터 전체가
 * requireSuperAdmin 뒤에 마운트된다(routes/index.ts). 그래서 여기 쿼리에는
 * organizationId 조건이 없다 — 플랫폼 전체를 보는 것이 목적이고, orgIsolation
 * 기계 검사의 SUPER_ADMIN_ONLY 면제 목록에 라우트와 함께 이 파일도 올라가 있다.
 *
 * 3차 라운드 W4에서 옮겼고 쿼리·판정은 무변경이다. 4xx·5xx 는
 * { status, message } 로 throw하고 라우트가 같은 형태로 되돌린다.
 */

function auditLog(event: string, actorUid: string, targetUid: string, detail: Record<string, unknown> = {}) {
  // Cloud Logging에서 jsonPayload.event=super_admin_change 로 필터링 가능
  logger.info({
    event: 'super_admin_change',
    action: event,
    actorUid,
    targetUid,
    ...detail,
  }, '슈퍼관리자 권한 변경');
}

export async function listSuperAdmins() {
  return prisma.user.findMany({
    where: { role: 'superAdmin' },
    select: { id: true, name: true, email: true, createdAt: true },
    orderBy: { createdAt: 'asc' },
  });
}

export async function promoteSuperAdmin(actorUid: string, email: string) {
  // 대소문자만 다른 이메일 행이 둘 이상이면 누구를 올릴지 정하지 않고 거절한다.
  // 예전에는 findFirst가 아무 행이나 골라, 같은 이메일을 대소문자만 바꿔 등록해 둔 다른 계정이
  // 대신 슈퍼관리자가 될 수 있었다(2026-12-13 보안 점검 #2).
  const matches = await prisma.user.findMany({
    where: { email: { equals: email.trim(), mode: 'insensitive' } },
    take: 2,
  });
  if (matches.length > 1) {
    throw { status: 409, message: '같은 이메일로 가입된 계정이 여러 개라 승격할 수 없습니다. 개발 담당자에게 확인을 요청해주세요.' };
  }
  const target = matches[0];
  if (!target) {
    throw { status: 404, message: '해당 이메일로 가입된 사용자가 없습니다. 먼저 앱에 로그인해야 합니다.' };
  }
  if (target.role === 'superAdmin') {
    throw { status: 409, message: '이미 슈퍼관리자입니다.' };
  }

  const updated = await prisma.user.update({ where: { id: target.id }, data: { role: 'superAdmin' } });
  await auth.setCustomUserClaims(target.id, { role: 'superAdmin', orgId: target.organizationId });
  auditLog('promote', actorUid, target.id, { email, prevRole: target.role });

  return { id: updated.id, name: updated.name, email: updated.email };
}

export async function demoteSuperAdmin(actorUid: string, id: string) {
  if (id === actorUid) {
    throw { status: 400, message: '본인은 제거할 수 없습니다.' };
  }

  const target = await prisma.user.findFirst({ where: { id } });
  if (!target) {
    throw { status: 404, message: '슈퍼관리자를 찾을 수 없습니다.' };
  }

  if (target.role === 'superAdmin') {
    const count = await prisma.user.count({ where: { role: 'superAdmin' } });
    if (count <= 1) {
      throw { status: 400, message: '최소 1명의 슈퍼관리자가 필요합니다.' };
    }
    // PG(정본) 먼저 갱신 — API는 DB role을 읽으므로 이 시점부터 차단된다
    // (이 인스턴스는 즉시, 다른 인스턴스는 인증 캐시 TTL 30초 안에 — lib/authUserCache.ts).
    await prisma.user.update({ where: { id }, data: { role: 'employee' } });
  } else {
    // PG에서는 이미 강등된 대상 — 이전 시도에서 클레임·세션 회수가 실패한 건만
    // 재수행을 허용한다(멱등 재시도). 그 외에는 기존 동작대로 404.
    const fbUser = await auth.getUser(id).catch(() => null);
    if (fbUser?.customClaims?.role !== 'superAdmin') {
      throw { status: 404, message: '슈퍼관리자를 찾을 수 없습니다.' };
    }
  }

  try {
    await auth.setCustomUserClaims(id, { role: 'employee', orgId: target.organizationId });
    // 세션 즉시 회수 — 기존 ID 토큰의 superAdmin 클레임이 만료(최대 1시간)까지
    // Functions 등 토큰 기반 검사를 통과하는 창을 닫는다. 클라이언트의 30초
    // 토큰 체크가 user-token-expired를 감지해 자동 로그아웃된다.
    await auth.revokeRefreshTokens(id);
  } catch (claimErr) {
    // PG는 이미 강등됐으므로 데이터 접근은 차단된 상태.
    // 클레임·세션 회수만 실패 — 재시도가 필요함을 호출자에게 알린다.
    auditLog('demote_claims_or_revoke_failed', actorUid, id, {
      error: (claimErr as Error)?.message ?? String(claimErr),
    });
    throw { status: 500, message: '강등은 반영되었으나 세션 회수에 실패했습니다. 다시 시도해주세요.' };
  }
  auditLog('demote', actorUid, id);

  return { ok: true };
}
