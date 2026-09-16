import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    category: { findMany: vi.fn() },
    organization: { findUnique: vi.fn() },
    performanceRecord: { findMany: vi.fn() },
  },
}));
vi.mock('../middleware/auth.js', () => ({ scopeCategoriesForRole: vi.fn(async () => ({})) }));
vi.mock('../lib/statsGuard.js', () => ({ assertStatsScope: vi.fn() }));

import { getPerformanceOverview } from '../services/statisticsPerformanceService.js';
import { prisma } from '../lib/prisma.js';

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

// 단체는 참여자 개인을 식별하지 않지만 단체 자체가 하나의 참여 주체다.
// 현황판만 이것을 0으로 세고 있었다(통계 탭은 진작 1로 셌다).
describe('실적 현황판 — 단체 실적의 실인원', () => {
  it('단체 1곳은 인원수와 무관하게 실인원 1로 센다', async () => {
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValue([
      { categoryId: 'cat-1', recordType: 'PARTNER', clientId: null, partnerId: 'p-1', headCount: 10, isPaid: null,
        freeMaleCount: null, freeFemaleCount: null, paidMaleCount: null, paidFemaleCount: null, client: null },
    ] as never);

    const res = await overview();

    expect(res.uniqueClients).toBe(1);
    expect(res.byCategory[0]).toMatchObject({ total: 10, unique: 1 });
  });

  it('같은 단체가 여러 번 와도 실인원은 1, 연인원은 모두 더한다', async () => {
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValue([
      { categoryId: 'cat-1', recordType: 'PARTNER', clientId: null, partnerId: 'p-1', headCount: 10, isPaid: null,
        freeMaleCount: null, freeFemaleCount: null, paidMaleCount: null, paidFemaleCount: null, client: null },
      { categoryId: 'cat-1', recordType: 'PARTNER', clientId: null, partnerId: 'p-1', headCount: 4, isPaid: null,
        freeMaleCount: null, freeFemaleCount: null, paidMaleCount: null, paidFemaleCount: null, client: null },
    ] as never);

    const res = await overview();

    expect(res.uniqueClients).toBe(1);
    expect(res.byCategory[0]).toMatchObject({ total: 14, unique: 1 });
  });

  it('단체가 다르면 각각 1로 센다', async () => {
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValue([
      { categoryId: 'cat-1', recordType: 'PARTNER', clientId: null, partnerId: 'p-1', headCount: 10, isPaid: null,
        freeMaleCount: null, freeFemaleCount: null, paidMaleCount: null, paidFemaleCount: null, client: null },
      { categoryId: 'cat-1', recordType: 'PARTNER', clientId: null, partnerId: 'p-2', headCount: 1, isPaid: null,
        freeMaleCount: null, freeFemaleCount: null, paidMaleCount: null, paidFemaleCount: null, client: null },
    ] as never);

    const res = await overview();

    expect(res.uniqueClients).toBe(2);
    expect(res.byCategory[0]).toMatchObject({ total: 11, unique: 2 });
  });

  it('이용자와 단체는 같은 실인원에서 서로 덮어쓰지 않는다', async () => {
    // 이용자 id와 단체 id가 우연히 같아도 각각 1명·1곳이어야 한다.
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValue([
      { categoryId: 'cat-1', recordType: 'INDIVIDUAL', clientId: 'x1', partnerId: null, headCount: null, isPaid: false,
        freeMaleCount: null, freeFemaleCount: null, paidMaleCount: null, paidFemaleCount: null,
        client: { id: 'x1', profile: { gender: 'male', birthDate: null, incomeBracket: null } } },
      { categoryId: 'cat-1', recordType: 'PARTNER', clientId: null, partnerId: 'x1', headCount: 3, isPaid: null,
        freeMaleCount: null, freeFemaleCount: null, paidMaleCount: null, paidFemaleCount: null, client: null },
    ] as never);

    const res = await overview();

    expect(res.uniqueClients).toBe(2);
    expect(res.byCategory[0]).toMatchObject({ total: 4, unique: 2 });
  });
});
