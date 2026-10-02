import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    category: { findFirst: vi.fn(), findMany: vi.fn(), findUnique: vi.fn() },
    client: { findFirst: vi.fn(), findMany: vi.fn() },
    performanceRecord: { findMany: vi.fn(), findFirst: vi.fn(), count: vi.fn(), groupBy: vi.fn() },
    programEnrollment: { findFirst: vi.fn() },
    organization: { findUnique: vi.fn() },
    user: { findUnique: vi.fn(), findMany: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));

import router from '../routes/statistics.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';
import { resolveRolePermissions } from '../lib/pagePermissions.js';
import type { Role } from '../middleware/auth.js';

function makeApp(opts: { role: Role; uid: string; organizationId: string | null; teamId?: string | null }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, {
      ...opts,
      teamId: opts.teamId ?? null,
      pagePermissions: resolveRolePermissions(opts.role, null, null),
    });
    next();
  });
  app.use('/api/statistics', router);
  app.use(errorHandler);
  return app;
}

const adminApp = makeApp({ role: 'admin', uid: 'admin-uid', organizationId: 'org1' });

function leaf(id: string, name: string, assigned: string[] = [], instructors: string[] = []) {
  return { id, name, path: `/A/${name}`, assignedUserIds: assigned, instructorUserIds: instructors };
}

/**
 * 조회 순서대로 목을 깐다:
 *   category.findMany(leaf 목록) → groupBy(사업별 실적 유무) → user.findMany(미입력 담당자 이름)
 *   → performanceRecord.findMany(최근 입력) → groupBy(직원별 건수) → groupBy(직원별 마지막 입력)
 *   → user.findMany(직원 목록)
 */
function given(opts: {
  leaves: ReturnType<typeof leaf>[];
  catsWithRecords?: string[];
  counts?: Array<{ createdById: string; n: number }>;
  lasts?: Array<{ createdById: string; at: string | null }>;
  employees: Array<{ id: string; name: string; role: string }>;
}) {
  vi.mocked(prisma.category.findMany).mockResolvedValueOnce(opts.leaves as never);
  vi.mocked(prisma.performanceRecord.groupBy)
    .mockResolvedValueOnce((opts.catsWithRecords ?? []).map((categoryId) => ({ categoryId })) as never)
    .mockResolvedValueOnce(
      (opts.counts ?? []).map((c) => ({ createdById: c.createdById, _count: { _all: c.n } })) as never,
    )
    .mockResolvedValueOnce(
      (opts.lasts ?? []).map((l) => ({
        createdById: l.createdById,
        _max: { createdAt: l.at ? new Date(l.at) : null },
      })) as never,
    );
  vi.mocked(prisma.user.findMany)
    .mockResolvedValueOnce([] as never)              // 미입력 사업 담당자 이름
    .mockResolvedValueOnce(opts.employees as never); // 직원 목록
  vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([] as never);
}

beforeEach(() => {
  vi.mocked(prisma.category.findMany).mockReset();
  vi.mocked(prisma.performanceRecord.groupBy).mockReset();
  vi.mocked(prisma.performanceRecord.findMany).mockReset();
  vi.mocked(prisma.user.findMany).mockReset();
});

function get(url = '/api/statistics/activity-monitor?from=2026-09-01&to=2026-09-30') {
  return request(adminApp).get(url);
}

// "직원별 입력 현황에 어떤 통계가 나와야 하나" — 건수만으로는 0건이 설명되지 않는다.
// 담당 사업이 없어 0건인 사람과, 담당이 다섯인데 하나도 안 넣은 사람은 다른 상황이다.
describe('GET /api/statistics/activity-monitor — 직원별 입력 현황', () => {
  it('담당 사업 수와 그중 미입력 수를 함께 센다', async () => {
    given({
      leaves: [
        leaf('l1', '한글교실', ['u1']),
        leaf('l2', '서예교실', ['u1']),
        leaf('l3', '요가교실', ['u2']),
      ],
      catsWithRecords: ['l1'], // l2·l3은 이 달에 실적이 없다
      counts: [{ createdById: 'u1', n: 7 }],
      lasts: [{ createdById: 'u1', at: '2026-09-15T02:00:00.000Z' }],
      employees: [
        { id: 'u1', name: '김종원', role: 'employee' },
        { id: 'u2', name: '나재현', role: 'employee' },
      ],
    });

    const res = await get();

    expect(res.status).toBe(200);
    const byName = Object.fromEntries(
      res.body.employeeActivity.map((e: { name: string }) => [e.name, e]),
    );
    expect(byName['김종원']).toMatchObject({ count: 7, assignedCount: 2, uninputCount: 1 });
    // 담당 하나뿐인데 그것도 안 넣었다 — 같은 "0건"이라도 이쪽이 급하다.
    expect(byName['나재현']).toMatchObject({ count: 0, assignedCount: 1, uninputCount: 1 });
  });

  it('강사로 배정된 사업도 그 사람의 담당으로 센다', async () => {
    given({
      leaves: [leaf('l1', '한글교실', [], ['u3'])],
      catsWithRecords: [],
      employees: [{ id: 'u3', name: '권민지', role: 'instructor' }],
    });

    const res = await get();

    expect(res.body.employeeActivity[0]).toMatchObject({
      name: '권민지', assignedCount: 1, uninputCount: 1,
    });
  });

  it('마지막 입력 일시는 기간 밖까지 본다 — 이번 달 0건인 사람에게 필요한 정보다', async () => {
    given({
      leaves: [leaf('l1', '한글교실', ['u1'])],
      catsWithRecords: [],
      counts: [], // 이번 달 0건
      lasts: [{ createdById: 'u1', at: '2026-06-20T05:30:00.000Z' }],
      employees: [{ id: 'u1', name: '김종원', role: 'employee' }],
    });

    const res = await get();

    expect(res.body.employeeActivity[0]).toMatchObject({
      count: 0,
      lastInputAt: '2026-06-20T05:30:00.000Z',
    });
    // 두 번째 groupBy만 date 조건이 없다 — 기간으로 자르면 답이 늘 빈칸이 된다.
    const lastCall = vi.mocked(prisma.performanceRecord.groupBy).mock.calls[2]![0] as {
      where: Record<string, unknown>;
    };
    expect(lastCall.where).not.toHaveProperty('date');
    expect(lastCall.where).toMatchObject({ organizationId: 'org1' });
  });

  it('한 번도 입력한 적이 없으면 마지막 입력은 빈칸이다', async () => {
    given({
      leaves: [leaf('l1', '한글교실', ['u1'])],
      catsWithRecords: [],
      employees: [{ id: 'u1', name: '김종원', role: 'employee' }],
    });

    const res = await get();

    expect(res.body.employeeActivity[0].lastInputAt).toBeNull();
  });

  it('손이 가야 하는 사람이 위로 온다 — 미입력 담당이 많은 순', async () => {
    given({
      leaves: [
        leaf('l1', '한글교실', ['u1']),
        leaf('l2', '서예교실', ['u2']),
        leaf('l3', '요가교실', ['u2']),
        leaf('l4', '탁구교실', ['u3']),
      ],
      catsWithRecords: ['l1'],
      counts: [{ createdById: 'u1', n: 3 }],
      employees: [
        { id: 'u1', name: '김종원', role: 'employee' },
        { id: 'u2', name: '나재현', role: 'employee' },
        { id: 'u3', name: '권민지', role: 'employee' },
      ],
    });

    const res = await get();

    // 나재현 2개 미입력 → 권민지 1개 → 김종원 0개
    expect(res.body.employeeActivity.map((e: { name: string }) => e.name)).toEqual([
      '나재현', '권민지', '김종원',
    ]);
  });

  // 직원이 모두 관리자 역할인 기관에서 "등록된 직원이 없습니다"만 떴다 — 관리자도 실적을 넣는다.
  it('관리자 역할 직원도 직원별 현황에 넣는다', async () => {
    given({
      leaves: [leaf('l1', '한글교실', ['u1']), leaf('l2', '서예교실', ['u1'])],
      catsWithRecords: ['l1'], // l2가 미입력이라 담당자 이름 조회가 먼저 일어난다(given의 순서)
      counts: [{ createdById: 'u1', n: 2 }],
      employees: [{ id: 'u1', name: '권민지', role: 'admin' }],
    });

    const res = await get();

    const calls = vi.mocked(prisma.user.findMany).mock.calls;
    const employeeQuery = calls[calls.length - 1]![0] as { where: { role: { in: string[] } } };
    expect(employeeQuery.where.role.in).toContain('admin');
    expect(res.body.employeeActivity[0]).toMatchObject({ name: '권민지', count: 2 });
  });

  it('강사에게는 직원별 현황을 주지 않는다', async () => {
    const instructorApp = makeApp({ role: 'instructor', uid: 'u3', organizationId: 'org1' });
    vi.mocked(prisma.category.findMany)
      // 강사는 scopeCategoriesForRole이 먼저 담당 leaf를 조회한다(admin은 이 쿼리가 없다).
      // path를 한 단계로 둬서 조상 조회까지 일어나지 않게 한다.
      .mockResolvedValueOnce([{ id: 'l1', path: '/한글교실', fiscalYear: 2026 }] as never)
      .mockResolvedValueOnce([leaf('l1', '한글교실')] as never);
    vi.mocked(prisma.performanceRecord.groupBy).mockResolvedValueOnce([] as never);
    vi.mocked(prisma.user.findMany).mockResolvedValueOnce([] as never);
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([] as never);

    const res = await request(instructorApp).get(
      '/api/statistics/activity-monitor?from=2026-09-01&to=2026-09-30',
    );

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ employeeActivity: [] });
  });
});
