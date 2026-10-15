import { Router } from 'express';
import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import { requireAdmin, type AuthenticatedRequest } from '../middleware/auth.js';
import {
  getNationalHolidays,
  listCustomHolidays,
  createCustomHoliday,
  deleteCustomHoliday,
} from '../services/holidayService.js';

// 공휴일 — 2026-10-16 Firestore system/holidays·customHolidays 에서 옮겼다(Firestore 종결 A3).
// 예전 /api/holiday(공공데이터 원본 중계)는 옛 화면(PWA 캐시) 호환으로 routes/holiday.ts 에 남아 있다.
const router = Router();

const YearQuery = z.object({
  year: z.coerce.number().int().min(2000).max(2100),
});

const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '날짜는 YYYY-MM-DD 형식이어야 합니다.');

const CustomCreateSchema = z.object({
  date: DATE,
  name: z.string().trim().min(1).max(50),
});

// 전국 공휴일 — { 'YYYY-MM-DD': '이름' }
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { year } = YearQuery.parse(req.query);
    res.json(await getNationalHolidays(year));
  } catch (err) { next(err); }
});

// 기관 휴일 — 읽기는 기관 직원, 쓰기는 관리자(예전 Firestore rules 와 같다)
router.get('/custom', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
    res.json(await listCustomHolidays(r.organizationId));
  } catch (err) { next(err); }
});

router.post('/custom', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
    res.status(201).json(await createCustomHoliday(r.organizationId, CustomCreateSchema.parse(req.body)));
  } catch (err) { next(err); }
});

router.delete('/custom/:id', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
    await deleteCustomHoliday(r.organizationId, req.params.id as string);
    res.status(204).end();
  } catch (err) { next(err); }
});

export default router;
