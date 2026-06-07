import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma.js';

// 슈퍼관리자 전용 크로스-기관 집계.
// 이 라우터는 routes/index.ts에서 requireSuperAdmin 게이트 뒤에 마운트되며,
// 모든 쿼리는 organizationId 격리 없이 전체 기관을 대상으로 한다. (격리 우회는 superAdmin 한정)
const router = Router();

const RECORD_TYPES = ['INDIVIDUAL', 'ATTENDANCE', 'AGGREGATE', 'PARTNER', 'STAFF'] as const;

export interface PlatformOverview {
  kpi: {
    totalOrgs: number;
    totalUsers: number;
    totalClients: number;
    totalCategories: number;
    totalRecords: number;
  };
  recordTypes: Array<{ type: string; count: number }>;
  monthlyTrend: Array<{ month: string; count: number }>; // 'YYYY-MM', 최근 12개월(빈 달 0 포함)
  clientGender: { male: number; female: number; unknown: number };
  topOrgsByRecords: Array<{ organizationId: string; name: string; code: string; count: number }>;
  topCategories: Array<{ categoryId: string; name: string; path: string; orgName: string; count: number }>;
  orgSizeBuckets: Array<{ label: string; count: number }>;
  generatedAt: string;
}

// date_trunc 결과(최대 12행)를 최근 12개월 버킷에 머지. 빈 달은 0으로 채운다.
function build12MonthTrend(rows: Array<{ month: Date; count: bigint }>): Array<{ month: string; count: number }> {
  const byKey = new Map<string, number>();
  for (const r of rows) {
    const d = r.month instanceof Date ? r.month : new Date(r.month);
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    byKey.set(key, Number(r.count)); // COUNT(*)는 bigint → Number 변환
  }
  const buckets: Array<{ month: string; count: number }> = [];
  const now = new Date();
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    buckets.push({ month: key, count: byKey.get(key) ?? 0 });
  }
  return buckets;
}

// 기관별 가입자 수를 규모 구간으로 버킷팅 (행 수 = 기관 수, 메모리 안전)
function bucketOrgSizes(sizes: number[]): Array<{ label: string; count: number }> {
  const defs: Array<{ label: string; test: (n: number) => boolean }> = [
    { label: '1~5명', test: (n) => n >= 1 && n <= 5 },
    { label: '6~10명', test: (n) => n >= 6 && n <= 10 },
    { label: '11~20명', test: (n) => n >= 11 && n <= 20 },
    { label: '21명 이상', test: (n) => n >= 21 },
  ];
  return defs.map((b) => ({ label: b.label, count: sizes.filter(b.test).length }));
}

// GET /platform-stats/overview — 대시보드에 필요한 모든 집계를 한 번에 반환
router.get('/overview', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const [
      recordTypeCounts,
      topOrgsRaw,
      monthlyRaw,
      totalClients,
      genderDist,
      topCatRaw,
      usersPerOrg,
      totalOrgs,
      totalUsers,
      totalCategories,
    ] = await Promise.all([
      prisma.performanceRecord.groupBy({ by: ['recordType'], _count: { _all: true } }),
      prisma.performanceRecord.groupBy({
        by: ['organizationId'],
        _count: { _all: true },
        orderBy: { _count: { organizationId: 'desc' } },
        take: 10,
      }),
      prisma.$queryRaw<Array<{ month: Date; count: bigint }>>`
        SELECT date_trunc('month', "date") AS month, COUNT(*)::bigint AS count
        FROM "performance_records"
        WHERE "date" >= date_trunc('month', CURRENT_DATE) - INTERVAL '11 months'
        GROUP BY 1
        ORDER BY 1 ASC
      `,
      prisma.client.count(),
      prisma.clientProfile.groupBy({ by: ['gender'], _count: { _all: true } }),
      prisma.performanceRecord.groupBy({
        by: ['categoryId'],
        _count: { _all: true },
        orderBy: { _count: { categoryId: 'desc' } },
        take: 10,
      }),
      prisma.user.groupBy({
        by: ['organizationId'],
        where: { organizationId: { not: null }, status: 'active' },
        _count: { _all: true },
      }),
      prisma.organization.count(),
      prisma.user.count({ where: { status: 'active' } }),
      prisma.category.count({ where: { isLeaf: true } }),
    ]);

    // recordType 5유형 정규화 (없는 유형은 0)
    const rtMap = new Map(recordTypeCounts.map((g) => [g.recordType, g._count._all]));
    const recordTypes = RECORD_TYPES.map((t) => ({ type: t, count: rtMap.get(t) ?? 0 }));
    const totalRecords = recordTypes.reduce((sum, r) => sum + r.count, 0);

    // 기관별 Top 10 → 이름 조인
    const orgIds = topOrgsRaw.map((g) => g.organizationId);
    const orgs = orgIds.length
      ? await prisma.organization.findMany({ where: { id: { in: orgIds } }, select: { id: true, name: true, code: true } })
      : [];
    const orgMap = new Map(orgs.map((o) => [o.id, o]));
    const topOrgsByRecords = topOrgsRaw.map((g) => ({
      organizationId: g.organizationId,
      name: orgMap.get(g.organizationId)?.name ?? '(알 수 없음)',
      code: orgMap.get(g.organizationId)?.code ?? '',
      count: g._count._all,
    }));

    // 월별 추이 12개월
    const monthlyTrend = build12MonthTrend(monthlyRaw);

    // 성별 분포 (other + null → unknown)
    const gMap = new Map(genderDist.map((g) => [g.gender, g._count._all]));
    const clientGender = {
      male: gMap.get('male') ?? 0,
      female: gMap.get('female') ?? 0,
      unknown: (gMap.get('other') ?? 0) + (gMap.get(null) ?? 0),
    };

    // 인기 사업(leaf) Top 10 → 사업명·기관명 조인
    const catIds = topCatRaw.map((g) => g.categoryId);
    const cats = catIds.length
      ? await prisma.category.findMany({
          where: { id: { in: catIds } },
          select: { id: true, name: true, path: true, organizationId: true },
        })
      : [];
    const catMap = new Map(cats.map((c) => [c.id, c]));
    const catOrgIds = [...new Set(cats.map((c) => c.organizationId))];
    const catOrgs = catOrgIds.length
      ? await prisma.organization.findMany({ where: { id: { in: catOrgIds } }, select: { id: true, name: true } })
      : [];
    const catOrgMap = new Map(catOrgs.map((o) => [o.id, o.name]));
    const topCategories = topCatRaw.map((g) => {
      const c = catMap.get(g.categoryId);
      return {
        categoryId: g.categoryId,
        name: c?.name ?? '(알 수 없음)',
        path: c?.path ?? '',
        orgName: c ? catOrgMap.get(c.organizationId) ?? '' : '',
        count: g._count._all,
      };
    });

    // 기관 규모 구간 분포
    const orgSizeBuckets = bucketOrgSizes(usersPerOrg.map((g) => g._count._all));

    const overview: PlatformOverview = {
      kpi: { totalOrgs, totalUsers, totalClients, totalCategories, totalRecords },
      recordTypes,
      monthlyTrend,
      clientGender,
      topOrgsByRecords,
      topCategories,
      orgSizeBuckets,
      generatedAt: new Date().toISOString(),
    };
    res.json(overview);
  } catch (err) {
    next(err);
  }
});

export default router;
