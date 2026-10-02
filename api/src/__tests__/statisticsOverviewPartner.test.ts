import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    category: { findMany: vi.fn() },
    organization: { findUnique: vi.fn() },
    performanceRecord: { findMany: vi.fn(), groupBy: vi.fn() },
    client: { findMany: vi.fn() },
  },
}));
vi.mock('../middleware/auth.js', () => ({ scopeCategoriesForRole: vi.fn(async () => ({})) }));
vi.mock('../lib/statsGuard.js', () => ({ assertStatsScope: vi.fn() }));

import { getPerformanceOverview } from '../services/statisticsPerformanceService.js';
import { prisma } from '../lib/prisma.js';
import { mockGroupByFrom } from './helpers/fakeGroupBy.js';

const LEAF = {
  id: 'cat-1',
  path: '/곁에있기과/동네안녕-상가인사캠페인',
  name: '동네안녕-상가인사캠페인',
  targetCount: null,
  targetUniquePeople: null,
  targetTotalPeople: null,
};

function overview() {
  return getPerformanceOverview(
    'org-1', 'admin' as never, 'u1', null,
    new Date('2026-01-01'), new Date('2026-12-31'),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(prisma.category.findMany).mockResolvedValue([LEAF] as never);
  vi.mocked(prisma.organization.findUnique).mockResolvedValue({ clientExtraFieldsDef: null } as never);
});

// 그래프 통계를 "기능별"로 보면 부서마다 같은 이름의 기능('지역조직')이 따로 나왔다.
// 기관 전체 기준으로 같은 이름끼리 합친다. 실인원은 더하지 않고 합집합으로 센다.
describe('그래프 통계 — 단계별 표는 이름 기준으로 기관 전체를 합친다', () => {
  const leaf = (id: string, path: string) => ({
    id, path, name: path.split('/').pop()!, targetCount: null, targetUniquePeople: null, targetTotalPeople: null,
  });
  const person = (categoryId: string, clientId: string) => ({
    categoryId, recordType: 'INDIVIDUAL', clientId, partnerId: null, headCount: null, isPaid: false,
    freeMaleCount: null, freeFemaleCount: null, paidMaleCount: null, paidFemaleCount: null, gender: 'female',
  });

  it('다른 부서의 같은 이름 기능을 한 줄로 합치고, 두 곳에 온 사람은 한 번만 센다', async () => {
    vi.mocked(prisma.category.findMany).mockResolvedValue([
      leaf('a', '/곁에있기과/지역조직/주민모임'),
      leaf('b', '/이어주기과/지역조직/마을곳곳'),
      leaf('c', '/이어주기과/서비스/무료급식'),
    ] as never);
    mockGroupByFrom(prisma, [
      person('a', 'k1'), person('a', 'k2'),
      person('b', 'k1'), // k1은 두 부서의 지역조직에 모두 왔다
      person('c', 'k3'),
    ]);

    const res = await overview();

    const byFunction = Object.fromEntries(res.byDepth[2]!.map((r) => [r.name, r]));
    expect(Object.keys(byFunction).sort()).toEqual(['서비스', '지역조직']);
    expect(byFunction['지역조직']).toMatchObject({ total: 3, unique: 2 });
    expect(byFunction['서비스']).toMatchObject({ total: 1, unique: 1 });

    // 가장 깊은 단계(세부사업)는 이름 그대로
    expect(res.byDepth[3]!.map((r) => r.name).sort()).toEqual(['마을곳곳', '무료급식', '주민모임']);
  });
});

// 단체는 참여자 개인을 식별하지 않지만 단체 자체가 하나의 참여 주체다.
// 현황판만 이것을 0으로 세고 있었다(통계 탭은 진작 1로 셌다).
describe('실적 현황판 — 단체 실적의 실인원', () => {
  it('단체 1곳은 인원수와 무관하게 실인원 1로 센다', async () => {
    mockGroupByFrom(prisma, [
      { categoryId: 'cat-1', recordType: 'PARTNER', clientId: null, partnerId: 'p-1', headCount: 10, isPaid: null,
        freeMaleCount: null, freeFemaleCount: null, paidMaleCount: null, paidFemaleCount: null },
    ]);

    const res = await overview();

    expect(res.uniqueClients).toBe(1);
    expect(res.byCategory[0]).toMatchObject({ total: 10, unique: 1 });
  });

  it('같은 단체가 여러 번 와도 실인원은 1, 연인원은 모두 더한다', async () => {
    mockGroupByFrom(prisma, [
      { categoryId: 'cat-1', recordType: 'PARTNER', clientId: null, partnerId: 'p-1', headCount: 10, isPaid: null,
        freeMaleCount: null, freeFemaleCount: null, paidMaleCount: null, paidFemaleCount: null },
      { categoryId: 'cat-1', recordType: 'PARTNER', clientId: null, partnerId: 'p-1', headCount: 4, isPaid: null,
        freeMaleCount: null, freeFemaleCount: null, paidMaleCount: null, paidFemaleCount: null },
    ]);

    const res = await overview();

    expect(res.uniqueClients).toBe(1);
    expect(res.byCategory[0]).toMatchObject({ total: 14, unique: 1 });
  });

  it('단체가 다르면 각각 1로 센다', async () => {
    mockGroupByFrom(prisma, [
      { categoryId: 'cat-1', recordType: 'PARTNER', clientId: null, partnerId: 'p-1', headCount: 10, isPaid: null,
        freeMaleCount: null, freeFemaleCount: null, paidMaleCount: null, paidFemaleCount: null },
      { categoryId: 'cat-1', recordType: 'PARTNER', clientId: null, partnerId: 'p-2', headCount: 1, isPaid: null,
        freeMaleCount: null, freeFemaleCount: null, paidMaleCount: null, paidFemaleCount: null },
    ]);

    const res = await overview();

    expect(res.uniqueClients).toBe(2);
    expect(res.byCategory[0]).toMatchObject({ total: 11, unique: 2 });
  });

  it('이용자와 단체는 같은 실인원에서 서로 덮어쓰지 않는다', async () => {
    // 이용자 id와 단체 id가 우연히 같아도 각각 1명·1곳이어야 한다.
    mockGroupByFrom(prisma, [
      { categoryId: 'cat-1', recordType: 'INDIVIDUAL', clientId: 'x1', partnerId: null, headCount: null, isPaid: false,
        freeMaleCount: null, freeFemaleCount: null, paidMaleCount: null, paidFemaleCount: null,
        gender: 'male' },
      { categoryId: 'cat-1', recordType: 'PARTNER', clientId: null, partnerId: 'x1', headCount: 3, isPaid: null,
        freeMaleCount: null, freeFemaleCount: null, paidMaleCount: null, paidFemaleCount: null },
    ]);

    const res = await overview();

    expect(res.uniqueClients).toBe(2);
    expect(res.byCategory[0]).toMatchObject({ total: 4, unique: 2 });
  });
});
