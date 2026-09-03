// 내보내기 라우트(routes/exports.ts) 입력 검증·조직 격리 단위 테스트
import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    performanceRecord: { findMany: vi.fn(), count: vi.fn() },
    category: { findFirst: vi.fn(), findMany: vi.fn() },
    user: { findUnique: vi.fn() },
  },
}));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));

import router from '../routes/exports.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';
import { resolveRolePermissions } from '../lib/pagePermissions.js';
import type { AdminPagePermissions } from '../lib/pagePermissions.js';
import type { Role } from '../middleware/auth.js';

function makeApp(opts: {
  role: Role; uid: string; organizationId: string | null; teamId?: string | null;
  pagePermissions?: AdminPagePermissions;
}) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    // authenticate와 동일하게 역할 기본 권한을 해석해 주입 (라우터의 페이지 게이트가 이를 읽는다)
    const pagePermissions = opts.pagePermissions ?? resolveRolePermissions(opts.role, null, null);
    Object.assign(req, { ...opts, teamId: opts.teamId ?? null, pagePermissions });
    next();
  });
  app.use('/api/exports', router);
  app.use(errorHandler);
  return app;
}

const adminApp = makeApp({ role: 'admin', uid: 'admin-uid', organizationId: 'org1' });

/** 기간은 필수라 스코프 테스트에도 붙인다. */
const RANGE = { from: '2026-01-01', to: '2026-12-31' };

beforeEach(() => {
  vi.mocked(prisma.performanceRecord.findMany).mockReset().mockResolvedValue([] as never);
  vi.mocked(prisma.performanceRecord.count).mockReset().mockResolvedValue(0 as never);
  vi.mocked(prisma.category.findFirst).mockReset();
  vi.mocked(prisma.category.findMany).mockReset().mockResolvedValue([] as never);
  vi.mocked(prisma.user.findUnique).mockReset().mockResolvedValue({ teamId: null } as never);
});

describe('GET /api/exports/performance.csv — 입력 검증', () => {
  it('organizationId 없으면 403', async () => {
    const app = makeApp({ role: 'admin', uid: 'x', organizationId: null });
    const res = await request(app).get('/api/exports/performance.csv');
    expect(res.status).toBe(403);
  });

  it('from이 잘못된 날짜 형식이면 400 (findMany 미호출)', async () => {
    const res = await request(adminApp)
      .get('/api/exports/performance.csv')
      .query({ from: 'garbage' });
    expect(res.status).toBe(400);
    expect(vi.mocked(prisma.performanceRecord.findMany)).not.toHaveBeenCalled();
  });

  it('to가 YYYY-MM-DD가 아니면 400', async () => {
    const res = await request(adminApp)
      .get('/api/exports/performance.csv')
      .query({ to: '2026/01/01' });
    expect(res.status).toBe(400);
  });

  // 기간이 없으면 기관 전체 기간의 실적을 include 5개와 함께 통째로 메모리에 올렸다.
  // 이 라우트가 저장소에서 가장 큰 단일 조회 위험이었다.
  it('기간(from·to)이 없으면 400 — findMany 미호출', async () => {
    const res = await request(adminApp).get('/api/exports/performance.csv');
    expect(res.status).toBe(400);
    expect(vi.mocked(prisma.performanceRecord.findMany)).not.toHaveBeenCalled();
  });

  it('from만 있고 to가 없으면 400', async () => {
    const res = await request(adminApp)
      .get('/api/exports/performance.csv')
      .query({ from: '2026-01-01' });
    expect(res.status).toBe(400);
  });

  it('기간을 주면 200 + CSV 헤더 + organizationId 격리', async () => {
    const res = await request(adminApp)
      .get('/api/exports/performance.csv')
      .query({ from: '2026-01-01', to: '2026-12-31' });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    const arg = vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]?.[0] as {
      where: { organizationId: string };
    };
    expect(arg.where.organizationId).toBe('org1');
  });

  it('내보낼 건수가 상한을 넘으면 400 — 조회 전에 막는다', async () => {
    vi.mocked(prisma.performanceRecord.count).mockResolvedValueOnce(50_001 as never);

    const res = await request(adminApp)
      .get('/api/exports/performance.csv')
      .query({ from: '2020-01-01', to: '2030-12-31' });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('50,001');
    expect(vi.mocked(prisma.performanceRecord.findMany)).not.toHaveBeenCalled();
  });

  it('상한 이하면 그대로 통과한다', async () => {
    vi.mocked(prisma.performanceRecord.count).mockResolvedValueOnce(50_000 as never);

    const res = await request(adminApp)
      .get('/api/exports/performance.csv')
      .query({ from: '2026-01-01', to: '2026-12-31' });

    expect(res.status).toBe(200);
  });

  it('건수 세기는 실제 조회와 같은 where를 쓴다', async () => {
    await request(adminApp)
      .get('/api/exports/performance.csv')
      .query({ from: '2026-01-01', to: '2026-12-31' });

    const countWhere = vi.mocked(prisma.performanceRecord.count).mock.calls[0]?.[0]?.where;
    const findWhere = (vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]?.[0] as { where: unknown }).where;
    expect(countWhere).toEqual(findWhere);
  });

  it('유효한 날짜 범위는 200', async () => {
    const res = await request(adminApp)
      .get('/api/exports/performance.csv')
      .query({ from: '2026-01-01', to: '2026-12-31' });
    expect(res.status).toBe(200);
  });
});

describe('GET /api/exports/performance.csv — 역할 스코프(기관 내 권한 경계)', () => {
  it('instructor 내보내기는 담당 사업(categoryId)으로 스코프된다', async () => {
    // scopeCategoriesForRole 내부: 담당 leaf 조회(category.findMany) + teamId 조회(user.findUnique)
    vi.mocked(prisma.category.findMany).mockResolvedValue([
      { id: 'c1', path: '/svc1', fiscalYear: 2026 },
    ] as never);

    const app = makeApp({ role: 'instructor', uid: 'inst1', organizationId: 'org1', teamId: null });
    const res = await request(app).get('/api/exports/performance.csv').query(RANGE);
    expect(res.status).toBe(200);

    const arg = vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]?.[0] as {
      where: { organizationId: string; categoryId?: { in: string[] } };
    };
    // 스코프 미적용 시 categoryId 필터가 없어 담당 밖 전체 기관 실적이 유출된다 → 회귀 방지
    expect(arg.where.categoryId).toEqual({ in: ['c1'] });
  });

  it('담당 사업이 하나도 없는 instructor는 빈 스코프(어떤 실적도 안 나감)', async () => {
    vi.mocked(prisma.category.findMany).mockResolvedValue([] as never);
    const app = makeApp({ role: 'instructor', uid: 'inst2', organizationId: 'org1', teamId: null });
    const res = await request(app).get('/api/exports/performance.csv').query(RANGE);
    expect(res.status).toBe(200);
    const arg = vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]?.[0] as {
      where: { categoryId?: { in: string[] } };
    };
    expect(arg.where.categoryId).toEqual({ in: [] });
  });

  it('admin은 스코프 없이 전체 실적을 내보낸다', async () => {
    const res = await request(adminApp).get('/api/exports/performance.csv').query(RANGE);
    expect(res.status).toBe(200);
    const arg = vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]?.[0] as {
      where: { categoryId?: unknown };
    };
    expect(arg.where.categoryId).toBeUndefined();
  });
});
