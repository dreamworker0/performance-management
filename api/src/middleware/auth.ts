import type { Request, Response, NextFunction } from 'express';
import { auth } from '../lib/firebaseAdmin.js';
import { prisma } from '../lib/prisma.js';
import { resolveRolePermissions } from '../lib/pagePermissions.js';
import { maskEmail } from '../lib/mask.js';
import { clientIpOf } from '../lib/clientIp.js';
import { getCachedAuthUser, setCachedAuthUser, type CachedAuthUser } from '../lib/authUserCache.js';
import { getLogger } from './requestContext.js';
import type { AdminPageKey, AdminPagePermissions, RolePermissionTemplates } from '../lib/pagePermissions.js';

export type Role = 'superAdmin' | 'admin' | 'teamLeader' | 'employee' | 'instructor' | 'nutritionist';

export interface AuthenticatedRequest extends Request {
  uid: string;
  organizationId: string | null;
  role: Role;
  teamId: string | null;
  /** 해석 완료된 관리자 페이지 권한 (user override → org template → 기본값) */
  pagePermissions: AdminPagePermissions;
}

/** 슈퍼관리자 체험 모드에서 고를 수 있는 역할 — 화면(AuthGuard)이 보내는 다섯 가지. */
export const SA_TEST_ROLES = ['admin', 'teamLeader', 'employee', 'instructor', 'nutritionist'] as const;

/** 체험 모드를 적용하지 않는 본인 계정 경로 — 기관과 무관하게 슈퍼관리자 자신을 다룬다. */
const SA_TEST_SELF_PATHS = new Set(['/api/users/me', '/api/users/me/fcm-token']);

/** verifyToken이 주입하는 필드 — DB 미등록 사용자용 가입 라우트에서 사용 */
export interface TokenVerifiedRequest extends Request {
  uid: string;
  /** 토큰의 확인된 이메일 (없거나 확인 안 됐으면 null — 익명·미확인 등) */
  authEmail: string | null;
  /** 토큰의 표시 이름 */
  authName: string;
  /** 로그인 프로바이더 (google.com / anonymous / ...) */
  authProvider: string;
}

/**
 * Firebase 토큰만 검증해 req.uid(+이메일·표시이름·프로바이더)를 채우는 경량 미들웨어.
 * DB 미등록 사용자도 통과하므로 신규 가입 라우트(POST /api/users, /users/join) 전용으로만 사용.
 */
export async function verifyToken(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json({ error: '인증 토큰이 없습니다.' });
    return;
  }
  const token = authHeader.slice(7);
  try {
    // checkRevoked=true: 이 미들웨어만 거치는 라우트(가입·초대 코드 가입·기관 신청·탈퇴)는
    // PG 사용자 조회가 없어, 서명만 보면 삭제·폐기된 사용자의 남은 토큰(최대 1시간)으로
    // 다시 가입할 수 있었다. 호출 빈도가 낮은 경로라 Auth 조회 1회의 비용은 무시할 만하다.
    // (authenticate는 PG role·status로 차단하므로 서명 검증만 유지한다.)
    const decoded = await auth.verifyIdToken(token, true);
    const r = req as TokenVerifiedRequest;
    r.uid = decoded.uid;
    // 이메일은 확인된 것만 믿는다. 이메일·비밀번호 로그인이 켜져 있으면 남의 이메일로 계정을 만들어
    // 확인 안 된 이메일이 든 토큰을 받을 수 있다 — 그 값으로 가입·신청·초대 코드 매칭을 하면
    // 남을 사칭할 수 있다(2026-12-13 보안 점검 #2·#3). 구글 로그인은 항상 email_verified=true다.
    r.authEmail = decoded.email && decoded.email_verified === true ? decoded.email : null;
    r.authName = (decoded.name as string | undefined) ?? '';
    r.authProvider = decoded.firebase?.sign_in_provider ?? '';
    next();
  } catch (err) {
    const code = (err as { code?: string })?.code ?? 'unknown';
    getLogger(req).error({ code, err: (err as Error)?.message }, 'verifyToken — Firebase Auth 검증 실패');
    res.status(401).json({ error: '유효하지 않은 토큰입니다.' });
  }
}

export async function authenticate(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json({ error: '인증 토큰이 없습니다.' });
    return;
  }

  const token = authHeader.slice(7);
  try {
    // checkRevoked=false(기본값): JWT 서명만 검증. 역할은 아래에서 PG(정본)로 읽으므로
    // 강등·퇴사가 반영된다 — 쓰기가 일어난 인스턴스는 즉시, 나머지 인스턴스는 캐시 TTL(30초) 안에.
    // 사용자 삭제 감지는 클라이언트 30초 체크 담당.
    const decoded = await auth.verifyIdToken(token);
    // 30초 캐시 — 보안과 맞바꾼 범위는 lib/authUserCache.ts 머리 주석 참고.
    let user: CachedAuthUser | null | undefined = getCachedAuthUser(decoded.uid);
    if (!user) {
      user = await prisma.user.findUnique({
        where: { id: decoded.uid },
        select: {
          id: true, role: true, organizationId: true, status: true, teamId: true,
          adminPagePermissions: true,
          organization: { select: { status: true, rolePermissionTemplates: true } },
        },
      });
      if (user) setCachedAuthUser(user);
    }

    if (!user) {
      // DB 미등록 = 신규 사용자(아직 초대 코드를 입력하지 않은 상태).
      // 404로 반환해 클라이언트가 가입 흐름(/invite)으로 라우팅하도록 한다.
      // 403은 "접근 차단"(비활성/퇴사) 의미로 보존.
      res.status(404).json({ error: '등록되지 않은 사용자입니다.' });
      return;
    }

    if (user.status === 'disabled' || user.status === 'resigned') {
      res.status(403).json({ error: '비활성화되었거나 퇴사 처리된 계정입니다. 관리자에게 문의하세요.' });
      return;
    }

    const r = req as AuthenticatedRequest;
    r.uid = user.id;
    r.role = user.role as Role;
    // 삭제(soft delete)된 기관 소속은 무소속으로 취급한다 — 기관 데이터 접근을 차단하고
    // 초대 코드 재가입을 유도. 30일 내 기관이 복구되면 접근도 함께 복귀한다.
    // (과거 Firestore에선 org 삭제 시 users 문서를 지워 차단하던 동작의 PG 대응)
    r.organizationId = user.organization?.status === 'deleted' ? null : user.organizationId;
    r.teamId = user.teamId;
    r.pagePermissions = resolveRolePermissions(
      r.role,
      user.adminPagePermissions as AdminPagePermissions | null,
      user.organization?.rolePermissionTemplates as RolePermissionTemplates | null,
    );

    // 슈퍼관리자 체험 모드(테스트 모드) 지원 — 2026-10-17 권한 감사 결정 #22·#23으로 좁혔다.
    //   ① 역할 값은 화면이 고르는 다섯 가지만 받는다(SA_TEST_ROLES). 그 밖은 400.
    //   ② 임시 소속은 데모 기관(SA_TEST_ORG_ID, 승인 상태)뿐이다. 예전에는 "가장 먼저 승인된
    //      기관" — 실제 고객 기관일 가능성이 높은 곳 — 의 이용자 데이터를 그대로 열었다.
    //      설정이 없거나 그 기관이 승인 상태가 아니면 503으로 닫는다(fail-closed).
    //   ③ 조회(GET·HEAD)만 한다. 그 밖의 메서드는 403.
    // 본인 계정 경로(SA_TEST_SELF_PATHS)는 기관과 무관하게 슈퍼관리자 자신을 다루므로 적용하지
    // 않는다 — 데모 기관이 없을 때 /users/me 가 막히면 화면이 "차단된 계정"으로 보고 로그아웃한다.
    const saTestRole = req.headers['x-sa-test-role'] as string | undefined;
    const path = (req.originalUrl ?? '').split('?')[0] ?? '';
    if (user.role === 'superAdmin' && saTestRole && !SA_TEST_SELF_PATHS.has(path)) {
      if (!(SA_TEST_ROLES as readonly string[]).includes(saTestRole)) {
        res.status(400).json({ error: '지원하지 않는 체험 역할입니다.' });
        return;
      }
      const demoOrgId = process.env.SA_TEST_ORG_ID;
      const demoOrg = demoOrgId
        ? await prisma.organization.findFirst({
          where: { id: demoOrgId, status: 'approved' },
          select: { id: true },
        })
        : null;
      if (!demoOrg) {
        res.status(503).json({ error: '체험 모드용 데모 기관이 설정되지 않았습니다. 체험 모드를 끄고 이용해주세요.' });
        return;
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.status(403).json({ error: '체험 모드에서는 조회만 할 수 있습니다. 체험 모드를 끄고 다시 시도해주세요.' });
        return;
      }
      r.role = saTestRole as Role;
      // 체험 역할의 시스템 기본 권한으로 재해석 (개인 override·기관 템플릿 미적용)
      r.pagePermissions = resolveRolePermissions(r.role, null, null);
      r.organizationId = demoOrg.id;
      r.teamId = null;
      // 감사 로그 — 슈퍼관리자가 타 기관 데이터를 어떤 역할로 조회/변경했는지 추적.
      // Cloud Logging에서 jsonPayload.event=sa_test_mode 로 필터링 가능.
      // GET(조회)도 타 기관 이용자 PII 열람 경로이므로 전 메서드를 기록한다.
      getLogger(req).info({
        event: 'sa_test_mode',
        uid: user.id,
        email: maskEmail(decoded.email),
        assumedRole: saTestRole,
        organizationId: r.organizationId,
        method: req.method,
        path: req.originalUrl,
        // req.ip 는 Firebase Hosting 의 IP다 — 실제 클라이언트는 lib/clientIp.ts 규칙으로 고른다.
        ip: clientIpOf(req),
      }, '슈퍼관리자 테스트 모드로 타 기관 접근');
    }

    next();
  } catch (err) {
    const code = (err as { code?: string })?.code ?? 'unknown';
    getLogger(req).error({ code, err: (err as Error)?.message }, 'authenticate — Firebase Auth 검증 실패');
    res.status(401).json({ error: '유효하지 않은 토큰입니다.' });
  }
}

/**
 * 슈퍼관리자 전용 라우트 보호
 */
export function requireSuperAdmin(req: Request, res: Response, next: NextFunction): void {
  const r = req as AuthenticatedRequest;
  if (r.role !== 'superAdmin') {
    res.status(403).json({ error: '슈퍼관리자 권한이 필요합니다.' });
    return;
  }
  next();
}

/**
 * 기관 관리자 이상 권한 보호 (superAdmin, admin)
 * — 하위 호환을 위해 유지. 신규 코드는 requireRole 사용 권장.
 */
export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const r = req as AuthenticatedRequest;
  if (r.role !== 'superAdmin' && r.role !== 'admin') {
    res.status(403).json({ error: '관리자 권한이 필요합니다.' });
    return;
  }
  next();
}

/**
 * 일반화 역할 게이트 — 허용 역할 목록 중 하나여야 통과.
 * 예: requireRole('superAdmin','admin','teamLeader')
 */
export function requireRole(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const r = req as AuthenticatedRequest;
    if (!roles.includes(r.role)) {
      res.status(403).json({ error: '권한이 없습니다.' });
      return;
    }
    next();
  };
}

/**
 * 관리자 페이지 권한(none/read/write)의 서버 집행 게이트.
 * — superAdmin/admin/teamLeader: 항상 통과 (프론트 해석과 동일).
 * — 그 외: 해석된 pagePermissions에서 요구 레벨을 만족해야 통과.
 *   level 생략 시 GET/HEAD는 read, 나머지 메서드는 write를 요구한다.
 *   pagePermissions 미주입(authenticate 미경유) 시 거부 (fail-closed).
 */
export function requirePagePermission(page: AdminPageKey, level?: 'read' | 'write') {
  return (req: Request, res: Response, next: NextFunction): void => {
    const r = req as AuthenticatedRequest;
    if (r.role === 'superAdmin' || r.role === 'admin' || r.role === 'teamLeader') {
      next();
      return;
    }
    const need = level ?? (req.method === 'GET' || req.method === 'HEAD' ? 'read' : 'write');
    const have = r.pagePermissions?.[page] ?? 'none';
    const ok = have === 'write' || (have === 'read' && need === 'read');
    if (!ok) {
      res.status(403).json({ error: '페이지 접근 권한이 없습니다.', page });
      return;
    }
    next();
  };
}

/**
 * 복수 페이지 권한 중 하나라도 만족하면 통과 — 여러 화면이 공유하는 API용.
 * 예: 이용자 조회는 이용자 화면(read) 또는 실적 화면(read) 권한이 있으면 허용.
 */
export function requireAnyPagePermission(...grants: [AdminPageKey, 'read' | 'write'][]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const r = req as AuthenticatedRequest;
    if (r.role === 'superAdmin' || r.role === 'admin' || r.role === 'teamLeader') {
      next();
      return;
    }
    for (const [page, need] of grants) {
      const have = r.pagePermissions?.[page] ?? 'none';
      if (have === 'write' || (have === 'read' && need === 'read')) {
        next();
        return;
      }
    }
    res.status(403).json({ error: '페이지 접근 권한이 없습니다.' });
  };
}

/**
 * 카테고리(사업) 트리에 대한 역할 스코프 필터.
 * — instructor / teamLeader: 다음 중 하나를 만족하는 leaf만
 *     1) assignedUserIds에 본인 uid 포함 (개인 담당)
 *     2) instructorUserIds에 본인 uid 포함 (담당 강사)
 *     3) assignedTeamIds에 본인 teamId 포함 (팀 담당)
 *     4) assignedUserIds·assignedTeamIds·instructorUserIds 모두 빈 배열 (담당자 미지정 = 전원 허용)
 *   instructor는 개인 담당 강사 시점, teamLeader는 팀 담당 시점이 본질이지만
 *   두 역할 모두 "본인/본인 팀이 관여하는 사업"이라는 같은 의미라 동일 필터를 공유한다.
 * — 그 외: 기관 전체
 *
 * 반환값을 prisma where에 spread해서 사용한다.
 *   const scope = await scopeCategoriesForRole(orgId, role, uid);
 *   prisma.category.findMany({ where: { organizationId: orgId, ...scope } });
 */
/**
 * 사업 단위 접근이 '담당(배정) 범위'로 제한되는 역할인가.
 * 관리자·슈퍼관리자만 기관 전체 사업을 다룬다.
 *
 * 예전에는 담당 검사를 instructor·teamLeader에만 걸어, employee·nutritionist는
 * 화면에 안 보이는(myScope로 좁혀진) 남의 담당 사업에도 API로 실적을 쓸 수 있었다.
 * 목록(읽기)은 좁고 쓰기는 열린 불일치였다.
 *
 * 주의: 목록·집계 조회 범위를 정하는 scopeCategoriesForRole은 아직 instructor·teamLeader만
 * 좁힌다. 그쪽을 같이 좁히면 직원이 보던 실적 목록·통계 숫자가 줄어드는 정책 변경이라
 * 분리했다 — 필요해지면 따로 결정한다.
 */
export function isCategoryScopedRole(role: Role): boolean {
  return role !== 'admin' && role !== 'superAdmin';
}

export async function scopeCategoriesForRole(
  organizationId: string,
  role: Role,
  uid: string,
  fiscalYear?: number,
  teamId?: string | null,
): Promise<Record<string, unknown>> {
  if (role !== 'instructor' && role !== 'teamLeader') return {};

  // 본인 teamId 조회 — 미들웨어가 넘겨주면(null=팀 없음 포함) 추가 쿼리 없음.
  // 예전에는 null 도 "모름"으로 봐서 팀 없는 팀장·강사가 호출마다 한 번 더 왕복했다.
  let resolvedTeamId = teamId ?? null;
  if (teamId === undefined && prisma.user) {
    const user = await prisma.user.findUnique({
      where: { id: uid },
      select: { teamId: true },
    });
    resolvedTeamId = user?.teamId ?? null;
  }

  // 담당 leaf 필터: 개인 담당 OR 담당 강사 OR 팀 담당 OR 미지정(전원 허용)
  const orConditions: Record<string, unknown>[] = [
    { assignedUserIds: { has: uid } },
    { instructorUserIds: { has: uid } },
    // 담당자/팀/강사 모두 미지정 = 전원 허용
    {
      AND: [
        { assignedUserIds: { isEmpty: true } },
        { assignedTeamIds: { isEmpty: true } },
        { instructorUserIds: { isEmpty: true } },
      ],
    },
  ];
  // 팀에 소속된 경우만 팀 조건 추가
  if (resolvedTeamId) {
    orConditions.push({ assignedTeamIds: { has: resolvedTeamId } });
  }

  const leafWhere: Record<string, unknown> = {
    organizationId,
    isLeaf: true,
    OR: orConditions,
  };
  if (fiscalYear !== undefined) leafWhere.fiscalYear = fiscalYear;

  const leaves = await prisma.category.findMany({
    where: leafWhere as never,
    select: { id: true, path: true, fiscalYear: true },
  });
  const ids = leaves.map((c) => c.id);
  // 조상 카테고리 ID 도 모은다(트리 뷰 표시용). 같은 회계연도 안에서만.
  const ancestorKeys = new Map<string, Set<string>>(); // fiscalYear → set of paths
  for (const l of leaves) {
    const parts = l.path.split('/').filter(Boolean);
    let acc = '';
    if (!ancestorKeys.has(String(l.fiscalYear))) {
      ancestorKeys.set(String(l.fiscalYear), new Set());
    }
    const set = ancestorKeys.get(String(l.fiscalYear))!;
    for (let i = 0; i < parts.length - 1; i++) {
      acc += '/' + parts[i];
      set.add(acc);
    }
  }
  const ancestorIds: string[] = [];
  for (const [yr, paths] of ancestorKeys.entries()) {
    if (paths.size === 0) continue;
    const ancestors = await prisma.category.findMany({
      where: {
        organizationId,
        fiscalYear: Number(yr),
        path: { in: Array.from(paths) },
      },
      select: { id: true },
    });
    ancestorIds.push(...ancestors.map((a) => a.id));
  }
  return { id: { in: [...ids, ...ancestorIds] } };
}

/**
 * 실적 row에 대한 수정·삭제 가능 여부.
 * — superAdmin/admin/teamLeader: 항상 가능
 * — 그 외(employee·instructor·nutritionist): createdById === uid 일 때만
 */
export function canEditRecord(
  record: { createdById: string },
  req: AuthenticatedRequest,
): boolean {
  if (req.role === 'superAdmin' || req.role === 'admin' || req.role === 'teamLeader') {
    return true;
  }
  return record.createdById === req.uid;
}

import type { Category } from '@prisma/client';

/**
 * 특정 카테고리에 대한 접근 권한(조회/진척률/출석부 조회 등)을 검증한다.
 * — admin·superAdmin: 모두 허용.
 * — 그 외(teamLeader·instructor·employee·nutritionist): 본인이 담당자/팀/강사인 사업(또는 미지정 사업)만
 *   가능(isCategoryScopedRole). 목록 범위를 정하는 scopeCategoriesForRole 과 기준이 다르다 — 그 함수 주석 참고.
 * 권한이 없거나 카테고리가 없는 경우 에러를 throw한다.
 */
export async function checkCategoryAccess(
  categoryId: string,
  organizationId: string,
  role: Role,
  uid: string,
  /**
   * 호출자가 이미 알고 있는 teamId. authenticate가 요청마다 채워 두므로 넘겨주면
   * 아래의 users 재조회를 건너뛴다. undefined면 "모름"이라 직접 조회한다
   * (null은 "팀 없음"이라는 확정된 값이므로 조회하지 않는다).
   */
  teamId?: string | null,
): Promise<Category> {
  const category = await prisma.category.findFirst({
    where: { id: categoryId, organizationId }
  });

  if (!category) {
    throw Object.assign(new Error('사업을 찾을 수 없습니다.'), { status: 404 });
  }

  if (isCategoryScopedRole(role)) {
    const isPersonalAssignee = category.assignedUserIds.includes(uid);
    const isInstructor = category.instructorUserIds.includes(uid);
    const isUnassigned =
      category.assignedUserIds.length === 0 &&
      category.assignedTeamIds.length === 0 &&
      category.instructorUserIds.length === 0;

    if (!isPersonalAssignee && !isInstructor && !isUnassigned) {
      let resolvedTeamId = teamId;
      if (resolvedTeamId === undefined) {
        const user = await prisma.user.findUnique({
          where: { id: uid },
          select: { teamId: true }
        });
        resolvedTeamId = user?.teamId ?? null;
      }
      if (!resolvedTeamId || !category.assignedTeamIds.includes(resolvedTeamId)) {
        throw Object.assign(new Error('담당 사업이 아닙니다.'), { status: 403 });
      }
    }
  }

  return category;
}

