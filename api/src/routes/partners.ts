import { Router } from 'express';
import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import { requireAdmin } from '../middleware/auth.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { isHttpError } from '../lib/httpError.js';
import {
  listPartners,
  getPartner,
  createPartner,
  updatePartner,
  deletePartner,
} from '../services/partnerService.js';

const router = Router();

const PartnerCreateSchema = z.object({
  name: z.string().trim().min(1).max(100),
  partnerTypeId: z.string(),
  contactName: z.string().trim().max(50).nullable().optional(),
  phone: z.string().trim().max(20).nullable().optional(),
  isActive: z.boolean().optional().default(true),
});

/** 404는 서비스가 던지고 여기서 같은 형태로 되돌린다. 옮기기 전 res.status(404) 와 동일하다. */
function handle(err: unknown, res: Response, next: NextFunction): void {
  if (isHttpError(err)) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  next(err);
}

// ── 단체 목록 ──────────────────────────────────────────────────
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    res.json(await listPartners(r.organizationId, {
      isActive: req.query.isActive as string | undefined,
      search: req.query.search as string | undefined,
    }));
  } catch (err) { next(err); }
});

// ── 단일 조회 ──────────────────────────────────────────────────
router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    res.json(await getPartner(r.organizationId, req.params.id as string));
  } catch (err) { handle(err, res, next); }
});

// ── 등록 ────────────────────────────────────────────────────────
router.post('/', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const data = PartnerCreateSchema.parse(req.body);
    res.status(201).json(await createPartner(r.organizationId, data));
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'P2002') {
      // 이름은 유형별로만 유일하다 — 같은 이름이라도 유형이 다르면 등록된다.
      res.status(409).json({ error: '같은 유형에 같은 이름의 단체가 이미 있습니다.' });
      return;
    }
    handle(err, res, next);
  }
});

// ── 수정 ────────────────────────────────────────────────────────
router.patch('/:id', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    res.json(await updatePartner(r.organizationId, req.params.id as string, req.body));
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'P2002') {
      // 이름은 유형별로만 유일하다 — 같은 이름이라도 유형이 다르면 등록된다.
      res.status(409).json({ error: '같은 유형에 같은 이름의 단체가 이미 있습니다.' });
      return;
    }
    handle(err, res, next);
  }
});

// ── 삭제 ────────────────────────────────────────────────────────
router.delete('/:id', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    await deletePartner(r.organizationId, req.params.id as string);
    res.status(204).end();
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'P2003') {
      res.status(409).json({ error: '실적이 등록된 단체는 삭제할 수 없습니다. 비활성으로 전환하세요.' });
      return;
    }
    handle(err, res, next);
  }
});

export default router;
