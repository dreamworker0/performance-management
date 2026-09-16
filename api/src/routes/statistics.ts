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
import { getCategoryRoster } from '../services/statisticsRosterService.js';
import { resolveCategoryIdsParam } from '../services/statisticsHelpers.js';
import { recordAudit, AuditAction } from '../services/auditLogService.js';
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

// ── 7) 사업별 참여자 명단 ───────────────────────────────────────
// 분류별 실적은 "몇 명"까지만 알려준다. 보고·평가에는 누가 참여했는지가 필요해서
// 실적 엑셀을 통째로 내려받아 손으로 추리고 있었다.
const RosterQuery = z.object({
  from: DateStr,
  to: DateStr,
  categoryId: z.string().optional(),
  categoryIds: z.union([z.string(), z.array(z.string())]).optional(),
});

function rosterCategoryIds(q: z.infer<typeof RosterQuery>): string[] {
  return resolveCategoryIdsParam(q.categoryIds, q.categoryId);
}

router.get('/category-roster', requireStatsPage, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) {
      res.status(403).json({ error: '기관에 소속되지 않은 사용자입니다.' });
      return;
    }
    const q = RosterQuery.parse(req.query);
    const result = await getCategoryRoster(
      r.organizationId,
      r.role,
      r.uid,
      r.teamId,
      rosterCategoryIds(q),
      new Date(q.from + 'T00:00:00Z'),
      new Date(q.to + 'T00:00:00Z'),
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// 화면 조회(GET)와 데이터는 같지만 **사유를 받고 감사 로그를 남긴다**.
// 명단은 이용자 이름·이용자번호가 줄줄이 담긴 파일로 기관 밖에 나간다.
// 사유를 서버에서 받는 이유: 화면에서만 물으면 요청을 직접 부르는 것으로 건너뛸 수 있다.
const RosterExportSchema = RosterQuery.extend({
  reason: z.string().trim().min(2, '내보내는 사유를 적어주세요.').max(200),
});

router.post('/category-roster/export', requireStatsPage, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) {
      res.status(403).json({ error: '기관에 소속되지 않은 사용자입니다.' });
      return;
    }
    const { reason, ...q } = RosterExportSchema.parse(req.body);
    const ids = rosterCategoryIds(q);
    const result = await getCategoryRoster(
      r.organizationId,
      r.role,
      r.uid,
      r.teamId,
      ids,
      new Date(q.from + 'T00:00:00Z'),
      new Date(q.to + 'T00:00:00Z'),
    );

    // 본 작업(조회)이 끝난 뒤에 남긴다. 기록 실패는 내보내기를 막지 않는다.
    // metadata 에 이름·이용자번호는 넣지 않는다 — 감사 로그가 두 번째 사본이 되면 안 된다.
    await recordAudit({
      organizationId: r.organizationId,
      action: AuditAction.CLIENT_PII_EXPORT,
      actorUid: r.uid,
      targetType: 'Client',
      targetCount: result.rows.length,
      metadata: {
        reason,
        scope: 'categoryRoster',
        from: q.from,
        to: q.to,
        // 무엇이 나갔는지는 남기고 값은 남기지 않는다 — 감사 로그가 두 번째 사본이
        // 되면 안 된다. 연락처가 포함되는 경로임이 기록에 보여야 한다.
        fields: ['name', 'clientNumber', 'gender', 'birthDate', 'phone', 'visits'],
        ...(ids.length > 0 ? { categoryIds: ids } : {}),
      },
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
