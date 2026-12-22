import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin, requireRole, requireSuperAdmin, type AuthenticatedRequest } from '../middleware/auth.js';
import { recordAudit, AuditAction } from '../services/auditLogService.js';
import {
  removeUserFromOrg,
  getMyProfile,
  saveFcmToken,
  listOrgMembersLite,
  listStaff,
  registerUser,
  joinOrganizationByCode,
  restoreUser,
  changeUserRole,
  deleteUserCompletely,
  updateUserProfile,
} from '../services/userService.js';
import { listPreRegistered, createPreRegistered, deletePreRegistered } from '../services/preRegisteredService.js';
import { registerPermissionRoutes } from './usersPermissionRoutes.js';
import type { Request, Response, NextFunction } from 'express';
import { getLogger } from '../middleware/requestContext.js';
import { maskEmail } from '../lib/mask.js';

// 이 파일은 HTTP 관심사만 다룬다 — 입력 검증(zod), 권한 게이트, 상태 코드, 응답.
// 데이터 접근·도메인 규칙은 전부 services/userService.ts에 있다.
// (서비스가 던지는 { status, message } 에러는 errorHandler가 그대로 매핑한다.)
const router = Router();

const ROLE_ENUM = z.enum(['admin', 'teamLeader', 'employee', 'instructor', 'nutritionist']);

const UserCreateSchema = z.object({
  id: z.string(), // Firebase Auth UID
  // 하위호환으로 받기만 하고 쓰지 않는다 — 저장하는 이메일은 토큰의 이메일이다(createUserHandler).
  email: z.string().optional(),
  name: z.string().min(1).max(50),
  // role·organizationId는 하위호환으로 받기만 하고 신뢰하지 않는다.
  // 정본은 가입 문서 — userService.registerUser 참고.
  role: z.string().optional(),
  organizationId: z.string().optional(),
});

// ── 내 정보 조회 ─────────────────────────────────────────────────
// 무소속(기관을 나간·삭제된 기관 소속) 사용자도 호출할 수 있어야 한다 —
// 프론트 useAuth가 이 응답(organizationId=null)으로 초대 페이지 라우팅을 결정한다.
// orgGuard는 무소속을 403으로 막으므로 index.ts에서 orgGuard **앞**에 등록한다.
// (403은 useAuth가 "차단된 계정"으로 해석해 강제 로그아웃 → 로그인 루프)
export async function meHandler(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const r = req as AuthenticatedRequest;
    const user = await getMyProfile(r.uid);
    if (!user) { res.status(404).json({ error: '사용자를 찾을 수 없습니다.' }); return; }
    res.json(user);
  } catch (err) { next(err); }
}
router.get('/me', meHandler);

// ── 내 FCM 푸시 토큰 저장/해제 ───────────────────────────────────
const FcmTokenSchema = z.object({ fcmToken: z.string().min(10).max(512).nullable() });

router.patch('/me/fcm-token', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    const { fcmToken } = FcmTokenSchema.parse(req.body);
    await saveFcmToken(r.uid, fcmToken);
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// ── 같은 기관 멤버 라이트 조회 (모든 인증 사용자) ────────────────
// role/teamId만 노출, 연락처·status는 제외.
router.get('/members', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
    res.json(await listOrgMembersLite(r.organizationId));
  } catch (err) { next(err); }
});

// ── 내 기관 직원 목록 (관리자 / 팀장) ────────────────────────────
router.get('/', requireRole('superAdmin', 'admin', 'teamLeader'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    // superAdmin은 쿼리로 기관을 지정할 수 있다. 지정이 없으면 자기 기관으로 떨어지고,
    // 그마저 없으면 거부한다 — 예전에는 where가 비어 전 기관 사용자의 email·phone이
    // 상한 없이 나갔다. 관리자 화면은 orgId 없이 호출하므로 superAdmin이 그 화면을
    // 열기만 해도 플랫폼 전체 명부가 됐다.
    const orgId = r.role === 'superAdmin'
      ? ((req.query.organizationId as string | undefined) || r.organizationId || undefined)
      : r.organizationId ?? undefined;

    if (!orgId) {
      res.status(400).json({ error: '조회할 기관(organizationId)을 지정해주세요.' });
      return;
    }

    res.json(await listStaff({
      organizationId: orgId,
      role: r.role,
      teamId: r.teamId,
      uid: r.uid,
    }));
  } catch (err) { next(err); }
});

// ── 직원 사전 등록 (가입 전 명단) ─────────────────────────────────
// Firestore rules(preRegistered)와 같은 기준: 읽기는 관리자·팀장(직원 관리 화면이
// FULL_ACCESS_ONLY_PAGES 라 다른 역할은 화면이 없다), 쓰기는 관리자만.
// 가입하지 않은 사람의 이름·이메일이라 일반 직원에게 열지 않는다.
const PreRegisteredCreateSchema = z.object({
  name: z.string().trim().min(1).max(50),
  email: z.string().trim().email().max(255),
  teamId: z.string().min(1).nullable().optional(),
});

router.get('/pre-registered', requireRole('superAdmin', 'admin', 'teamLeader'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
    res.json(await listPreRegistered(r.organizationId));
  } catch (err) { next(err); }
});

router.post('/pre-registered', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
    res.status(201).json(await createPreRegistered(r.organizationId, PreRegisteredCreateSchema.parse(req.body)));
  } catch (err) { next(err); }
});

router.delete('/pre-registered/:id', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
    await deletePreRegistered(r.organizationId, req.params.id as string);
    res.status(204).end();
  } catch (err) { next(err); }
});

// ── 사용자 등록 (초대 코드 가입 직후 자동 호출) ──────────────────
// `authenticate`(DB 사용자 조회)를 거치면 신규 사용자가 404로 막히므로,
// routes/index.ts에서 verifyToken만 적용한 채 이 핸들러를 직접 마운트한다.
export async function createUserHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const r = req as Request & { uid: string; authEmail?: string | null; authProvider?: string };
    const data = UserCreateSchema.parse(req.body);

    // 본인 계정만 생성 가능
    if (data.id !== r.uid) {
      res.status(403).json({ error: '본인 계정만 생성할 수 있습니다.' }); return;
    }
    // 이메일은 구글이 확인해 준 토큰 값만 쓴다. 예전에는 body의 email을 그대로 저장해,
    // 남의 이메일로 계정을 먼저 만들어 진짜 주인의 가입을 막거나(이메일 유일 제약),
    // 슈퍼관리자가 그 이메일로 승격할 때 엉뚱한 계정이 승격될 수 있었다(2026-12-13 보안 점검 #2).
    if (r.authProvider === 'anonymous' || !r.authEmail) {
      res.status(403).json({ error: 'Google 계정으로 로그인 후 다시 시도해주세요.' }); return;
    }

    const user = await registerUser({ uid: r.uid, email: r.authEmail, fallbackName: data.name });
    res.status(201).json(user);
  } catch (err) { next(err); }
}
router.post('/', createUserHandler);

// ── 기관 탈퇴 ("다른 기관으로 가입" / 더보기 페이지 기관 나가기) ──
// 차단(disabled/resigned) 사용자도 눌러 다른 기관에 재가입할 수 있어야 하므로
// authenticate 앞에 verifyToken으로 등록한다(routes/index.ts).
export async function leaveOrgHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const r = req as Request & { uid: string };
    const ok = await removeUserFromOrg(r.uid, { rejectBlocked: true });
    if (!ok) { res.status(404).json({ error: '사용자를 찾을 수 없습니다.' }); return; }
    res.json({ ok: true });
  } catch (err) { next(err); }
}

// ── 초대 코드 가입 (Functions joinOrganization 이관, 2026-07-06) ──
// verifyToken(authenticate 앞) 등록 — DB 미등록 신규 사용자가 호출한다.
const JoinSchema = z.object({ code: z.string().min(5).max(20) });

export async function joinOrgHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const r = req as Request & {
      uid: string; authEmail?: string | null; authName?: string; authProvider?: string;
    };

    // 익명 사용자 차단
    if (r.authProvider === 'anonymous' || !r.authEmail) {
      res.status(403).json({ error: 'Google 계정으로 로그인 후 다시 시도해주세요.' }); return;
    }

    const { code } = JoinSchema.parse(req.body);
    const log = getLogger(req);

    const result = await joinOrganizationByCode({
      uid: r.uid,
      email: r.authEmail,
      displayName: r.authName,
      code,
      log,
    });

    const { alreadyMember, ...payload } = result;
    log.info(
      { event: 'join', uid: r.uid, orgId: payload.orgId, role: payload.role, alreadyMember },
      alreadyMember ? '기관 가입 — 멱등 재시도' : '기관 가입 완료',
    );
    // 이미 그 기관 소속이면 새로 만든 것이 없으므로 200, 신규 가입은 201.
    res.status(alreadyMember ? 200 : 201).json({ success: true, ...payload });
  } catch (err) { next(err); }
}

// ── 비활성 계정 복원 (슈퍼관리자 기관관리) ───────────────────────
const RestoreSchema = z.object({
  email: z.string().email(),
  organizationId: z.string().min(1),
  name: z.string().max(50).optional(),
});

router.post('/restore', requireSuperAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const input = RestoreSchema.parse(req.body);
    const result = await restoreUser(input);

    getLogger(req).info(
      { event: 'restore', email: maskEmail(result.email), uid: result.uid },
      '계정 복원 완료',
    );
    res.json({ success: true, ...result });
  } catch (err) { next(err); }
});

// ── 직원 기관에서 제거 (슈퍼관리자 기관관리) ─────────────────────
// 계정 삭제(DELETE /users/:id)와 달리 소속만 비운다 — 초대 코드로 재가입 가능.
router.patch('/:id/remove-from-org', requireSuperAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const ok = await removeUserFromOrg(req.params.id as string);
    if (!ok) { res.status(404).json({ error: '사용자를 찾을 수 없습니다.' }); return; }
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// ── 역할 변경 (관리자) ───────────────────────────────────────────
router.patch('/:id/role', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    const { role } = z.object({ role: ROLE_ENUM }).parse(req.body);
    const targetId = req.params.id as string;

    const updated = await changeUserRole({
      targetId,
      role,
      actorRole: r.role,
      actorOrganizationId: r.organizationId,
    });

    // 권한 상승은 그 자체로 다른 모든 행위의 전제가 된다 — 누가 누구를 무엇으로
    // 바꿨는지 남는다. 역할 값은 PII가 아니므로 metadata에 그대로 적는다.
    await recordAudit({
      organizationId: r.organizationId,
      action: AuditAction.USER_ROLE_CHANGE,
      actorUid: r.uid,
      targetType: 'User',
      targetId,
      metadata: { newRole: role, actorRole: r.role },
    });

    res.json(updated);
  } catch (err) { next(err); }
});

// ── 직원 완전 삭제 (관리자 및 슈퍼관리자) ──────────────────────────
router.delete('/:id', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;

    await deleteUserCompletely({
      targetId: req.params.id as string,
      actorUid: r.uid,
      actorRole: r.role,
      actorOrganizationId: r.organizationId,
      log: getLogger(req),
    });

    res.status(204).end();
  } catch (err) { next(err); }
});

// ── 직원 정보 통합 수정 (관리자 / 팀장) ───────────────────────────
const UserUpdateSchema = z.object({
  name: z.string().trim().min(1).max(50).optional(),
  role: ROLE_ENUM.optional(),
  teamId: z.string().nullable().optional(),
  phone: z.string().trim().nullable().optional(),
  status: z.enum(['active', 'onLeave', 'resigned', 'disabled']).optional(),
});

router.patch('/:id', requireRole('superAdmin', 'admin', 'teamLeader'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    const patch = UserUpdateSchema.parse(req.body);

    const targetId = req.params.id as string;
    const { user, previousRole } = await updateUserProfile({
      targetId,
      patch,
      actorUid: r.uid,
      actorRole: r.role,
      actorOrganizationId: r.organizationId,
      actorTeamId: r.teamId,
    });

    // 직원 수정 화면은 역할을 이 경로로 바꾼다 — /:id/role 과 같은 감사 기록을 남긴다(절대 규칙 9).
    // 같은 역할을 다시 보낸 경우는 권한 변경이 아니므로 남기지 않는다.
    if (patch.role !== undefined && patch.role !== previousRole) {
      await recordAudit({
        organizationId: r.organizationId,
        action: AuditAction.USER_ROLE_CHANGE,
        actorUid: r.uid,
        targetType: 'User',
        targetId,
        metadata: { newRole: patch.role, previousRole, actorRole: r.role, source: 'profile' },
      });
    }

    res.json(user);
  } catch (err) { next(err); }
});

// 권한 관리 라우트(페이지·직책·핸드폰 표시)는 usersPermissionRoutes.ts로 분리.
// 같은 router에 같은 순서로 등록해 동작을 그대로 유지한다.
registerPermissionRoutes(router);

export default router;
