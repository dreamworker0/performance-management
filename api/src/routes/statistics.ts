import { Router } from 'express';
import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import {
  requirePagePermission,
  requireAnyPagePermission,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import {
  getStatisticsByCategory,
  getStatisticsByClient,
  getStatisticsByAge,
  getPerformanceOverview,
  getMembersDemographics,
  getActivityMonitor,
} from '../services/statisticsService.js';
import { DateParam } from '../lib/dateParam.js';

const router = Router();

// 통계 화면(/admin/progress)이 쓰는 엔드포인트에 걸 게이트.
// 화면 하나가 통째로 progress 권한으로 노출되므로 서버도 같은 키로 집행한다.
const requireStatsPage = requirePagePermission('progress', 'read');

// 대시보드(/admin/dashboard)는 모든 역할의 착지 화면이고 RecordsDashboard가
// performance-overview·activity-monitor를 호출한다. progress로만 막으면
// 일반 직원의 대시보드가 통째로 깨지므로 두 키 중 하나면 통과시킨다.
const requireDashboardOrStats = requireAnyPagePermission(['dashboard', 'read'], ['progress', 'read']);

const DateStr = DateParam; // 날짜 형식·실재 검증 공용 정본 (lib/dateParam.ts)

// ── 1) 사업 분류별 통계 ─────────────────────────────────────────
router.get('/by-category', requireStatsPage, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) {
      res.status(403).json({ error: '기관에 소속되지 않은 사용자입니다.' });
      return;
    }
    const q = z.object({
      from: DateStr,
      to: DateStr,
      categoryId: z.string().optional(),
      categoryIds: z.union([z.string(), z.array(z.string())]).optional(),
    }).parse(req.query);

    const from = new Date(q.from + 'T00:00:00Z');
    const to = new Date(q.to + 'T00:00:00Z');

    const result = await getStatisticsByCategory(
      r.organizationId,
      r.role,
      r.uid,
      r.teamId,
      from,
      to,
      q.categoryIds,
      q.categoryId
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// ── 2) 이용자별 통계 ────────────────────────────────────────────
router.get('/by-client/:clientId', requireStatsPage, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) {
      res.status(403).json({ error: '기관에 소속되지 않은 사용자입니다.' });
      return;
    }
    const q = z.object({ from: DateStr, to: DateStr }).parse(req.query);
    const from = new Date(q.from + 'T00:00:00Z');
    const to = new Date(q.to + 'T00:00:00Z');

    const result = await getStatisticsByClient(
      r.organizationId,
      r.role,
      r.uid,
      r.teamId,
      req.params.clientId as string,
      from,
      to
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// ── 3) 나이대별 통계 ────────────────────────────────────────────
router.get('/by-age', requireStatsPage, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) {
      res.status(403).json({ error: '기관에 소속되지 않은 사용자입니다.' });
      return;
    }
    const q = z.object({
      from: DateStr,
      to: DateStr,
      categoryId: z.string().optional(),
      categoryIds: z.union([z.string(), z.array(z.string())]).optional(),
    }).parse(req.query);
    const from = new Date(q.from + 'T00:00:00Z');
    const to = new Date(q.to + 'T00:00:00Z');

    const result = await getStatisticsByAge(
      r.organizationId,
      r.role,
      r.uid,
      r.teamId,
      from,
      to,
      q.categoryIds,
      q.categoryId
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// ── 4) 실적 통계 종합 (그래프용) ────────────────────────────────
router.get('/performance-overview', requireDashboardOrStats, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) {
      res.status(403).json({ error: '기관에 소속되지 않은 사용자입니다.' });
      return;
    }
    const q = z.object({
      from: DateStr,
      to: DateStr,
      categoryId: z.string().optional(),
      categoryIds: z.union([z.string(), z.array(z.string())]).optional(),
    }).parse(req.query);

    const from = new Date(q.from + 'T00:00:00Z');
    const to = new Date(q.to + 'T00:00:00Z');

    const result = await getPerformanceOverview(
      r.organizationId,
      r.role,
      r.uid,
      r.teamId,
      from,
      to,
      q.categoryIds,
      q.categoryId
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// ── 5) 회원(전체 등록 이용자) 인구통계 ──────────────────────────
// 정책: 반환값은 기관 범위의 성별·나이대·소득·행정동 "집계 카운트"뿐이며 개인 식별
// 정보(이름·연락처·주소)나 개인 단위 데이터를 포함하지 않는다. 통계 화면을 여는
// progress 권한을 서버에서도 요구한다 — 예전에는 프론트 게이팅에만 기대어
// 기관 소속이면 누구나 호출할 수 있었다. 개인 단위 조회는 /by-client가 담당하며
// 그쪽은 담당(팀) 스코프로 제한된다.
router.get('/members', requireStatsPage, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) {
      res.status(403).json({ error: '기관에 소속되지 않은 사용자입니다.' });
      return;
    }

    const result = await getMembersDemographics(r.organizationId);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// ── 6) 운영 모니터링 ────────────────────────────────────────────
router.get('/activity-monitor', requireDashboardOrStats, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) {
      res.status(403).json({ error: '기관에 소속되지 않은 사용자입니다.' });
      return;
    }
    const q = z.object({ from: DateStr, to: DateStr }).parse(req.query);
    const from = new Date(q.from + 'T00:00:00Z');
    const to = new Date(q.to + 'T00:00:00Z');

    const result = await getActivityMonitor(
      r.organizationId,
      r.role,
      r.uid,
      r.teamId,
      from,
      to
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
