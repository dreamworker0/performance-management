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

import { getPerformanceOverview, getStatisticsByAge, getStatisticsByCategory } from '../services/statisticsPerformanceService.js';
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

// 그래프 통계의 분포(성별·나이대·소득구분)가 전부 연인원 기준이라, 실인원 기준으로도
// 보고 싶다는 요청이 왔다(2026-12). 사람마다 한 번씩 센 분포를 따로 돌려준다.
describe('그래프 통계 — 실인원 기준 분포', () => {
  const rec = (clientId: string, extra: Partial<Record<string, unknown>> = {}) => ({
    categoryId: 'cat-1', recordType: 'INDIVIDUAL', clientId, partnerId: null, headCount: null, isPaid: false,
    freeMaleCount: null, freeFemaleCount: null, paidMaleCount: null, paidFemaleCount: null,
    ...extra,
  });

  it('여러 번 온 사람도 분포에는 한 번만 센다', async () => {
    mockGroupByFrom(prisma, [
      rec('w1', { gender: 'female', birthDate: new Date('1950-05-01'), incomeName: '수급자' }),
      rec('w1'), rec('w1'), // 같은 사람이 세 번
      rec('m1', { gender: 'male', birthDate: new Date('1990-05-01'), incomeName: '일반' }),
    ]);

    const res = await overview();

    // 연인원 분포는 그대로
    expect(res.breakdown.freeFemale).toBe(3);
    expect(res.breakdown.freeMale).toBe(1);

    // 실인원 분포
    expect(res.unique.persons).toBe(2);
    expect(res.unique.breakdown).toMatchObject({ freeFemale: 1, freeMale: 1, paidFemale: 0, paidMale: 0 });
    const income = Object.fromEntries(res.unique.income.map((r) => [r.name, r.total]));
    expect(income).toEqual({ 수급자: 1, 일반: 1 });
    expect(res.unique.age.reduce((s, a) => s + a.total, 0)).toBe(2);
  });

  it('유료와 무료를 모두 이용한 사람은 양쪽에 한 번씩 들어간다', async () => {
    mockGroupByFrom(prisma, [
      rec('w1', { gender: 'female' }),
      rec('w1', { isPaid: true }),
    ]);

    const res = await overview();

    expect(res.unique.persons).toBe(1);
    expect(res.unique.breakdown).toMatchObject({ freeFemale: 1, paidFemale: 1 });
    // 성별·나이·소득 분포는 사람당 한 번
    expect(res.unique.income.reduce((s, r) => s + r.total, 0)).toBe(1);
  });

  it('단체는 실인원(uniqueClients)에는 들어가도 분포의 개인 실인원에는 들어가지 않는다', async () => {
    mockGroupByFrom(prisma, [
      rec('w1', { gender: 'female' }),
      { categoryId: 'cat-1', recordType: 'PARTNER', clientId: null, partnerId: 'p-1', headCount: 10, isPaid: null,
        freeMaleCount: null, freeFemaleCount: null, paidMaleCount: null, paidFemaleCount: null },
    ]);

    const res = await overview();

    expect(res.uniqueClients).toBe(2);
    expect(res.unique.persons).toBe(1);
  });
});

// 현황판에서 유료/무료를 보고 싶다는 의견(C-6). 미지정을 무료에 섞으면 고칠 것이 남았는지 모른다.
describe('실적 현황판 — 유료·무료·미지정', () => {
  const base = { categoryId: 'cat-1', clientId: null, partnerId: null, headCount: null,
    freeMaleCount: null, freeFemaleCount: null, paidMaleCount: null, paidFemaleCount: null };

  it('유형마다 사람 수로 나눠 세고, 셋의 합은 총 연인원과 같다', async () => {
    mockGroupByFrom(prisma, [
      { ...base, recordType: 'INDIVIDUAL', clientId: 'a', isPaid: true },
      { ...base, recordType: 'ATTENDANCE', clientId: 'a', isPaid: false },
      { ...base, recordType: 'ATTENDANCE', clientId: 'b', isPaid: null },
      { ...base, recordType: 'AGGREGATE', isPaid: null, freeMaleCount: 3, freeFemaleCount: 4, paidMaleCount: 5, paidFemaleCount: 6 },
      { ...base, recordType: 'PARTNER', partnerId: 'p1', headCount: 10, isPaid: null },
      { ...base, recordType: 'PARTNER', partnerId: 'p1', headCount: 20, isPaid: true },
    ]);

    const res = await overview();

    // 인원·건수(AGGREGATE)는 칸 자체가 유료·무료로 나뉘어 있어 미지정이 아니다.
    expect(res.paidSplit).toEqual({ paid: 1 + 11 + 20, free: 1 + 7, unset: 1 + 10, unsetRecords: 2 });
    expect(res.paidSplit.paid + res.paidSplit.free + res.paidSplit.unset)
      .toBe(res.individualTotal + res.aggregateTotal);
    // 유료·무료로 나눠 받아도 같은 단체는 실인원 1이다.
    expect(res.uniqueClients).toBe(3);
  });

  it('집계의 성별 미상 인원도 무료·유료에 맞게 센다', async () => {
    mockGroupByFrom(prisma, [
      { ...base, recordType: 'AGGREGATE', isPaid: null, freeMaleCount: 1, freeUnknownCount: 30, paidUnknownCount: 5 },
    ]);

    const res = await overview();

    expect(res.paidSplit).toEqual({ paid: 5, free: 31, unset: 0, unsetRecords: 0 });
    expect(res.aggregateTotal).toBe(36);
  });
});

// 통계의 무료 인원에 미지정이 섞여, 엑셀에서 '무료'만 센 수와 맞지 않았다(2026-12-25).
describe('통계 표·그래프 — 미지정을 무료로 세지 않는다', () => {
  const visit = (clientId: string, isPaid: boolean | null, gender: string | null) => ({
    categoryId: 'cat-1', recordType: 'INDIVIDUAL', clientId, partnerId: null, headCount: null, isPaid, gender,
    freeMaleCount: null, freeFemaleCount: null, paidMaleCount: null, paidFemaleCount: null,
    date: new Date('2026-03-02'), session: 1,
  });
  const args = ['org-1', 'admin' as never, 'u1', null, new Date('2026-01-01'), new Date('2026-12-31')] as const;

  beforeEach(() => {
    mockGroupByFrom(prisma, [
      visit('m', false, 'male'), visit('m', null, 'male'), visit('m', null, 'male'),
      visit('f', null, 'female'), visit('p', true, 'female'), visit('x', null, null),
    ]);
  });

  it('사업 분류별 — 계는 그대로고 미지정만 따로 나온다', async () => {
    const { rows } = await getStatisticsByCategory(...args);
    expect(rows[0]).toMatchObject({
      uniqueFreeMale: 1, uniqueFreeFemale: 0, uniqueUnsetMale: 1, uniqueUnsetFemale: 1, uniquePaidFemale: 1, uniqueUnknown: 1,
      totalFreeMale: 1, totalFreeFemale: 0, totalUnsetMale: 2, totalUnsetFemale: 1, totalUnknown: 1,
      uniqueClientTotal: 4, totalAll: 6,
    });
  });

  it('나이대별 — 계는 그대로고 미지정만 따로 나온다', async () => {
    const { rows } = await getStatisticsByAge(...args);
    const row = rows.find((r) => r.total > 0);
    expect(row).toMatchObject({ totalFreeMale: 1, totalUnsetMale: 2, totalUnsetFemale: 1, totalPaidFemale: 1, total: 5 });
  });

  it('그래프 — 연인원은 칸을 더하면 전체가 되고, 실인원은 해당하는 칸마다 센다', async () => {
    const res = await overview();
    expect(res.breakdown).toEqual({
      paidMale: 0, paidFemale: 1, paidUnknown: 0, freeMale: 1, freeFemale: 0, freeUnknown: 0, unsetMale: 2, unsetFemale: 1, unsetUnknown: 1,
    });
    expect(Object.values(res.breakdown).reduce((a, b) => a + b, 0)).toBe(res.individualTotal);
    expect(res.unique.breakdown).toMatchObject({ freeMale: 1, unsetMale: 1, unsetFemale: 1, unsetUnknown: 1, paidFemale: 1 });
  });
});
