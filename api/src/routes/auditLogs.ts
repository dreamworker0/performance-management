/**
 * 감사 로그 조회 — 기관 관리자 전용.
 *
 * 기록은 진작 쌓이고 있었는데(auditLogService) 볼 방법이 없었다. 누가 무엇을
 * 내보냈는지, 무슨 사유로 내보냈는지는 관리자가 화면에서 확인할 수 있어야 의미가 있다.
 *
 * append-only 로 다룬다 — 이 라우터에는 조회만 있다. 수정·삭제 엔드포인트를 만들지 않는다.
 * 기관 격리: 모든 조회에 organizationId 를 건다(절대 규칙 1).
 */
import { Router } from 'express';
import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import { requireAdmin, type AuthenticatedRequest } from '../middleware/auth.js';
import { DateParam } from '../lib/dateParam.js';
import { blankToUndefined } from '../lib/dateParam.js';
import { AuditAction, listAuditLogs } from '../services/auditLogService.js';
import { listPerformanceChanges } from '../services/performanceChangeLogService.js';

const router = Router();

// 고위험 행위의 기록이다. 기관 관리자만 본다.
router.use(requireAdmin);

const AUDIT_ACTIONS = Object.keys(AuditAction) as [keyof typeof AuditAction];

const ListQuerySchema = z.object({
  action: z.preprocess(blankToUndefined, z.enum(AUDIT_ACTIONS).optional()),
  from: z.preprocess(blankToUndefined, DateParam.optional()),
  to: z.preprocess(blankToUndefined, DateParam.optional()),
  limit: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(200).optional()),
  offset: z.preprocess(blankToUndefined, z.coerce.number().int().min(0).optional()),
});

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const { action, from, to, limit = 50, offset = 0 } = ListQuerySchema.parse(req.query);

    res.json(await listAuditLogs(r.organizationId, { action, from, to, limit, offset }));
  } catch (err) { next(err); }
});

// ── 실적 변경 이력 ──────────────────────────────────────────────
// 실적 입력·수정·삭제 기록. 고위험 행위와 성격이 달라 테이블·목록을 따로 둔다
// (화면에서는 같은 페이지의 다른 탭). 마찬가지로 조회만 있다.
const ChangeListQuerySchema = z.object({
  action: z.preprocess(blankToUndefined, z.enum(['CREATE', 'UPDATE', 'DELETE']).optional()),
  from: z.preprocess(blankToUndefined, DateParam.optional()),
  to: z.preprocess(blankToUndefined, DateParam.optional()),
  limit: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(200).optional()),
  offset: z.preprocess(blankToUndefined, z.coerce.number().int().min(0).optional()),
});

router.get('/performance-changes', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const { action, from, to, limit = 50, offset = 0 } = ChangeListQuerySchema.parse(req.query);

    res.json(await listPerformanceChanges(r.organizationId, { action, from, to, limit, offset }));
  } catch (err) { next(err); }
});

export default router;
