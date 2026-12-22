import type { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { requireAdmin, type AuthenticatedRequest } from '../middleware/auth.js';
import { ADMIN_PAGE_KEYS } from '../lib/pagePermissions.js';
import { isHttpError } from '../lib/httpError.js';
import {
  updatePagePermissions,
  getRolePermissionTemplates,
  saveRolePermissionTemplates,
  getMobilePermissionTemplates,
  saveMobilePermissionTemplates,
} from '../services/userPermissionService.js';

/**
 * 권한 관리 라우트(직원 개인 페이지 권한·기관 직책 기본값·핸드폰 표시 설정)를
 * 전달받은 users 라우터에 등록한다. users.ts에서 순서·경로 그대로 호출한다.
 */
export function registerPermissionRoutes(router: Router): void {
const AdminPagePermissionLevelSchema = z.enum(['none', 'read', 'write']);

/** 400·404는 서비스가 던지고 여기서 같은 형태로 되돌린다. */
function handle(err: unknown, res: Response, next: NextFunction): void {
  if (isHttpError(err)) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  next(err);
}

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

    res.json(await updatePagePermissions(r.organizationId, id, permissions));
  } catch (err) { handle(err, res, next); }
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
    res.json(await getRolePermissionTemplates(r.organizationId));
  } catch (err) { next(err); }
});

router.put('/role-permissions', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(400).json({ error: '기관 정보가 없습니다.' }); return; }
    const templates = RolePermissionTemplatesSchema.parse(req.body);
    res.json(await saveRolePermissionTemplates(r.organizationId, templates));
  } catch (err) { next(err); }
});

// ── 기관 직책별 핸드폰 화면 페이지 표시/숨김 기본값 (관리자) ──────
const MOBILE_PAGE_KEYS = ['today', 'input', 'my-records', 'stats', 'clients'] as const;
const MobilePageVisibilitySchema = z.enum(['show', 'hide']);
const MobileRolePermissionTemplatesSchema = z.partialRecord(
  z.enum(OVERRIDABLE_ROLES),
  z.partialRecord(z.enum(MOBILE_PAGE_KEYS), MobilePageVisibilitySchema),
);

router.get('/mobile-permissions', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(400).json({ error: '기관 정보가 없습니다.' }); return; }
    res.json(await getMobilePermissionTemplates(r.organizationId));
  } catch (err) { next(err); }
});

router.put('/mobile-permissions', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(400).json({ error: '기관 정보가 없습니다.' }); return; }
    const templates = MobileRolePermissionTemplatesSchema.parse(req.body);
    res.json(await saveMobilePermissionTemplates(r.organizationId, templates));
  } catch (err) { next(err); }
});
}
