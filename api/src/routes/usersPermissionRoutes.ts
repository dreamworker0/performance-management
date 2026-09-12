import type { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { requireAdmin, type AuthenticatedRequest } from '../middleware/auth.js';
import { ADMIN_PAGE_KEYS } from '../lib/pagePermissions.js';

/**
 * 권한 관리 라우트(직원 개인 페이지 권한·기관 직책 기본값·핸드폰 표시 설정)를
 * 전달받은 users 라우터에 등록한다. users.ts에서 순서·경로 그대로 호출한다.
 */
export function registerPermissionRoutes(router: Router): void {
const AdminPagePermissionLevelSchema = z.enum(['none', 'read', 'write']);

// permissions:
//   객체 → 사용자 개별 override 저장
//   null → override 제거 (기관 직책 기본값 사용)
//
// partialRecord를 쓰는 이유: 화면은 바뀐 페이지만 보낸다. zod 4의 z.record는 열거형 키를
// 전수 필수로 요구하므로(키 하나라도 빠지면 400) 부분 저장이 막힌다. partialRecord가
// zod 3의 동작 — 빠진 키는 통과, 알 수 없는 키와 잘못된 값은 거부 — 그대로다.
const PagePermissionsSchema = z.partialRecord(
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
const RolePermissionTemplatesSchema = z.partialRecord(
  z.enum(OVERRIDABLE_ROLES),
  z.partialRecord(z.enum(ADMIN_PAGE_KEYS), AdminPagePermissionLevelSchema),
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
const MobileRolePermissionTemplatesSchema = z.partialRecord(
  z.enum(OVERRIDABLE_ROLES),
  z.partialRecord(z.enum(MOBILE_PAGE_KEYS), MobilePageVisibilitySchema),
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
}
