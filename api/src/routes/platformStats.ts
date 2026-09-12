import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import { getPlatformOverview } from '../services/platformStatsService.js';

// 슈퍼관리자 전용 크로스-기관 집계.
// 이 라우터는 routes/index.ts에서 requireSuperAdmin 게이트 뒤에 마운트되며,
// 모든 쿼리는 organizationId 격리 없이 전체 기관을 대상으로 한다. (격리 우회는 superAdmin 한정)
const router = Router();

export type { PlatformOverview } from '../services/platformStatsService.js';

// GET /platform-stats/overview — 대시보드에 필요한 모든 집계를 한 번에 반환
router.get('/overview', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await getPlatformOverview());
  } catch (err) {
    next(err);
  }
});

export default router;
