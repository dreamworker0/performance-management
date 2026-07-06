import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { requireAdmin, requireRole, requireSuperAdmin, type AuthenticatedRequest } from '../middleware/auth.js';
import { auth } from '../lib/firebaseAdmin.js';
import { removeUserFromOrg } from '../services/userService.js';
import type { Request, Response, NextFunction } from 'express';

const router = Router();

const UserCreateSchema = z.object({
  id: z.string(), // Firebase Auth UID
  email: z.string().email(),
  name: z.string().min(1).max(50),
  // role·organizationId는 하위호환으로 받기만 하고 신뢰하지 않는다.
  // 정본은 joinOrganization(Functions)이 기록한 Firestore 가입 문서 — 아래 createUserHandler 참고.
  role: z.string().optional(),
  organizationId: z.string().optional(),
});

// 가입 문서에서 수용하는 역할 화이트리스트. 밖의 값(superAdmin 포함)은 employee로 강제.
const JOINABLE_ROLES = ['admin', 'teamLeader', 'employee', 'instructor', 'nutritionist'] as const;
type JoinableRole = (typeof JOINABLE_ROLES)[number];

// ── 내 정보 조회 ─────────────────────────────────────────────────
router.get('/me', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    const user = await prisma.user.findUnique({
      where: { id: r.uid },
      include: {
        organization: {
          select: { id: true, name: true, code: true, rolePermissionTemplates: true, mobilePagePermissionTemplates: true },
        },
      },
    });
    if (!user) { res.status(404).json({ error: '사용자를 찾을 수 없습니다.' }); return; }
    res.json(user);
  } catch (err) { next(err); }
});

// ── 내 FCM 푸시 토큰 저장/해제 ───────────────────────────────────
// 토큰 정본은 PG users.fcmToken (Firestore users 미러 제거, 2026-07-06).
const FcmTokenSchema = z.object({ fcmToken: z.string().min(10).max(512).nullable() });

router.patch('/me/fcm-token', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    const { fcmToken } = FcmTokenSchema.parse(req.body);
    await prisma.user.update({ where: { id: r.uid }, data: { fcmToken } });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// ── 같은 기관 멤버 라이트 조회 (모든 인증 사용자) ────────────────
// 사업별 담당 강사 표기 등 비기밀 용도. role/teamId만 노출, 연락처·status는 제외.
router.get('/members', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
    const users = await prisma.user.findMany({
      where: { organizationId: r.organizationId, status: 'active' },
      select: { id: true, name: true, role: true, teamId: true },
      orderBy: { name: 'asc' },
    });
    res.json(users);
  } catch (err) { next(err); }
});

// ── 내 기관 직원 목록 (관리자 / 팀장) ────────────────────────────
// 팀장은 자기 팀 소속 직원만 본다. 팀 미배정 팀장은 본인만.
router.get('/', requireRole('superAdmin', 'admin', 'teamLeader'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    const orgId = r.role === 'superAdmin'
      ? (req.query.organizationId as string | undefined)
      : r.organizationId ?? undefined;

    const teamFilter: Record<string, unknown> =
      r.role === 'teamLeader' ? (r.teamId ? { teamId: r.teamId } : { id: r.uid }) : {};

    const users = await prisma.user.findMany({
      where: { ...(orgId && { organizationId: orgId }), ...teamFilter },
      select: {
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
      },
      orderBy: { name: 'asc' },
    });
    res.json(users);
  } catch (err) { next(err); }
});

// ── 기관 행 보장 (Firestore → PostgreSQL 동기화 브리지) ──────────
// 기관 신청·승인 워크플로는 Firestore가 단일 소스(레거시 도메인)다.
// 초대 코드로 신규 가입할 때 joinOrganization(Functions)이 돌려준 Firestore 기관 id가
// PostgreSQL Organization 테이블에 없으면 User.organizationId FK가 깨져 가입이 500으로 실패한다.
// 따라서 가입 직전, 같은 id의 Organization 행이 없으면 Firestore 기관 문서를 읽어 1회 동기화한다.
// 반환: 동기화 성공/이미 존재 시 true, Firestore에도 기관이 없으면 false.
async function ensureOrganizationExists(organizationId: string): Promise<boolean> {
  const existing = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { id: true },
  });
  if (existing) return true;

  const { getFirestore } = await import('firebase-admin/firestore');
  const dbFs = getFirestore();
  const snap = await dbFs.collection('organizations').doc(organizationId).get();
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

// ── 사용자 등록 (초대 코드 가입 직후 자동 호출) ──────────────────
// `authenticate`(DB 사용자 조회)를 거치면 신규 사용자가 404로 막히므로,
// routes/index.ts에서 verifyToken만 적용한 채 이 핸들러를 직접 마운트한다.
//
// 신뢰 경계: body의 role·organizationId는 클라이언트가 중계한 값이라 신뢰하지 않는다.
// joinOrganization(Functions)이 기록한 Firestore users/{uid} 가입 문서를 서버가 직접
// 읽어 정본으로 삼는다 — Firestore rules가 클라이언트의 role·organizationId 기록을
// 차단하므로 이 문서는 서버만 쓸 수 있다. (docs/plans/2026-07-06-data-boundary-unify.md)
export async function createUserHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const r = req as Request & { uid: string };
    const data = UserCreateSchema.parse(req.body);

    // 본인 계정만 생성 가능
    if (data.id !== r.uid) {
      res.status(403).json({ error: '본인 계정만 생성할 수 있습니다.' }); return;
    }

    // Firestore 가입 문서(정본) 조회. 문서가 없으면 무소속 employee로 안전 폴백.
    const { getFirestore } = await import('firebase-admin/firestore');
    const joinSnap = await getFirestore().collection('users').doc(r.uid).get();
    const join = (joinSnap.exists ? joinSnap.data() : undefined) ?? {};

    const role: JoinableRole = (JOINABLE_ROLES as readonly string[]).includes(join.role as string)
      ? (join.role as JoinableRole)
      : 'employee';
    const organizationId =
      typeof join.organizationId === 'string' && join.organizationId ? join.organizationId : null;
    const name =
      typeof join.name === 'string' && join.name.trim()
        ? join.name.trim().slice(0, 50)
        : data.name;

    // 소속 기관이 PostgreSQL에 없으면 Firestore에서 동기화(없는 FK로 인한 500 방지).
    if (organizationId) {
      const ok = await ensureOrganizationExists(organizationId);
      if (!ok) {
        res.status(404).json({ error: '기관을 찾을 수 없습니다.' }); return;
      }
    }

    // 가입 문서의 teamId(사전 등록 배정)는 PG Team 존재·기관 일치 확인 후에만 반영.
    let teamId: string | null = null;
    if (organizationId && typeof join.teamId === 'string' && join.teamId) {
      const team = await prisma.team.findUnique({
        where: { id: join.teamId },
        select: { id: true, organizationId: true },
      });
      if (team && team.organizationId === organizationId) teamId = team.id;
    }

    const existing = await prisma.user.findUnique({ where: { id: r.uid } });

    if (!existing) {
      const user = await prisma.user.create({
        data: { id: r.uid, email: data.email, name, role, organizationId, teamId },
      });
      res.status(201).json(user); return;
    }

    if (existing.organizationId === organizationId) {
      // 같은 기관 재시도(멱등) — status를 유지해 차단(disabled/resigned) 우회를 막는다.
      const user = await prisma.user.update({ where: { id: r.uid }, data: { name } });
      res.status(201).json(user); return;
    }

    // 재가입(기관 이동): 소속·팀·역할 갱신, 이전 기관 기준 차단은 해제.
    // superAdmin은 기관 가입으로 강등되지 않는다.
    const user = await prisma.user.update({
      where: { id: r.uid },
      data: {
        organizationId,
        teamId,
        name,
        ...(existing.role !== 'superAdmin' && { role }),
        status: 'active',
        disabledAt: null,
      },
    });
    res.status(201).json(user);
  } catch (err) { next(err); }
}

// ── 기관 탈퇴 ("다른 기관으로 가입" / 더보기 페이지 기관 나가기) ──
// 차단(disabled/resigned) 사용자도 눌러 다른 기관에 재가입할 수 있어야 하므로
// authenticate 앞에 verifyToken으로 등록한다(routes/index.ts).
// 실제 처리(PG 초기화 + Firestore 미러 삭제)는 removeUserFromOrg 서비스 참고.
export async function leaveOrgHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const r = req as Request & { uid: string };
    const ok = await removeUserFromOrg(r.uid);
    if (!ok) { res.status(404).json({ error: '사용자를 찾을 수 없습니다.' }); return; }
    res.json({ ok: true });
  } catch (err) { next(err); }
}
router.post('/', createUserHandler);

// ── 초대 코드 가입 (Functions joinOrganization 이관, 2026-07-06) ──
// verifyToken(authenticate 앞) 등록 — DB 미등록 신규 사용자가 호출한다.
// 정본 배치: 멤버십·역할 판단 = PG, 초대 코드·기관 워크플로 = Firestore(Phase B에서 PG 이관).
// 클레임은 트리거 없이 여기서 직접 설정한다(setCustomClaims 트리거 대체).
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
    const upperCode = code.toUpperCase();

    const { getFirestore } = await import('firebase-admin/firestore');
    const dbFs = getFirestore();

    // 1) 초대 코드로 기관 검색 (승인된 기관만)
    const orgSnap = await dbFs
      .collection('organizations')
      .where('inviteCode', '==', upperCode)
      .where('status', '==', 'approved')
      .limit(1)
      .get();
    if (orgSnap.empty) {
      res.status(404).json({ error: '유효하지 않은 초대 코드입니다.' }); return;
    }
    const orgDoc = orgSnap.docs[0];
    const orgId = orgDoc.id;
    const orgData = (orgDoc.data() ?? {}) as Record<string, unknown>;
    const orgName = (orgData.name as string) || '';

    // 2) 기존 멤버십 검사 (정본: PG)
    const existing = await prisma.user.findUnique({ where: { id: r.uid } });
    if (existing?.organizationId) {
      if (existing.organizationId === orgId) {
        // 멱등 재시도 — 클레임만 보정하고 성공 응답
        await auth.setCustomUserClaims(r.uid, { role: existing.role, orgId });
        res.json({ success: true, orgId, orgName, role: existing.role }); return;
      }
      res.status(409).json({ error: '이미 기관에 소속되어 있습니다.' }); return;
    }

    // 3) PG 기관 행 보장 (FK 위반 방지)
    await ensureOrganizationExists(orgId);

    // 4) preRegistered 매칭 — 사전 등록된 이름·팀 승계
    let preRegName = '';
    let preRegTeamId = '';
    let preRegDocId = '';
    const preSnap = await dbFs
      .collection('organizations').doc(orgId)
      .collection('preRegistered')
      .where('email', '==', r.authEmail.toLowerCase())
      .get();
    if (!preSnap.empty) {
      const preDoc = preSnap.docs[0];
      const preData = (preDoc.data() ?? {}) as Record<string, unknown>;
      preRegName = (preData.name as string) || '';
      preRegTeamId = (preData.teamId as string) || '';
      preRegDocId = preDoc.id;
    }

    // 5) 역할 결정 — admin(또는 superAdmin)이 이미 있으면 employee, 없으면 admin (정본: PG)
    const memberCountBefore = await prisma.user.count({ where: { organizationId: orgId } });
    const hasAdmin = (await prisma.user.findFirst({
      where: { organizationId: orgId, role: { in: ['admin', 'superAdmin'] } },
      select: { id: true },
    })) !== null;
    const role: JoinableRole = hasAdmin ? 'employee' : 'admin';

    // 6) teamId 검증 (PG Team 존재·기관 일치)
    let teamId: string | null = null;
    if (preRegTeamId) {
      const team = await prisma.team.findUnique({
        where: { id: preRegTeamId },
        select: { id: true, organizationId: true },
      });
      if (team && team.organizationId === orgId) teamId = team.id;
    }

    const name = (preRegName || r.authName || r.authEmail.split('@')[0] || '사용자').slice(0, 50);

    // 7) PG 반영 — 신규 생성 또는 무소속 사용자(탈퇴 후 재가입) 갱신
    if (!existing) {
      await prisma.user.create({
        data: { id: r.uid, email: r.authEmail, name, role, organizationId: orgId, teamId },
      });
    } else {
      // 이전 기관 기준 차단은 해제, superAdmin은 강등하지 않는다
      await prisma.user.update({
        where: { id: r.uid },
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

    // 8) 클레임 직접 설정
    const claimRole = existing?.role === 'superAdmin' ? 'superAdmin' : role;
    await auth.setCustomUserClaims(r.uid, { role: claimRole, orgId });

    // 9) 매칭된 preRegistered 문서 삭제 (best-effort)
    if (preRegDocId) {
      try {
        await dbFs.collection('organizations').doc(orgId)
          .collection('preRegistered').doc(preRegDocId).delete();
      } catch (err) {
        console.warn('[join] 사전 등록 문서 삭제 실패:', err);
      }
    }

    // 10) 첫 멤버면 기관 문서에 스탬프 (trackFirstEmployee 대체, best-effort)
    if (memberCountBefore === 0 && claimRole !== 'superAdmin' && !orgData.firstEmployeeRegisteredAt) {
      try {
        const now = new Date();
        const rawBase = orgData.approvedAt ?? orgData.createdAt;
        const baseDate: Date | null = rawBase
          ? (typeof (rawBase as { toDate?: () => Date }).toDate === 'function'
              ? (rawBase as { toDate: () => Date }).toDate()
              : new Date(rawBase as string | number | Date))
          : null;
        const stamp: Record<string, unknown> = { firstEmployeeRegisteredAt: now };
        if (baseDate && !isNaN(baseDate.getTime())) {
          stamp.timeToFirstEmployeeDays = Math.max(
            0, Math.round((now.getTime() - baseDate.getTime()) / (1000 * 60 * 60 * 24)),
          );
        }
        await orgDoc.ref.update(stamp);
      } catch (err) {
        console.warn('[join] 첫 직원 기록 실패:', err);
      }
    }

    console.log(`[join] 가입 완료: uid=${r.uid}, orgId=${orgId}, role=${claimRole}`);
    res.status(201).json({ success: true, orgId, orgName, role: claimRole });
  } catch (err) { next(err); }
}

// ── 비활성 계정 복원 (슈퍼관리자 기관관리 — Functions restoreUser 이관) ──
// Auth re-enable + PG User 복원 + 클레임 설정. Firestore users 문서는 만들지 않는다.
const RestoreSchema = z.object({
  email: z.string().email(),
  organizationId: z.string().min(1),
  name: z.string().max(50).optional(),
});

router.post('/restore', requireSuperAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { email, organizationId, name } = RestoreSchema.parse(req.body);

    // 1) 대상 기관 승인 상태 검증 (워크플로 정본: Firestore — Phase B에서 PG 이관)
    const { getFirestore } = await import('firebase-admin/firestore');
    const orgSnap = await getFirestore().collection('organizations').doc(organizationId).get();
    if (!orgSnap.exists || (orgSnap.data() as { status?: string } | undefined)?.status !== 'approved') {
      res.status(404).json({ error: '유효하지 않은 기관입니다. 승인된 기관만 복원 대상이 됩니다.' });
      return;
    }

    // 2) Auth 계정 조회
    let authUser: { uid: string; disabled: boolean; displayName?: string };
    try {
      authUser = await auth.getUserByEmail(email);
    } catch (err) {
      if ((err as { code?: string }).code === 'auth/user-not-found') {
        res.status(404).json({ error: '해당 이메일로 등록된 계정이 없습니다.' });
        return;
      }
      throw err;
    }

    // 3) 이미 활성 + PG 소속 존재면 복원 불필요
    const pgUser = await prisma.user.findUnique({ where: { id: authUser.uid } });
    if (!authUser.disabled && pgUser?.organizationId) {
      res.status(409).json({ error: '이 계정은 이미 활성 상태입니다.' });
      return;
    }

    // 4) Auth re-enable
    if (authUser.disabled) {
      await auth.updateUser(authUser.uid, { disabled: false });
    }

    // 5) PG 기관 행 보장 + User 복원 (superAdmin 강등 방지)
    await ensureOrganizationExists(organizationId);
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

    console.log(`[restore] 계정 복원 완료: ${email} (uid: ${authUser.uid})`);
    res.json({ success: true, uid: authUser.uid, name: user.name ?? finalName, email });
  } catch (err) { next(err); }
});

// ── 직원 기관에서 제거 (슈퍼관리자 기관관리) ─────────────────────
// 계정 삭제(DELETE /users/:id)와 달리 소속만 비운다 — 초대 코드로 재가입 가능.
router.patch('/:id/remove-from-org', requireSuperAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const ok = await removeUserFromOrg(id);
    if (!ok) { res.status(404).json({ error: '사용자를 찾을 수 없습니다.' }); return; }
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// ── 역할 변경 (관리자) ───────────────────────────────────────────
router.patch('/:id/role', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    const { role } = z
      .object({ role: z.enum(['admin', 'teamLeader', 'employee', 'instructor', 'nutritionist']) })
      .parse(req.body);

    const id = req.params.id as string;
    const target = await prisma.user.findUnique({ where: { id } });
    if (!target) {
      res.status(404).json({ error: '사용자를 찾을 수 없습니다.' }); return;
    }
    // 기관 격리: 일반 admin은 같은 기관만. superAdmin은 교차 기관 허용.
    if (r.role !== 'superAdmin' && target.organizationId !== r.organizationId) {
      res.status(404).json({ error: '사용자를 찾을 수 없습니다.' }); return;
    }

    // 클레임 orgId는 항상 대상 본인의 기관으로 설정한다.
    // (superAdmin은 organizationId=null이므로 r.organizationId를 쓰면 클레임이 깨진다.)
    const orgId = target.organizationId;

    const updated = await prisma.user.update({ where: { id }, data: { role } });

    // Firebase Custom Claims 동기화 (users 미러 제거 후 클레임 쓰기는 전부 API 담당)
    await auth.setCustomUserClaims(id, { role, orgId });

    res.json(updated);
  } catch (err) { next(err); }
});

// ── 직원 완전 삭제 (관리자 및 슈퍼관리자) ──────────────────────────
router.delete('/:id', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const r = req as AuthenticatedRequest;

    // 1) 자기 자신 삭제 금지
    if (id === r.uid) {
      res.status(400).json({ error: '자기 자신은 삭제할 수 없습니다.' });
      return;
    }

    // 2) 대상 유저 조회
    const target = await prisma.user.findUnique({ where: { id } });
    if (!target) {
      res.status(404).json({ error: '사용자를 찾을 수 없습니다.' });
      return;
    }

    // 3) 기관 권한 검증 (superAdmin이 아니고 다른 기관일 때 403)
    if (r.role !== 'superAdmin' && target.organizationId !== r.organizationId) {
      res.status(403).json({ error: '다른 기관의 직원을 삭제할 권한이 없습니다.' });
      return;
    }

    // 4) PostgreSQL RDB 삭제
    await prisma.user.delete({ where: { id } });

    // 5) Firestore users 문서 삭제
    try {
      const { getFirestore } = await import('firebase-admin/firestore');
      const dbFs = getFirestore();
      await dbFs.collection('users').doc(id).delete();
    } catch (fsErr) {
      console.error(`[Firestore 삭제 실패 - 사용자 ${id}]:`, fsErr);
    }

    // 6) Firebase Auth 계정 삭제
    await auth.deleteUser(id);

    res.status(204).end();
  } catch (err) { next(err); }
});

const UserUpdateSchema = z.object({
  name: z.string().trim().min(1).max(50).optional(),
  role: z.enum(['admin', 'teamLeader', 'employee', 'instructor', 'nutritionist']).optional(),
  teamId: z.string().nullable().optional(),
  phone: z.string().trim().nullable().optional(),
  status: z.enum(['active', 'onLeave', 'resigned', 'disabled']).optional(),
});

// ── 직원 정보 통합 수정 (관리자 / 팀장) ───────────────────────────
// 팀장은 자기 팀 소속 직원의 연락처·상태·이름만 수정 가능.
// 직책(role)·소속 팀(teamId) 변경은 팀 경계를 바꾸는 권한 상승이라 관리자 전용.
router.patch('/:id', requireRole('superAdmin', 'admin', 'teamLeader'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    const { name, role, teamId, phone, status } = UserUpdateSchema.parse(req.body);
    const id = req.params.id as string;

    const target = await prisma.user.findUnique({ where: { id } });
    if (!target || target.organizationId !== r.organizationId) {
      res.status(404).json({ error: '사용자를 찾을 수 없습니다.' });
      return;
    }

    // 팀장 제약: 자기 팀원만, 직책·소속 팀 변경 불가
    if (r.role === 'teamLeader') {
      if (!r.teamId || target.teamId !== r.teamId) {
        res.status(403).json({ error: '자기 팀 소속 직원만 수정할 수 있습니다.' });
        return;
      }
      if (role !== undefined || teamId !== undefined) {
        res.status(403).json({ error: '직책·소속 팀 변경은 관리자만 할 수 있습니다.' });
        return;
      }
    }

    // teamId 유효성 확인
    if (teamId) {
      const team = await prisma.team.findUnique({ where: { id: teamId } });
      if (!team || team.organizationId !== r.organizationId) {
        res.status(400).json({ error: '유효하지 않은 부서/팀입니다.' });
        return;
      }
    }

    let disabledAtData: { disabledAt: Date | null } | undefined = undefined;
    if (status !== undefined) {
      const isBlocked = status === 'disabled' || status === 'resigned';
      disabledAtData = {
        disabledAt: isBlocked ? new Date() : null,
      };
    }

    const updated = await prisma.user.update({
      where: { id },
      data: {
        ...(name !== undefined && { name }),
        ...(role !== undefined && { role }),
        ...(teamId !== undefined && { teamId }),
        ...(phone !== undefined && { phone }),
        ...(status !== undefined && { status }),
        ...disabledAtData,
      },
    });

    // Firebase Custom Claims 동기화 (역할이 변경되었을 때만)
    if (role) {
      await auth.setCustomUserClaims(id, { role, orgId: r.organizationId });
    }

    res.json(updated);
  } catch (err) { next(err); }
});


// ── 관리자 메뉴 페이지 권한 설정 (관리자) ─────────────────────────────
const AdminPagePermissionLevelSchema = z.enum(['none', 'read', 'write']);

const ADMIN_PAGE_KEYS = [
  'dashboard', 'employees', 'clients', 'partners', 'categories',
  'records', 'enrollments', 'progress', 'master',
] as const;

// permissions:
//   객체 → 사용자 개별 override 저장
//   null → override 제거 (기관 직책 기본값 사용)
const PagePermissionsSchema = z.record(
  z.enum(ADMIN_PAGE_KEYS),
  AdminPagePermissionLevelSchema,
).nullable();

router.patch('/:id/page-permissions', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    const id = req.params.id as string;

    const { permissions } = z
      .object({ permissions: PagePermissionsSchema })
      .parse(req.body);

    // 대상 사용자 조회
    const target = await prisma.user.findUnique({ where: { id }, select: { id: true, role: true, organizationId: true } });
    if (!target || target.organizationId !== r.organizationId) {
      res.status(404).json({ error: '사용자를 찾을 수 없습니다.' });
      return;
    }

    // employee / instructor / nutritionist 역할에만 적용 가능
    if (target.role !== 'employee' && target.role !== 'instructor' && target.role !== 'nutritionist') {
      res.status(400).json({ error: '직원(employee/instructor/nutritionist) 역할에만 메뉴 권한을 설정할 수 있습니다.' });
      return;
    }

    const updated = await prisma.user.update({
      where: { id },
      data: { adminPagePermissions: permissions === null ? Prisma.JsonNull : permissions },
    });

    res.json(updated);
  } catch (err) { next(err); }
});

// ── 기관 직책별 권한 기본값 (관리자) ─────────────────────────────
const OVERRIDABLE_ROLES = ['employee', 'instructor', 'teamLeader', 'nutritionist'] as const;
const RolePermissionTemplatesSchema = z.record(
  z.enum(OVERRIDABLE_ROLES),
  z.record(z.enum(ADMIN_PAGE_KEYS), AdminPagePermissionLevelSchema),
);

router.get('/role-permissions', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(400).json({ error: '기관 정보가 없습니다.' }); return; }
    const org = await prisma.organization.findUnique({
      where: { id: r.organizationId },
      select: { rolePermissionTemplates: true },
    });
    res.json(org?.rolePermissionTemplates ?? {});
  } catch (err) { next(err); }
});

router.put('/role-permissions', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(400).json({ error: '기관 정보가 없습니다.' }); return; }
    const templates = RolePermissionTemplatesSchema.parse(req.body);
    const updated = await prisma.organization.update({
      where: { id: r.organizationId },
      data: { rolePermissionTemplates: templates },
      select: { rolePermissionTemplates: true },
    });
    res.json(updated.rolePermissionTemplates);
  } catch (err) { next(err); }
});

// ── 기관 직책별 핸드폰 화면 페이지 표시/숨김 기본값 (관리자) ──────
const MOBILE_PAGE_KEYS = ['today', 'input', 'my-records', 'stats'] as const;
const MobilePageVisibilitySchema = z.enum(['show', 'hide']);
const MobileRolePermissionTemplatesSchema = z.record(
  z.enum(OVERRIDABLE_ROLES),
  z.record(z.enum(MOBILE_PAGE_KEYS), MobilePageVisibilitySchema),
);

router.get('/mobile-permissions', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(400).json({ error: '기관 정보가 없습니다.' }); return; }
    const org = await prisma.organization.findUnique({
      where: { id: r.organizationId },
      select: { mobilePagePermissionTemplates: true },
    });
    res.json(org?.mobilePagePermissionTemplates ?? {});
  } catch (err) { next(err); }
});

router.put('/mobile-permissions', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(400).json({ error: '기관 정보가 없습니다.' }); return; }
    const templates = MobileRolePermissionTemplatesSchema.parse(req.body);
    const updated = await prisma.organization.update({
      where: { id: r.organizationId },
      data: { mobilePagePermissionTemplates: templates },
      select: { mobilePagePermissionTemplates: true },
    });
    res.json(updated.mobilePagePermissionTemplates);
  } catch (err) { next(err); }
});

export default router;

