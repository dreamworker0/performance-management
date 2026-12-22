import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    performanceRecord: { groupBy: vi.fn() },
    organization: { findMany: vi.fn(), count: vi.fn() },
    client: { count: vi.fn() },
    clientProfile: { groupBy: vi.fn() },
    category: { findMany: vi.fn(), count: vi.fn() },
    user: { groupBy: vi.fn(), count: vi.fn() },
    $queryRaw: vi.fn(),
  },
}));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));

import router from '../routes/platformStats.js';
import { requireSuperAdmin } from '../middleware/auth.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';
import type { Role } from '../middleware/auth.js';

// 실제 라우트 등록과 동일하게 requireSuperAdmin 게이트 뒤에 마운트
function makeApp(opts: { role: Role; uid: string; organizationId: string | null }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, opts);
    next();
  });
  app.use('/api/platform-stats', requireSuperAdmin, router);
  app.use(errorHandler);
  return app;
}

// 모든 집계 쿼리에 기본 mock 값을 채워 200 경로를 만든다.
function primeHappyPath() {
  // performanceRecord.groupBy: 1) recordType, 2) organizationId, 3) categoryId 순서
  vi.mocked(prisma.performanceRecord.groupBy)
    .mockResolvedValueOnce([
      { recordType: 'INDIVIDUAL', _count: { _all: 10 } },
      { recordType: 'ATTENDANCE', _count: { _all: 5 } },
    ] as never)
    .mockResolvedValueOnce([
      { organizationId: 'o1', _count: { _all: 8 } },
      { organizationId: 'o2', _count: { _all: 7 } },
    ] as never)
    .mockResolvedValueOnce([{ categoryId: 'cat1', _count: { _all: 9 } }] as never);

  // 월별 추이: 현재 달 기준으로 한 행(범위 내 보장)
  const now = new Date();
  const curMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([{ month: curMonth, count: 12n }] as never);

  vi.mocked(prisma.client.count).mockResolvedValueOnce(100 as never);
  vi.mocked(prisma.clientProfile.groupBy).mockResolvedValueOnce([
    { gender: 'male', _count: { _all: 60 } },
    { gender: 'female', _count: { _all: 30 } },
    { gender: 'other', _count: { _all: 5 } },
    { gender: null, _count: { _all: 5 } },
  ] as never);
  // user.groupBy: o1=3명(1~5), o2=8명(6~10)
  vi.mocked(prisma.user.groupBy).mockResolvedValueOnce([
    { organizationId: 'o1', _count: { _all: 3 } },
    { organizationId: 'o2', _count: { _all: 8 } },
  ] as never);
  vi.mocked(prisma.organization.count).mockResolvedValueOnce(20 as never);
  vi.mocked(prisma.user.count).mockResolvedValueOnce(50 as never);
  vi.mocked(prisma.category.count).mockResolvedValueOnce(200 as never);

  // organization.findMany: 1) topOrgs 조인, 2) topCategories의 기관명 조인
  vi.mocked(prisma.organization.findMany)
    .mockResolvedValueOnce([
      { id: 'o1', name: '기관A', code: 'A' },
      { id: 'o2', name: '기관B', code: 'B' },
    ] as never)
    .mockResolvedValueOnce([{ id: 'o1', name: '기관A' }] as never);
  vi.mocked(prisma.category.findMany).mockResolvedValueOnce([
    { id: 'cat1', name: '사업1', path: '/p1', organizationId: 'o1' },
  ] as never);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('GET /api/platform-stats/overview — 권한', () => {
  it('admin은 403', async () => {
    const app = makeApp({ role: 'admin', uid: 'a', organizationId: 'org1' });
    const res = await request(app).get('/api/platform-stats/overview');
    expect(res.status).toBe(403);
  });

  it('employee는 403', async () => {
    const app = makeApp({ role: 'employee', uid: 'e', organizationId: 'org1' });
    const res = await request(app).get('/api/platform-stats/overview');
    expect(res.status).toBe(403);
  });

  it('superAdmin은 200', async () => {
    primeHappyPath();
    const app = makeApp({ role: 'superAdmin', uid: 's', organizationId: null });
    const res = await request(app).get('/api/platform-stats/overview');
    expect(res.status).toBe(200);
  });
});

describe('GET /api/platform-stats/overview — 집계 정확성', () => {
  const saApp = makeApp({ role: 'superAdmin', uid: 's', organizationId: null });

  it('KPI와 recordType 합계를 계산한다', async () => {
    primeHappyPath();
    const res = await request(saApp).get('/api/platform-stats/overview');
    expect(res.status).toBe(200);
    expect(res.body.kpi).toEqual({
      totalOrgs: 20,
      totalUsers: 50,
      totalClients: 100,
      totalCategories: 200,
      totalRecords: 15, // 10 + 5
    });
    // 5유형 모두 존재, 없는 유형은 0
    expect(res.body.recordTypes).toHaveLength(5);
    const rt = Object.fromEntries(res.body.recordTypes.map((r: { type: string; count: number }) => [r.type, r.count]));
    expect(rt.INDIVIDUAL).toBe(10);
    expect(rt.AGGREGATE).toBe(0);
  });

  it('성별은 other+null을 unknown으로 합친다', async () => {
    primeHappyPath();
    const res = await request(saApp).get('/api/platform-stats/overview');
    expect(res.body.clientGender).toEqual({ male: 60, female: 30, unknown: 10 });
  });

  it('월별 추이는 12개월 0채움 + YYYY-MM 포맷', async () => {
    primeHappyPath();
    const res = await request(saApp).get('/api/platform-stats/overview');
    expect(res.body.monthlyTrend).toHaveLength(12);
    for (const m of res.body.monthlyTrend) {
      expect(m.month).toMatch(/^\d{4}-\d{2}$/);
    }
    // 현재 달 한 행(12)만 채워졌으므로 합계 12
    const sum = res.body.monthlyTrend.reduce((s: number, m: { count: number }) => s + m.count, 0);
    expect(sum).toBe(12);
  });

  it('기관 규모 구간 경계값을 분류한다', async () => {
    primeHappyPath();
    const res = await request(saApp).get('/api/platform-stats/overview');
    const buckets = Object.fromEntries(res.body.orgSizeBuckets.map((b: { label: string; count: number }) => [b.label, b.count]));
    expect(buckets['1~5명']).toBe(1); // o1=3
    expect(buckets['6~10명']).toBe(1); // o2=8
    expect(buckets['11~20명']).toBe(0);
    expect(buckets['21명 이상']).toBe(0);
  });

  it('Top 기관·사업에 이름을 조인한다', async () => {
    primeHappyPath();
    const res = await request(saApp).get('/api/platform-stats/overview');
    expect(res.body.topOrgsByRecords[0]).toMatchObject({ organizationId: 'o1', name: '기관A', code: 'A', count: 8 });
    expect(res.body.topCategories[0]).toMatchObject({ categoryId: 'cat1', name: '사업1', orgName: '기관A', count: 9 });
  });

  it('월별 추이 원시 SQL은 삭제된 실적을 뺀다 — soft delete 확장은 $queryRaw에 닿지 않는다', async () => {
    primeHappyPath();
    await request(saApp).get('/api/platform-stats/overview');
    // 태그드 템플릿이라 첫 인자가 SQL 조각 배열이다.
    const strings = vi.mocked(prisma.$queryRaw).mock.calls[0]![0] as unknown as TemplateStringsArray;
    expect(strings.join('?')).toContain('"deletedAt" IS NULL');
  });

  it('기관 수는 승인된(파기되지 않은) 기관만 센다 — 대기·반려·삭제 기관은 빠진다', async () => {
    primeHappyPath();
    await request(saApp).get('/api/platform-stats/overview');
    expect(prisma.organization.count).toHaveBeenCalledWith({ where: { status: 'approved', purgedAt: null } });
  });

  it('집계 쿼리에 organizationId 격리 조건을 걸지 않는다', async () => {
    primeHappyPath();
    await request(saApp).get('/api/platform-stats/overview');
    // performanceRecord.groupBy 호출 인자 어디에도 where.organizationId가 없어야 함 (전체 집계)
    for (const call of vi.mocked(prisma.performanceRecord.groupBy).mock.calls) {
      const arg = call[0] as { where?: { organizationId?: unknown } };
      expect(arg.where?.organizationId).toBeUndefined();
    }
  });
});
