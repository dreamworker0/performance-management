/**
 * 페이지 권한 게이트 — 실적·상담·내보내기·통계 라우터.
 *
 * 이 네 라우터는 오랫동안 authenticate + orgGuard만 통과하면 어떤 역할이든
 * 기관 전체 실적을 조회·수정·일괄삭제·CSV 다운로드할 수 있었다. 같은 데이터를
 * 다루는 clients 라우터는 requireAnyPagePermission으로 막고 있었는데 여기만
 * 0건이었다(2026-09-03 전수 감사 보안 1~4위).
 *
 * 대표 차단 대상은 nutritionist다. 기본 권한이 dashboard 하나뿐이고
 * (lib/pagePermissions.ts ROLE_ADMIN_PAGES), 모바일도 급식일지 전용 탭만 쓴다.
 * 반대로 employee·instructor는 records:write가 기본이라 그대로 통과해야 한다.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../services/performanceRecordService.js', () => ({
  getPerformanceRecordsList: vi.fn(),
  createPerformanceRecordSingle: vi.fn(),
  createBulkAttendance: vi.fn(),
  updatePerformanceRecord: vi.fn(),
  deletePerformanceRecord: vi.fn(),
  bulkDeletePerformanceRecords: vi.fn(),
  bulkCreateAggregate: vi.fn(),
  bulkCreateIndividual: vi.fn(),
  bulkCreatePartner: vi.fn(),
}));

vi.mock('../services/statisticsService.js', () => ({
  getStatisticsByCategory: vi.fn(),
  getStatisticsByClient: vi.fn(),
  getStatisticsByAge: vi.fn(),
  getPerformanceOverview: vi.fn(),
  getMembersDemographics: vi.fn(),
  getActivityMonitor: vi.fn(),
}));

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    counselingRecord: { findMany: vi.fn(), create: vi.fn(), findFirst: vi.fn(), update: vi.fn(), delete: vi.fn() },
    performanceRecord: { findMany: vi.fn(), count: vi.fn() },
    client: { findFirst: vi.fn() },
    user: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn() },
    category: { findMany: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn() },
  },
}));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));

import performanceRecordsRouter from '../routes/performanceRecords.js';
import counselingRouter from '../routes/counseling.js';
import exportsRouter from '../routes/exports.js';
import statisticsRouter from '../routes/statistics.js';
import { getPerformanceRecordsList } from '../services/performanceRecordService.js';
import { getStatisticsByCategory, getPerformanceOverview } from '../services/statisticsService.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';
import { resolveRolePermissions } from '../lib/pagePermissions.js';
import type { AdminPagePermissions } from '../lib/pagePermissions.js';
import type { Role } from '../middleware/auth.js';

function makeApp(opts: {
  role: Role; uid: string; organizationId?: string | null; teamId?: string | null;
  pagePermissions?: AdminPagePermissions;
}) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    // authenticate와 동일하게 역할 기본 권한을 해석해 주입 (테스트에서 override 가능)
    const pagePermissions = opts.pagePermissions ?? resolveRolePermissions(opts.role, null, null);
    Object.assign(req, { organizationId: 'org1', teamId: null, ...opts, pagePermissions });
    next();
  });
  app.use('/api/performance-records', performanceRecordsRouter);
  app.use('/api/counseling', counselingRouter);
  app.use('/api/exports', exportsRouter);
  app.use('/api/statistics', statisticsRouter);
  app.use(errorHandler);
  return app;
}

/** 권한 none이 기본인 역할 — 게이트가 막아야 하는 대표 사례. */
const nutritionist = makeApp({ role: 'nutritionist', uid: 'nut-uid' });
const employee = makeApp({ role: 'employee', uid: 'emp-uid' });
const admin = makeApp({ role: 'admin', uid: 'admin-uid' });

const RANGE = '?from=2026-01-01&to=2026-01-31';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('실적 라우터(performance-records) 페이지 권한 게이트', () => {
  const blocked: [string, string, Record<string, unknown>?][] = [
    ['get', '/api/performance-records'],
    ['post', '/api/performance-records', { recordType: 'INDIVIDUAL' }],
    ['post', '/api/performance-records/bulk', {}],
    ['post', '/api/performance-records/bulk-aggregate', {}],
    ['post', '/api/performance-records/bulk-individual', {}],
    ['post', '/api/performance-records/bulk-partner', {}],
    ['post', '/api/performance-records/bulk-delete', { ids: ['r1'] }],
    ['post', '/api/performance-records/bulk-update', { ids: ['r1'], patch: { session: 2 } }],
    ['patch', '/api/performance-records/r1', {}],
    ['delete', '/api/performance-records/r1'],
  ];

  it.each(blocked)('권한 none인 nutritionist의 %s %s는 403', async (method, path, body) => {
    const res = await (request(nutritionist) as never as Record<string, (p: string) => request.Test>)[method](path)
      .send(body ?? {});

    expect(res.status).toBe(403);
    expect(getPerformanceRecordsList).not.toHaveBeenCalled();
  });

  it('employee는 기본 권한(records:write)으로 목록을 조회한다', async () => {
    vi.mocked(getPerformanceRecordsList).mockResolvedValueOnce([] as never);

    const res = await request(employee).get('/api/performance-records');

    expect(res.status).toBe(200);
    expect(getPerformanceRecordsList).toHaveBeenCalled();
  });

  it('records가 read뿐이면 쓰기는 막고 읽기는 통과한다', async () => {
    const readOnly = makeApp({ role: 'employee', uid: 'emp-uid', pagePermissions: { records: 'read' } });
    vi.mocked(getPerformanceRecordsList).mockResolvedValueOnce([] as never);

    expect((await request(readOnly).get('/api/performance-records')).status).toBe(200);
    expect((await request(readOnly).post('/api/performance-records/bulk-delete').send({ ids: ['r1'] })).status).toBe(403);
  });
});

describe('상담 라우터(counseling) 페이지 권한 게이트', () => {
  it('권한 none인 nutritionist의 목록 조회는 403', async () => {
    const res = await request(nutritionist).get('/api/counseling');

    expect(res.status).toBe(403);
    expect(prisma.counselingRecord.findMany).not.toHaveBeenCalled();
  });

  it('권한 none인 nutritionist의 등록은 403', async () => {
    const res = await request(nutritionist).post('/api/counseling').send({
      date: '2026-01-05', type: 'INDIVIDUAL', method: 'PHONE',
    });

    expect(res.status).toBe(403);
    expect(prisma.counselingRecord.create).not.toHaveBeenCalled();
  });

  it('employee는 기본 권한으로 본인 상담을 조회한다', async () => {
    vi.mocked(prisma.counselingRecord.findMany).mockResolvedValueOnce([] as never);

    const res = await request(employee).get('/api/counseling');

    expect(res.status).toBe(200);
  });
});

describe('내보내기 라우터(exports) 페이지 권한 게이트', () => {
  it('권한 none인 nutritionist의 실적 CSV 다운로드는 403', async () => {
    const res = await request(nutritionist).get('/api/exports/performance.csv');

    expect(res.status).toBe(403);
    expect(prisma.performanceRecord.findMany).not.toHaveBeenCalled();
  });

  it('admin은 그대로 CSV를 받는다', async () => {
    vi.mocked(prisma.performanceRecord.count).mockResolvedValueOnce(0 as never);
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([] as never);

    // 내보내기는 기간이 필수다(routes/exports.ts)
    const res = await request(admin).get(`/api/exports/performance.csv${RANGE}`);

    expect(res.status).toBe(200);
  });
});

describe('통계 라우터(statistics) 페이지 권한 게이트', () => {
  it('권한 none인 nutritionist의 사업별 통계는 403', async () => {
    const res = await request(nutritionist).get(`/api/statistics/by-category${RANGE}`);

    expect(res.status).toBe(403);
    expect(getStatisticsByCategory).not.toHaveBeenCalled();
  });

  it.each([
    ['/api/statistics/by-category'],
    ['/api/statistics/by-age'],
    ['/api/statistics/members'],
  ])('통계 화면 전용 %s는 progress 권한이 없는 employee에게 403', async (path) => {
    const res = await request(employee).get(`${path}${RANGE}`);

    expect(res.status).toBe(403);
  });

  it('by-client도 통계 화면 전용이라 employee에게 403', async () => {
    const res = await request(employee).get(`/api/statistics/by-client/c1${RANGE}`);

    expect(res.status).toBe(403);
  });

  // 대시보드(/admin/dashboard)는 모든 역할의 착지 화면이고 RecordsDashboard가
  // 이 두 엔드포인트를 호출한다. progress로 막으면 대시보드가 깨진다.
  it.each([
    ['/api/statistics/performance-overview'],
    ['/api/statistics/activity-monitor'],
  ])('대시보드가 쓰는 %s는 dashboard 권한만으로 통과한다', async (path) => {
    vi.mocked(getPerformanceOverview).mockResolvedValue({} as never);

    const res = await request(employee).get(`${path}${RANGE}`);

    expect(res.status).toBe(200);
  });

  it('dashboard까지 none이면 대시보드 통계도 403', async () => {
    const noAccess = makeApp({ role: 'employee', uid: 'emp-uid', pagePermissions: {} });

    const res = await request(noAccess).get(`/api/statistics/performance-overview${RANGE}`);

    expect(res.status).toBe(403);
  });

  it('progress 권한이 있으면 통계 화면 엔드포인트가 통과한다', async () => {
    const statsUser = makeApp({ role: 'employee', uid: 'emp-uid', pagePermissions: { progress: 'read' } });
    vi.mocked(getStatisticsByCategory).mockResolvedValueOnce({ rows: [] } as never);

    const res = await request(statsUser).get(`/api/statistics/by-category${RANGE}`);

    expect(res.status).toBe(200);
  });
});
