import { Router } from 'express';
import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import { requirePagePermission, requireAnyPagePermission } from '../middleware/auth.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { isHttpError } from '../lib/httpError.js';
import {
  listEnrollments,
  bulkCreateEnrollments,
  deleteEnrollment,
} from '../services/enrollmentService.js';

const router = Router();

const BulkCreateSchema = z.object({
  categoryId: z.string(),
  clientIds: z.array(z.string()).min(1).max(500),
  defaultIsPaid: z.boolean().nullable().optional(),
  note: z.string().trim().max(200).nullable().optional(),
});

/** 403·404·400은 서비스가 던지고 여기서 같은 형태로 되돌린다. */
function handle(err: unknown, res: Response, next: NextFunction): void {
  if (isHttpError(err)) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  next(err);
}

// ── 사업별 명단 조회 ────────────────────────────────────────────
// 명단에는 이용자 이름·생년월일·연락처가 담긴다. 명단 화면(enrollments) 또는 출석을 입력하는
// 실적 화면(records) 읽기 권한이 있어야 한다 — 예전에는 게이트가 없어 대시보드만 가진
// 영양사도 아무 사업 명단을 받을 수 있었다(2026-10-17 권한 감사).
router.get('/', requireAnyPagePermission(['enrollments', 'read'], ['records', 'read']), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const categoryId = req.query.categoryId as string | undefined;
    if (!categoryId) { res.status(400).json({ error: 'categoryId가 필요합니다.' }); return; }

    res.json(await listEnrollments(r.organizationId, r, categoryId));
  } catch (err) { handle(err, res, next); }
});

// ── 명단 등록 (bulk: 여러 이용자 한 번에) ───────────────────────
router.post('/', requirePagePermission('enrollments', 'write'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const data = BulkCreateSchema.parse(req.body);
    res.status(201).json(await bulkCreateEnrollments(r.organizationId, r, data));
  } catch (err) { handle(err, res, next); }
});

// ── 명단 제거 ───────────────────────────────────────────────────
router.delete('/:id', requirePagePermission('enrollments', 'write'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    await deleteEnrollment(r.organizationId, r, req.params.id as string);
    res.status(204).end();
  } catch (err) { handle(err, res, next); }
});

export default router;
