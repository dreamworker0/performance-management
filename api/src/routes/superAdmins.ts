import { Router } from 'express';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import type { Request, Response, NextFunction } from 'express';
import { isHttpError } from '../lib/httpError.js';
import {
  listSuperAdmins,
  promoteSuperAdmin,
  demoteSuperAdmin,
} from '../services/superAdminService.js';

// 슈퍼관리자 계정 관리 — 정본은 PG users.role (Firestore users 미러 제거, 2026-07-06).
// 라우터 전체가 requireSuperAdmin 뒤에 마운트된다(routes/index.ts).
const router = Router();

/** 4xx·5xx 는 서비스가 던지고 여기서 같은 형태로 되돌린다. */
function handle(err: unknown, res: Response, next: NextFunction): void {
  if (isHttpError(err)) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  next(err);
}

// ── 목록 ─────────────────────────────────────────────────────────
router.get('/', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await listSuperAdmins());
  } catch (err) { next(err); }
});

// ── 승격 (이메일로 기존 가입자 찾기) ─────────────────────────────
router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    const { email } = z.object({ email: z.string().email() }).parse(req.body);
    res.json(await promoteSuperAdmin(r.uid, email));
  } catch (err) { handle(err, res, next); }
});

// ── 강등 (최소 1명 유지·본인 제거 금지) ──────────────────────────
router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    res.json(await demoteSuperAdmin(r.uid, req.params.id as string));
  } catch (err) { handle(err, res, next); }
});

export default router;
