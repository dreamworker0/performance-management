import { prisma } from '../lib/prisma.js';
import { auth } from '../lib/firebaseAdmin.js';
import { mirrorOrgUpdate } from './organizationService.js';
import { findPreRegisteredForJoin, normalizeEmail } from './preRegisteredService.js';
import type { Logger } from '../lib/logger.js';
import { logger as rootLogger } from '../lib/logger.js';

/** 가입 문서에서 수용하는 역할 화이트리스트. 밖의 값(superAdmin 포함)은 employee로 강제. */
export const JOINABLE_ROLES = ['admin', 'teamLeader', 'employee', 'instructor', 'nutritionist'] as const;
export type JoinableRole = (typeof JOINABLE_ROLES)[number];

/** 라우트가 그대로 응답으로 바꿀 수 있는 4xx. errorHandler가 status를 읽어 매핑한다. */
function httpError(status: number, message: string): Error & { status: number } {
  return Object.assign(new Error(message), { status });
}

/** 직원 목록 화면이 쓰는 필드. 연락처·상태가 포함되므로 관리자 경로에서만 쓴다. */
const STAFF_SELECT = {
  id: true,
  email: true,
  name: true,
  role: true,
  organizationId: true,
  teamId: true,
  phone: true,
  status: true,
  disabledAt: true,
  createdAt: true,
  adminPagePermissions: true,
} as const;


/**
 * 기관 탈퇴(본인)·직원 제거(슈퍼관리자) 공통 처리.
 *
 * 정본인 PostgreSQL의 소속을 비우고, Custom Claims를 직접 초기화한다
 * (setCustomClaims 트리거 제거 이후 클레임 쓰기는 전부 API가 담당).
 * Firestore users/{uid} 잔존 문서도 삭제한다 — 미러 제거 과도기의 정리이며
 * 문서가 없으면 no-op. status는 active로 되돌린다 — 기관을 떠나면 그 기관
 * 기준 차단은 무의미하다. 생성했던 실적 등 데이터는 이전 기관에 보존된다.
 *
 * 클레임 초기화·Firestore 삭제 실패는 throw한다 — 삼키면 이전 기관 접근
 * 권한(클레임)이 남거나 재가입이 막힌 채 성공으로 보인다.
 * (PG를 먼저 갱신하므로 재시도는 멱등.)
 *
 * `rejectBlocked`는 본인 탈퇴 경로에서 켠다. 퇴사·비활성 사용자가 스스로 탈퇴하면
 * 차단이 풀린 채 같은 초대 코드로 재가입할 수 있어 403으로 막는다(차단 우회 방지).
 * 이 경우 기관 이동은 원래 기관 관리자가 내보내는 경로로만 가능하다.
 *
 * @returns 대상 사용자가 없으면 false (호출측에서 404 처리)
 */
export async function removeUserFromOrg(
  uid: string,
  options: { rejectBlocked?: boolean } = {},
): Promise<boolean> {
  const existing = await prisma.user.findUnique({ where: { id: uid }, select: { id: true, status: true } });
  if (!existing) return false;
  // authenticate가 차단하는 두 상태와 같은 기준이다(onLeave는 차단 대상이 아니다).
  if (options.rejectBlocked && (existing.status === 'disabled' || existing.status === 'resigned')) {
    throw httpError(403, '차단된 계정은 직접 기관을 떠날 수 없습니다. 기관 관리자에게 문의해 주세요.');
  }

  await prisma.user.update({
    where: { id: uid },
    data: { organizationId: null, teamId: null, status: 'active', disabledAt: null },
  });

  await auth.setCustomUserClaims(uid, {});

  const { getFirestore } = await import('firebase-admin/firestore');
  await getFirestore().collection('users').doc(uid).delete();
  return true;
}

// ── 조회 ────────────────────────────────────────────────────────

/**
 * 내 정보. 무소속(기관을 나간·삭제된 기관 소속)도 조회할 수 있어야 한다 —
 * 프론트 useAuth가 organizationId=null을 보고 초대 페이지로 보낸다.
 */
export async function getMyProfile(uid: string) {
  return prisma.user.findUnique({
    where: { id: uid },
    include: {
      organization: {
        select: { id: true, name: true, code: true, rolePermissionTemplates: true, mobilePagePermissionTemplates: true },
      },
    },
  });
}

/** FCM 푸시 토큰 저장/해제. 정본은 PG users.fcmToken (Firestore 미러 제거, 2026-07-06). */
export async function saveFcmToken(uid: string, fcmToken: string | null) {
  await prisma.user.update({ where: { id: uid }, data: { fcmToken } });
}

/** 같은 기관 멤버 라이트 조회 — 사업별 담당 강사 표기 등 비기밀 용도. */
export async function listOrgMembersLite(organizationId: string) {
  return prisma.user.findMany({
    where: { organizationId, status: 'active' },
    select: { id: true, name: true, role: true, teamId: true },
    orderBy: { name: 'asc' },
  });
}

/**
 * 직원 목록. 팀장은 자기 팀만, 팀 미배정 팀장은 본인만 본다.
 * take 상한은 사고 방지용 안전망 — 한 기관 직원 수는 수십 명 규모다.
 */
export async function listStaff(params: {
  organizationId: string;
  role: string;
  teamId: string | null;
  uid: string;
}) {
  const teamFilter: Record<string, unknown> =
    params.role === 'teamLeader'
      ? (params.teamId ? { teamId: params.teamId } : { id: params.uid })
      : {};

  return prisma.user.findMany({
    where: { organizationId: params.organizationId, ...teamFilter },
    select: STAFF_SELECT,
    orderBy: { name: 'asc' },
    take: 500,
  });
}

// ── 가입·등록 ───────────────────────────────────────────────────

/**
 * 기관 행 보장 (Firestore → PostgreSQL 동기화 브리지).
 *
 * 기관 신청·승인 워크플로가 Firestore에 남아 있던 시절의 잔재다. 초대 코드로 가입할 때
 * Firestore 기관 id가 PG Organization에 없으면 User.organizationId FK가 깨져 가입이
 * 500으로 실패한다. 그래서 가입 직전 1회 동기화한다.
 *
 * @returns Firestore에도 기관이 없으면 false
 */
export async function ensureOrganizationExists(organizationId: string): Promise<boolean> {
  const existing = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { id: true },
  });
  if (existing) return true;

  const { getFirestore } = await import('firebase-admin/firestore');
  const snap = await getFirestore().collection('organizations').doc(organizationId).get();
  if (!snap.exists) return false;

  const d = snap.data() ?? {};
  const name = ((d.name as string) || '이름 미정 기관').slice(0, 100);
  const baseCode = ((d.inviteCode as string) || organizationId.slice(0, 8)).toUpperCase().slice(0, 20);

  try {
    await prisma.organization.upsert({
      where: { id: organizationId },
      update: {},
      create: { id: organizationId, name, code: baseCode },
    });
  } catch (err) {
    // code는 unique 제약 — 다른 기관이 같은 초대 코드를 이미 쓰는 드문 경우 id 조각을 붙여 유일화.
    if ((err as { code?: string }).code === 'P2002') {
      const uniqueCode = `${baseCode}-${organizationId.slice(0, 4)}`.toUpperCase().slice(0, 20);
      await prisma.organization.upsert({
        where: { id: organizationId },
        update: {},
        create: { id: organizationId, name, code: uniqueCode },
      });
    } else {
      throw err;
    }
  }
  return true;
}

/** 가입 문서의 teamId는 PG Team 존재·기관 일치를 확인한 뒤에만 반영한다. */
async function resolveTeamId(candidate: unknown, organizationId: string): Promise<string | null> {
  if (typeof candidate !== 'string' || !candidate) return null;
  const team = await prisma.team.findFirst({
    where: { id: candidate, organizationId },
    select: { id: true, organizationId: true },
  });
  return team && team.organizationId === organizationId ? team.id : null;
}

/**
 * 사용자 등록 (초대 코드 가입 직후 자동 호출).
 *
 * 신뢰 경계: body의 role·organizationId는 클라이언트가 중계한 값이라 신뢰하지 않는다.
 * joinOrganization이 기록한 Firestore users/{uid} 가입 문서를 서버가 직접 읽어 정본으로
 * 삼는다 — Firestore rules가 클라이언트의 role·organizationId 기록을 차단하므로
 * 이 문서는 서버만 쓸 수 있다. (docs/plans/2026-07-06-data-boundary-unify.md)
 */
export async function registerUser(params: { uid: string; email: string; fallbackName: string }) {
  const { uid, email, fallbackName } = params;

  const { getFirestore } = await import('firebase-admin/firestore');
  const joinSnap = await getFirestore().collection('users').doc(uid).get();
  const join = (joinSnap.exists ? joinSnap.data() : undefined) ?? {};

  const role: JoinableRole = (JOINABLE_ROLES as readonly string[]).includes(join.role as string)
    ? (join.role as JoinableRole)
    : 'employee';
  const organizationId =
    typeof join.organizationId === 'string' && join.organizationId ? join.organizationId : null;
  const name =
    typeof join.name === 'string' && join.name.trim() ? join.name.trim().slice(0, 50) : fallbackName;

  // 소속 기관이 PG에 없으면 Firestore에서 동기화(없는 FK로 인한 500 방지).
  if (organizationId && !(await ensureOrganizationExists(organizationId))) {
    throw httpError(404, '기관을 찾을 수 없습니다.');
  }

  const teamId = organizationId ? await resolveTeamId(join.teamId, organizationId) : null;
  const existing = await prisma.user.findUnique({ where: { id: uid } });

  if (!existing) {
    return prisma.user.create({ data: { id: uid, email, name, role, organizationId, teamId } });
  }

  if (existing.organizationId === organizationId) {
    // 같은 기관 재시도(멱등) — status를 유지해 차단(disabled/resigned) 우회를 막는다.
    return prisma.user.update({ where: { id: uid }, data: { name } });
  }

  // 재가입(기관 이동): 소속·팀·역할 갱신, 이전 기관 기준 차단은 해제.
  // superAdmin은 기관 가입으로 강등되지 않는다.
  return prisma.user.update({
    where: { id: uid },
    data: {
      organizationId,
      teamId,
      name,
      ...(existing.role !== 'superAdmin' && { role }),
      status: 'active',
      disabledAt: null,
    },
  });
}

/**
 * 초대 코드 가입 (Functions joinOrganization 이관, 2026-07-06).
 *
 * 정본 배치: 초대 코드·멤버십·역할 판단·사전 등록 = PG.
 * (사전 등록은 2026-10-14에 Firestore에서 옮겼다)
 * 클레임은 트리거 없이 여기서 직접 설정한다(setCustomClaims 트리거 대체).
 */
export async function joinOrganizationByCode(params: {
  uid: string;
  email: string;
  displayName?: string;
  code: string;
  log?: Logger;
}) {
  const { uid, email, displayName, code } = params;
  const log = params.log ?? rootLogger;
  const upperCode = code.toUpperCase();

  // 1) 초대 코드로 기관 검색 (승인된 기관만) — 정본: PG
  const org = await prisma.organization.findFirst({
    where: { inviteCode: upperCode, status: 'approved', purgedAt: null },
  });
  if (!org) throw httpError(404, '유효하지 않은 초대 코드입니다.');
  const orgId = org.id;

  // 2) 기존 멤버십 검사 (정본: PG)
  const existing = await prisma.user.findUnique({ where: { id: uid } });
  if (existing?.organizationId) {
    if (existing.organizationId === orgId) {
      // 멱등 재시도 — 클레임만 보정하고 성공 응답.
      // alreadyMember로 알려 라우트가 201이 아니라 200을 내게 한다(기존 동작 유지).
      await auth.setCustomUserClaims(uid, { role: existing.role, orgId });
      return { orgId, orgName: org.name, role: existing.role, alreadyMember: true };
    }
    throw httpError(409, '이미 기관에 소속되어 있습니다.');
  }

  // 3) 사전 등록 매칭 — 이름·팀 승계 (정본: PG)
  const preReg = await findPreRegisteredForJoin(orgId, email);
  const preRegName = preReg?.name ?? '';
  const preRegTeamId = preReg?.teamId ?? '';

  // 4) 역할 결정 (정본: PG) — admin(또는 superAdmin)이 없을 때만 admin 후보가 된다.
  //    예전에는 admin이 없으면 누구든 admin이 됐다(신청자보다 먼저 가입하거나, admin이 모두
  //    떠난 뒤 직원이 탈퇴·재가입). 그래서 admin 자동 부여는 기관 신청자 본인(uid 또는 신청
  //    이메일 일치)으로 좁힌다. 신청 정보가 없는 기존 기관은 첫 가입자(멤버 0명)만 admin.
  //    그 밖의 admin 공백은 슈퍼관리자가 역할을 지정해 메운다.
  const memberCountBefore = await prisma.user.count({ where: { organizationId: orgId } });
  const hasAdmin = (await prisma.user.findFirst({
    where: { organizationId: orgId, role: { in: ['admin', 'superAdmin'] } },
    select: { id: true },
  })) !== null;
  const isApplicant = (org.applicantUid != null && org.applicantUid === uid)
    || (!!org.applicantEmail && org.applicantEmail.toLowerCase() === email.toLowerCase());
  const isLegacyFirstMember = org.applicantUid == null && !org.applicantEmail && memberCountBefore === 0;
  const role: JoinableRole = !hasAdmin && (isApplicant || isLegacyFirstMember) ? 'admin' : 'employee';

  const teamId = await resolveTeamId(preRegTeamId, orgId);
  const name = (preRegName || displayName || email.split('@')[0] || '사용자').slice(0, 50);

  // 5) PG 반영 — 신규 생성 또는 무소속 사용자(탈퇴 후 재가입) 갱신.
  //    승계한 사전 등록 행은 같은 트랜잭션에서 지운다 — 예전(Firestore)에는 best-effort 삭제라
  //    실패하면 가입한 사람이 "가입 대기"로 계속 남았다.
  await prisma.$transaction(async (tx) => {
    if (!existing) {
      await tx.user.create({
        data: { id: uid, email, name, role, organizationId: orgId, teamId },
      });
    } else {
      // 이전 기관 기준 차단은 해제, superAdmin은 강등하지 않는다
      await tx.user.update({
        where: { id: uid },
        data: {
          organizationId: orgId,
          teamId,
          name,
          ...(existing.role !== 'superAdmin' && { role }),
          status: 'active',
          disabledAt: null,
        },
      });
    }
    if (preReg) {
      await tx.preRegisteredEmployee.deleteMany({
        where: { organizationId: orgId, email: normalizeEmail(email) },
      });
    }
  });

  // 6) 클레임 직접 설정
  const claimRole = existing?.role === 'superAdmin' ? 'superAdmin' : role;
  await auth.setCustomUserClaims(uid, { role: claimRole, orgId });

  // 7) 첫 멤버면 기관에 스탬프 (trackFirstEmployee 대체 — PG 정본 + FS 미러, best-effort)
  if (memberCountBefore === 0 && claimRole !== 'superAdmin' && !org.firstEmployeeRegisteredAt) {
    try {
      const now = new Date();
      const baseDate = org.approvedAt ?? org.createdAt;
      const stamp: { firstEmployeeRegisteredAt: Date; timeToFirstEmployeeDays?: number } = {
        firstEmployeeRegisteredAt: now,
      };
      if (baseDate && !isNaN(baseDate.getTime())) {
        stamp.timeToFirstEmployeeDays = Math.max(
          0, Math.round((now.getTime() - baseDate.getTime()) / (1000 * 60 * 60 * 24)),
        );
      }
      await prisma.organization.update({ where: { id: orgId }, data: stamp });
      await mirrorOrgUpdate(orgId, stamp);
    } catch (err) {
      log.warn({ err }, '가입 — 첫 직원 기록 실패');
    }
  }

  return { orgId, orgName: org.name, role: claimRole, alreadyMember: false };
}

/**
 * 비활성 계정 복원 (슈퍼관리자 기관관리 — Functions restoreUser 이관).
 * Auth re-enable + PG User 복원 + 클레임 설정. Firestore users 문서는 만들지 않는다.
 */
export async function restoreUser(params: { email: string; organizationId: string; name?: string }) {
  const { email, organizationId, name } = params;

  // 1) 대상 기관 승인 상태 검증 (정본: PG)
  const targetOrg = await prisma.organization.findFirst({
    where: { id: organizationId, status: 'approved', purgedAt: null },
    select: { id: true },
  });
  if (!targetOrg) {
    throw httpError(404, '유효하지 않은 기관입니다. 승인된 기관만 복원 대상이 됩니다.');
  }

  // 2) Auth 계정 조회
  let authUser: { uid: string; disabled: boolean; displayName?: string };
  try {
    authUser = await auth.getUserByEmail(email);
  } catch (err) {
    if ((err as { code?: string }).code === 'auth/user-not-found') {
      throw httpError(404, '해당 이메일로 등록된 계정이 없습니다.');
    }
    throw err;
  }

  // 3) 이미 활성 + PG 소속 존재면 복원 불필요
  const pgUser = await prisma.user.findUnique({ where: { id: authUser.uid } });
  if (!authUser.disabled && pgUser?.organizationId) {
    throw httpError(409, '이 계정은 이미 활성 상태입니다.');
  }

  // 4) Auth re-enable
  if (authUser.disabled) {
    await auth.updateUser(authUser.uid, { disabled: false });
  }

  // 5) User 복원 (superAdmin 강등 방지)
  const finalName = (name || authUser.displayName || email.split('@')[0] || '사용자').slice(0, 50);
  const restoreRole = pgUser?.role === 'superAdmin' ? 'superAdmin' : 'employee';
  const user = await prisma.user.upsert({
    where: { id: authUser.uid },
    create: { id: authUser.uid, email, name: finalName, role: 'employee', organizationId },
    update: {
      organizationId,
      name: finalName,
      status: 'active',
      disabledAt: null,
      ...(restoreRole !== 'superAdmin' && { role: 'employee' }),
    },
  });

  // 6) 클레임 설정
  await auth.setCustomUserClaims(authUser.uid, { role: restoreRole, orgId: organizationId });

  return { uid: authUser.uid, name: user.name ?? finalName, email };
}

// ── 변경·삭제 ───────────────────────────────────────────────────

/**
 * superAdmin 계정은 직원 관리 경로(역할 변경·정보 수정·삭제)로 바꾸지 않는다.
 *
 * superAdmin 도 기관에 가입할 수 있고 승격해도 소속이 남는다(superAdminService.promoteSuperAdmin).
 * 그래서 그 기관 admin 의 "같은 기관" 조건을 통과해 운영자를 강등·차단·삭제할 수 있었다
 * (2026-10-17 권한 감사). 슈퍼관리자 변경은 마지막 1명 보호와 세션 회수가 있는
 * /api/super-admins 한 곳에서만 한다 — superAdmin 행위자도 마찬가지다.
 */
function assertNotSuperAdminTarget(target: { role: string }): void {
  if (target.role === 'superAdmin') {
    throw httpError(403, '슈퍼관리자 계정은 슈퍼관리자 관리 화면에서만 바꿀 수 있습니다.');
  }
}

/** 로그인을 막는 재직 상태 — authenticate 가 403 으로 거른다. 휴직(onLeave)은 로그인된다. */
const BLOCKED_STATUSES = ['disabled', 'resigned'] as const;
const isBlockedStatus = (s: string | null | undefined) => (BLOCKED_STATUSES as readonly string[]).includes(s ?? '');

/**
 * 기관에는 로그인할 수 있는 admin 이 최소 1명 남아야 한다.
 *
 * 대상이 지금 활성 admin 이고 이번 변경으로 admin 이 아니게 되면(역할 변경·차단·삭제) 대상을 뺀
 * 활성 admin 을 세어 0 이면 409 다. 자기 강등도 같은 규칙이다 — 예전에는 마지막 admin 이 스스로
 * 내려가거나 superAdmin 이 지워 기관이 관리자 없이 남았다(2026-10-17 권한 감사).
 * 두 admin 이 동시에 서로를 내리는 경쟁은 막지 않는다(드물고, superAdmin 이 복구할 수 있다).
 */
async function assertKeepsActiveAdmin(target: { id: string; role: string; status: string | null; organizationId: string | null }) {
  if (target.role !== 'admin' || isBlockedStatus(target.status) || !target.organizationId) return;
  const others = await prisma.user.count({
    where: {
      organizationId: target.organizationId,
      role: 'admin',
      status: { notIn: [...BLOCKED_STATUSES] },
      id: { not: target.id },
    },
  });
  if (others === 0) {
    throw httpError(409, '기관의 마지막 관리자입니다. 다른 관리자를 먼저 지정한 뒤 다시 시도해주세요.');
  }
}

/** 팀장이 정보를 고칠 수 있는 직책 — 자기보다 아래뿐이다. 다른 팀장·admin 은 관리자 몫이다. */
const TEAM_LEADER_EDITABLE_ROLES: readonly string[] = ['employee', 'instructor', 'nutritionist'];

/** 역할 변경. 기관 격리: 일반 admin은 같은 기관만, superAdmin은 교차 기관 허용. */
export async function changeUserRole(params: {
  targetId: string;
  role: JoinableRole;
  actorRole: string;
  actorOrganizationId: string | null;
}) {
  const { targetId, role, actorRole, actorOrganizationId } = params;

  // superAdmin 만 기관 경계를 넘는다. 나머지는 쿼리 조건으로 자기 기관에 묶는다.
  const target = await prisma.user.findFirst({
    where: { id: targetId, ...(actorRole === 'superAdmin' ? {} : { organizationId: actorOrganizationId }) },
  });
  if (!target) throw httpError(404, '사용자를 찾을 수 없습니다.');
  if (actorRole !== 'superAdmin' && target.organizationId !== actorOrganizationId) {
    throw httpError(404, '사용자를 찾을 수 없습니다.');
  }
  assertNotSuperAdminTarget(target);
  if (role !== 'admin') await assertKeepsActiveAdmin(target);

  const updated = await prisma.user.update({ where: { id: targetId, organizationId: target.organizationId }, data: { role } });

  // 클레임 orgId는 항상 대상 본인의 기관으로 설정한다.
  // (superAdmin은 organizationId=null이므로 actor 기준으로 쓰면 클레임이 깨진다.)
  await auth.setCustomUserClaims(targetId, { role, orgId: target.organizationId });

  return updated;
}

/** 직원 완전 삭제 — PG + Firestore 문서 + Auth 계정. */
export async function deleteUserCompletely(params: {
  targetId: string;
  actorUid: string;
  actorRole: string;
  actorOrganizationId: string | null;
  log?: Logger;
}) {
  const { targetId, actorUid, actorRole, actorOrganizationId } = params;
  const log = params.log ?? rootLogger;

  if (targetId === actorUid) throw httpError(400, '자기 자신은 삭제할 수 없습니다.');

  // superAdmin 만 기관 경계를 넘는다. 나머지는 쿼리 조건으로 자기 기관에 묶는다.
  const target = await prisma.user.findFirst({
    where: { id: targetId, ...(actorRole === 'superAdmin' ? {} : { organizationId: actorOrganizationId }) },
  });
  if (!target) throw httpError(404, '사용자를 찾을 수 없습니다.');
  if (actorRole !== 'superAdmin' && target.organizationId !== actorOrganizationId) {
    throw httpError(403, '다른 기관의 직원을 삭제할 권한이 없습니다.');
  }
  assertNotSuperAdminTarget(target);
  await assertKeepsActiveAdmin(target);

  await prisma.user.delete({ where: { id: targetId, organizationId: target.organizationId } });

  // Firestore 잔존 문서 정리는 best-effort — 없으면 no-op이고, 실패해도 삭제는 끝났다.
  try {
    const { getFirestore } = await import('firebase-admin/firestore');
    await getFirestore().collection('users').doc(targetId).delete();
  } catch (fsErr) {
    log.error({ err: fsErr, userId: targetId }, 'Firestore 사용자 문서 삭제 실패');
  }

  await auth.deleteUser(targetId);
}

export interface UserProfilePatch {
  name?: string;
  role?: JoinableRole;
  teamId?: string | null;
  phone?: string | null;
  status?: 'active' | 'onLeave' | 'resigned' | 'disabled';
}

/**
 * 직원 정보 통합 수정 (관리자 / 팀장).
 * 팀장은 자기 팀 소속 직원의 연락처·상태·이름만 수정 가능 —
 * 직책·소속 팀 변경은 팀 경계를 바꾸는 권한 상승이라 관리자 전용.
 * 팀장이 고치는 대상은 자기보다 아래 직책(employee·instructor·nutritionist)이고, 자기 자신은
 * 이름·연락처만 고친다 — 예전에는 같은 팀에 속한 admin 을 차단해 관리자를 잠글 수 있었다.
 *
 * 응답과 함께 바뀌기 전 역할을 돌려준다 — 라우트가 역할 변경 감사 로그를 남기는 데 쓴다.
 */
export async function updateUserProfile(params: {
  targetId: string;
  patch: UserProfilePatch;
  actorUid: string;
  actorRole: string;
  actorOrganizationId: string | null;
  actorTeamId: string | null;
}) {
  const { targetId, patch, actorUid, actorRole, actorOrganizationId, actorTeamId } = params;
  const { name, role, teamId, phone, status } = patch;

  // User.organizationId 는 nullable 이라 actorOrganizationId 가 null 이면 IS NULL 로 걸린다 —
  // 아래 비교(target.organizationId !== actorOrganizationId)와 같은 의미를 쿼리로 옮긴 것.
  const target = await prisma.user.findFirst({ where: { id: targetId, organizationId: actorOrganizationId } });
  if (!target || target.organizationId !== actorOrganizationId) {
    throw httpError(404, '사용자를 찾을 수 없습니다.');
  }
  assertNotSuperAdminTarget(target);

  if (actorRole === 'teamLeader') {
    if (!actorTeamId || target.teamId !== actorTeamId) {
      throw httpError(403, '자기 팀 소속 직원만 수정할 수 있습니다.');
    }
    if (role !== undefined || teamId !== undefined) {
      throw httpError(403, '직책·소속 팀 변경은 관리자만 할 수 있습니다.');
    }
    const isSelf = target.id === actorUid;
    if (!isSelf && !TEAM_LEADER_EDITABLE_ROLES.includes(target.role)) {
      throw httpError(403, '팀장은 직원·강사·영양사 정보만 수정할 수 있습니다.');
    }
    if (isSelf && status !== undefined) {
      throw httpError(403, '본인의 재직 상태는 관리자만 바꿀 수 있습니다.');
    }
  }

  if (teamId) {
    // 무소속 행위자(null)는 어떤 팀도 가질 수 없다 — undefined 를 넘기면 Prisma 가 조건을 지워
    // 격리가 사라지므로, 쿼리 없이 곧바로 불일치로 처리한다.
    const team = actorOrganizationId
      ? await prisma.team.findFirst({ where: { id: teamId, organizationId: actorOrganizationId } })
      : null;
    if (!team || team.organizationId !== actorOrganizationId) {
      throw httpError(400, '유효하지 않은 부서/팀입니다.');
    }
  }

  if ((role !== undefined && role !== 'admin') || isBlockedStatus(status)) {
    await assertKeepsActiveAdmin(target);
  }

  // 차단 상태로 바뀌는 순간을 남긴다 — 복원 시 되돌린다.
  const disabledAtData =
    status === undefined
      ? undefined
      : { disabledAt: status === 'disabled' || status === 'resigned' ? new Date() : null };

  const updated = await prisma.user.update({
    where: { id: targetId, organizationId: actorOrganizationId },
    data: {
      ...(name !== undefined && { name }),
      ...(role !== undefined && { role }),
      ...(teamId !== undefined && { teamId }),
      ...(phone !== undefined && { phone }),
      ...(status !== undefined && { status }),
      ...disabledAtData,
    },
  });

  // Firebase Custom Claims 동기화.
  // Firestore·Storage 규칙은 PG가 아니라 클레임(orgId·role)만 보므로, 차단 상태면 클레임을 비우고
  // 세션을 회수해야 퇴사자가 규칙 기반 자원에 계속 접근하지 못한다. 이미 차단된 대상에 같은 요청을
  // 다시 보내도 회수를 되풀이해 실패 뒤 재시도가 가능하다.
  try {
    if (isBlockedStatus(status)) {
      await auth.setCustomUserClaims(targetId, {});
      await auth.revokeRefreshTokens(targetId);
    } else if (role || (status !== undefined && isBlockedStatus(target.status))) {
      await auth.setCustomUserClaims(targetId, { role: updated.role, orgId: target.organizationId });
    }
  } catch (claimErr) {
    // PG는 이미 반영됐으므로 API 접근은 authenticate가 막는다. 클레임·세션만 어긋난 상태.
    rootLogger.error({ err: claimErr, userId: targetId, status }, '직원 상태 변경 후 클레임 동기화 실패');
    throw httpError(500, '변경은 반영되었으나 로그인 권한 정리에 실패했습니다. 다시 시도해주세요.');
  }

  return { user: updated, previousRole: target.role };
}
