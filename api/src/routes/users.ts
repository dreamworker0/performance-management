import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { requireAdmin, type AuthenticatedRequest } from '../middleware/auth.js';
import { auth } from '../lib/firebaseAdmin.js';
import type { Request, Response, NextFunction } from 'express';

const router = Router();

const UserCreateSchema = z.object({
  id: z.string(), // Firebase Auth UID
  email: z.string().email(),
  name: z.string().min(1).max(50),
  role: z.enum(['admin', 'employee']),
  organizationId: z.string().optional(),
});

// ── 내 정보 조회 ─────────────────────────────────────────────────
router.get('/me', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    const user = await prisma.user.findUnique({
      where: { id: r.uid },
      include: {
        organization: {
          select: { id: true, name: true, code: true, rolePermissionTemplates: true },
        },
      },
    });
    if (!user) { res.status(404).json({ error: '사용자를 찾을 수 없습니다.' }); return; }
    res.json(user);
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

// ── 내 기관 직원 목록 (관리자) ───────────────────────────────────
router.get('/', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    const orgId = r.role === 'superAdmin'
      ? (req.query.organizationId as string | undefined)
      : r.organizationId ?? undefined;

    const users = await prisma.user.findMany({
      where: { ...(orgId && { organizationId: orgId }) },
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

// ── 사용자 등록 (최초 로그인 시 자동 호출) ──────────────────────
// `authenticate`(DB 사용자 조회)를 거치면 신규 사용자가 404로 막히므로,
// routes/index.ts에서 verifyToken만 적용한 채 이 핸들러를 직접 마운트한다.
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

    const user = await prisma.user.upsert({
      where: { id: data.id },
      create: data,
      update: { name: data.name },
    });
    res.status(201).json(user);
  } catch (err) { next(err); }
}
router.post('/', createUserHandler);

// ── 역할 변경 (관리자) ───────────────────────────────────────────
router.patch('/:id/role', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    const { role } = z
      .object({ role: z.enum(['admin', 'teamLeader', 'employee', 'instructor']) })
      .parse(req.body);

    const id = req.params.id as string;
    const target = await prisma.user.findUnique({ where: { id } });
    if (!target || target.organizationId !== r.organizationId) {
      res.status(404).json({ error: '사용자를 찾을 수 없습니다.' }); return;
    }

    const updated = await prisma.user.update({ where: { id }, data: { role } });

    // Firebase Custom Claims 동기화
    await auth.setCustomUserClaims(id, { role, orgId: r.organizationId });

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
  role: z.enum(['admin', 'teamLeader', 'employee', 'instructor']).optional(),
  teamId: z.string().nullable().optional(),
  phone: z.string().trim().nullable().optional(),
  status: z.enum(['active', 'onLeave', 'resigned', 'disabled']).optional(),
});

// ── 직원 정보 통합 수정 (관리자) ──────────────────────────────────
router.patch('/:id', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    const { name, role, teamId, phone, status } = UserUpdateSchema.parse(req.body);
    const id = req.params.id as string;

    const target = await prisma.user.findUnique({ where: { id } });
    if (!target || target.organizationId !== r.organizationId) {
      res.status(404).json({ error: '사용자를 찾을 수 없습니다.' });
      return;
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

    // employee / instructor 역할에만 적용 가능
    if (target.role !== 'employee' && target.role !== 'instructor') {
      res.status(400).json({ error: '직원(employee/instructor) 역할에만 메뉴 권한을 설정할 수 있습니다.' });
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
const OVERRIDABLE_ROLES = ['employee', 'instructor', 'teamLeader'] as const;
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

export default router;

