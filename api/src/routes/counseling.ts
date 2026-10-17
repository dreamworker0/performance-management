import { Router } from 'express';
import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import { requirePagePermission } from '../middleware/auth.js';
import { DateParam, blankToUndefined } from '../lib/dateParam.js';
import { isHttpError } from '../lib/httpError.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import {
  CounselingTypeEnum,
  CounselingMethodEnum,
  RecordSchema,
  listCounseling,
  createCounseling,
  updateCounseling,
  deleteCounseling,
} from '../services/counselingService.js';

const router = Router();

// 상담은 전용 화면·메뉴가 없어(프론트 CounselingRecordForm은 미배선) 실적 화면과
// 같은 records 권한으로 집행한다. 열람·수정 범위(본인 / 팀장은 팀원 것 / 관리자는 전체)는
// counselingService 가 정한다 — 그래도 관리자·팀장은 여러 사람의 상담 내용(평문)을 읽으므로 게이트가 필요하다.
router.use(requirePagePermission('records'));

// 목록 조회 쿼리 — 검증 없이 넘기면 잘못된 날짜·유형이 그대로 Prisma에 닿아 500이 된다.
const ListQuerySchema = z.object({
  from: z.preprocess(blankToUndefined, DateParam.optional()),
  to: z.preprocess(blankToUndefined, DateParam.optional()),
  type: z.preprocess(blankToUndefined, CounselingTypeEnum.optional()),
  method: z.preprocess(blankToUndefined, CounselingMethodEnum.optional()),
  clientId: z.string().optional(),
  limit: z.coerce.number().int().min(1).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

/** 403·404는 서비스가 던지고 여기서 같은 형태로 되돌린다. */
function handle(err: unknown, res: Response, next: NextFunction): void {
  if (isHttpError(err)) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  next(err);
}

// ── 상담 실적 목록 ──────────────────────────────────────────────
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    const orgId = r.organizationId;
    if (!orgId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const q = ListQuerySchema.parse(req.query);
    res.json(await listCounseling(orgId, r.role, r.uid, r.teamId, q));
  } catch (err) { next(err); }
});

// ── 상담 실적 등록 ──────────────────────────────────────────────
router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    const orgId = r.organizationId;
    if (!orgId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const data = RecordSchema.parse(req.body);
    res.status(201).json(await createCounseling(orgId, r.uid, data));
  } catch (err) { handle(err, res, next); }
});

// ── 상담 실적 수정 ──────────────────────────────────────────────
router.patch('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    const orgId = r.organizationId;
    if (!orgId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    res.json(await updateCounseling(orgId, req.params.id as string, r, req.body));
  } catch (err) { handle(err, res, next); }
});

// ── 상담 실적 삭제 ──────────────────────────────────────────────
router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    const orgId = r.organizationId;
    if (!orgId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    await deleteCounseling(orgId, req.params.id as string, r);
    res.status(204).end();
  } catch (err) { handle(err, res, next); }
});

export default router;
