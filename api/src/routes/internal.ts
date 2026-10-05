/**
 * 내부 작업 — Cloud Scheduler 전용. 사용자 토큰이 아니라 스케줄러 OIDC 토큰으로 인증한다
 * (middleware/schedulerAuth.ts). 그래서 routes/index.ts 에서 authenticate 앞에 등록한다.
 */
import { Router } from 'express';
import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import { requireSchedulerOidc } from '../middleware/schedulerAuth.js';
import { runRetention } from '../services/retentionService.js';

const router = Router();

router.use(requireSchedulerOidc);

const RetentionBodySchema = z.object({
  dryRun: z.boolean().optional(),
}).passthrough();

// 보관 기한 정리 — 삭제 30일 지난 기관 파기, 파기 기관의 감사 로그(2년)·결제(5년) 정리.
//
// **기본은 시험 실행(dryRun)이다.** 본문에 { "dryRun": false } 가 명시돼야만 실제로 지운다.
// Cloud Scheduler 잡에 Content-Type: application/json 헤더가 빠지면 express.json 이 본문을
// 읽지 못해 req.body 가 비는데, 그때 실제 파기로 떨어지면 안 된다(fail-safe).
router.post('/retention/run', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = RetentionBodySchema.parse(req.body ?? {});
    res.json(await runRetention({ dryRun: body.dryRun !== false }));
  } catch (err) { next(err); }
});

export default router;
