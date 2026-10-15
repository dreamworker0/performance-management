import { Router } from 'express';
import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import {
  listMyMealServiceLogs,
  findMyExistingLog,
  createMealServiceLog,
  updateMealServiceLog,
  deleteMealServiceLog,
} from '../services/mealServiceLogService.js';

// 급식 운영일지 — 2026-10-15 Firestore mealServiceLogs 에서 옮겼다(Firestore 종결 A1).
// 이 파일은 HTTP 관심사만 다룬다. 권한(본인·관리자)과 사업·사진 검증은 서비스에 있다.
const router = Router();

const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '날짜는 YYYY-MM-DD 형식이어야 합니다.');

const ContentSchema = z.object({
  menu: z.string().trim().max(1000).optional(),
  photoUrls: z.array(z.string().max(2000)).optional(),
  personnel: z.string().trim().max(500).optional(),
  issues: z.string().trim().max(1000).optional(),
  unreceivedReason: z.string().trim().max(500).optional(),
  notes: z.string().trim().max(1000).optional(),
});

const CreateSchema = ContentSchema.extend({
  categoryId: z.string().min(1),
  date: DATE,
});

const ExistingQuery = z.object({
  categoryId: z.string().min(1),
  date: DATE,
});

function actorOf(r: AuthenticatedRequest) {
  return { uid: r.uid, role: r.role };
}

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
    res.json(await listMyMealServiceLogs(r.organizationId, r.uid));
  } catch (err) { next(err); }
});

// 같은 사업·날짜에 본인이 이미 쓴 일지 — 없으면 null
router.get('/existing', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
    const q = ExistingQuery.parse(req.query);
    res.json(await findMyExistingLog(r.organizationId, r.uid, q.categoryId, q.date));
  } catch (err) { next(err); }
});

router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
    res.status(201).json(await createMealServiceLog(r.organizationId, actorOf(r), CreateSchema.parse(req.body)));
  } catch (err) { next(err); }
});

router.patch('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
    res.json(await updateMealServiceLog(r.organizationId, actorOf(r), req.params.id as string, ContentSchema.parse(req.body)));
  } catch (err) { next(err); }
});

router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
    await deleteMealServiceLog(r.organizationId, actorOf(r), req.params.id as string);
    res.status(204).end();
  } catch (err) { next(err); }
});

export default router;
