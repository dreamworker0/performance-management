import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    category: { findMany: vi.fn() },
    client: { findMany: vi.fn() },
    partnerOrganization: { findMany: vi.fn() },
    performanceRecord: { createMany: vi.fn(), findMany: vi.fn() },
  },
}));

import {
  bulkCreateAggregate,
  bulkCreateIndividual,
  bulkCreatePartner,
  type BulkContext,
} from '../services/performanceBulkService.js';
import { prisma } from '../lib/prisma.js';

const instructorCtx: BulkContext = {
  organizationId: 'org1',
  role: 'instructor',
  uid: 'inst-uid',
  teamId: null,
};

const employeeCtx: BulkContext = {
  organizationId: 'org1',
  role: 'employee',
  uid: 'emp-uid',
  teamId: null,
};

const adminCtx: BulkContext = {
  organizationId: 'org1',
  role: 'admin',
  uid: 'admin-uid',
  teamId: null,
};

const categoryBase = {
  id: 'cat-leaf',
  name: '상담 사업',
  isLeaf: true,
  assignedUserIds: [] as string[],
  assignedTeamIds: [] as string[],
  instructorUserIds: [] as string[],
  fiscalYear: 2026,
};

beforeEach(() => {
  vi.mocked(prisma.category.findMany).mockReset();
  vi.mocked(prisma.client.findMany).mockReset();
  vi.mocked(prisma.partnerOrganization.findMany).mockReset();
  vi.mocked(prisma.performanceRecord.createMany).mockReset();
  vi.mocked(prisma.performanceRecord.findMany).mockReset();
  // 중복 판정은 기본적으로 "기존 실적 없음"으로 둔다 — 중복 테스트에서만 갈아끼운다.
  vi.mocked(prisma.performanceRecord.findMany).mockResolvedValue([] as never);
});

describe('performanceBulkService — 강사 권한 격리', () => {
  it('강사 명단이 있으면 명단 외 instructor의 AGGREGATE 일괄 등록을 거부한다', async () => {
    vi.mocked(prisma.category.findMany).mockResolvedValueOnce([
      { ...categoryBase, instructorUserIds: ['other-instructor'] },
    ] as never);
    vi.mocked(prisma.performanceRecord.createMany).mockResolvedValueOnce({ count: 1 } as never);

    const result = await bulkCreateAggregate(instructorCtx, [{
      categoryId: 'cat-leaf',
      date: '2026-01-01',
      session: 1,
      freeMaleCount: 1,
      freeFemaleCount: 0,
      paidMaleCount: 0,
      paidFemaleCount: 0,
    }]);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors[0]?.message).toContain('담당 사업이 아닙니다');
    }
    expect(vi.mocked(prisma.performanceRecord.createMany)).not.toHaveBeenCalled();
  });

  it('강사 명단(instructorUserIds)에 포함된 instructor의 AGGREGATE 일괄 등록은 허용한다', async () => {
    vi.mocked(prisma.category.findMany).mockResolvedValueOnce([
      { ...categoryBase, instructorUserIds: ['inst-uid'] },
    ] as never);
    vi.mocked(prisma.performanceRecord.createMany).mockResolvedValueOnce({ count: 1 } as never);

    const result = await bulkCreateAggregate(instructorCtx, [{
      categoryId: 'cat-leaf',
      date: '2026-01-01',
      session: 1,
      freeMaleCount: 1,
      freeFemaleCount: 0,
      paidMaleCount: 0,
      paidFemaleCount: 0,
    }]);

    expect(result).toEqual({ ok: true, added: 1, requested: 1, skipped: [] });
  });

  it('강사 명단이 있으면 명단 외 instructor의 INDIVIDUAL 일괄 등록을 거부한다', async () => {
    vi.mocked(prisma.category.findMany).mockResolvedValueOnce([
      { ...categoryBase, instructorUserIds: ['other-instructor'] },
    ] as never);
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([
      {
        id: 'client-1',
        clientNumber: 'C001',
        name: '홍길동',
        profile: { birthDate: new Date('1980-01-01') },
      },
    ] as never);
    vi.mocked(prisma.performanceRecord.createMany).mockResolvedValueOnce({ count: 1 } as never);

    const result = await bulkCreateIndividual(instructorCtx, [{
      categoryId: 'cat-leaf',
      date: '2026-01-01',
      session: 1,
      clientNumber: 'C001',
    }]);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors[0]?.message).toContain('담당 사업이 아닙니다');
    }
    expect(vi.mocked(prisma.performanceRecord.createMany)).not.toHaveBeenCalled();
  });

  it('강사 명단이 있으면 명단 외 instructor의 PARTNER 일괄 등록을 거부한다', async () => {
    vi.mocked(prisma.category.findMany).mockResolvedValueOnce([
      { ...categoryBase, instructorUserIds: ['other-instructor'] },
    ] as never);
    vi.mocked(prisma.partnerOrganization.findMany).mockResolvedValueOnce([
      { id: 'partner-1', name: '협력단체' },
    ] as never);
    vi.mocked(prisma.performanceRecord.createMany).mockResolvedValueOnce({ count: 1 } as never);

    const result = await bulkCreatePartner(instructorCtx, [{
      categoryId: 'cat-leaf',
      date: '2026-01-01',
      session: 1,
      partnerName: '협력단체',
      headCount: 3,
    }]);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors[0]?.message).toContain('담당 사업이 아닙니다');
    }
    expect(vi.mocked(prisma.performanceRecord.createMany)).not.toHaveBeenCalled();
  });
});

describe('performanceBulkService — employee 권한 격리', () => {
  const row = {
    categoryId: 'cat-leaf',
    date: '2026-01-01',
    session: 1,
    freeMaleCount: 1,
    freeFemaleCount: 0,
    paidMaleCount: 0,
    paidFemaleCount: 0,
  };

  it('남에게 배정된 사업의 일괄 등록을 거부한다', async () => {
    // 회귀 지점: 일괄 등록도 담당 검사를 instructor·teamLeader에만 걸어 employee는 그냥 통과했다
    vi.mocked(prisma.category.findMany).mockResolvedValueOnce([
      { ...categoryBase, assignedUserIds: ['other-uid'] },
    ] as never);

    const result = await bulkCreateAggregate(employeeCtx, [row]);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors[0]?.message).toContain('담당 사업이 아닙니다');
    }
    expect(vi.mocked(prisma.performanceRecord.createMany)).not.toHaveBeenCalled();
  });

  it('담당 미지정 사업은 그대로 허용한다', async () => {
    vi.mocked(prisma.category.findMany).mockResolvedValueOnce([{ ...categoryBase }] as never);
    vi.mocked(prisma.performanceRecord.createMany).mockResolvedValueOnce({ count: 1 } as never);

    const result = await bulkCreateAggregate(employeeCtx, [row]);

    expect(result.ok).toBe(true);
  });

  it('관리자는 남에게 배정된 사업도 일괄 등록할 수 있다', async () => {
    vi.mocked(prisma.category.findMany).mockResolvedValueOnce([
      { ...categoryBase, assignedUserIds: ['other-uid'] },
    ] as never);
    vi.mocked(prisma.performanceRecord.createMany).mockResolvedValueOnce({ count: 1 } as never);

    const result = await bulkCreateAggregate(adminCtx, [row]);

    expect(result.ok).toBe(true);
  });
});

describe('performanceBulkService — 중복 제외 안내', () => {
  const client = { id: 'cli-1', clientNumber: 'C001', name: '홍길동', profile: { birthDate: null } };

  function mockCategory() {
    vi.mocked(prisma.category.findMany).mockResolvedValueOnce([categoryBase] as never);
  }

  it('이미 등록된 (이용자·사업·날짜·회차)는 빼고, 무엇이 빠졌는지 돌려준다', async () => {
    mockCategory();
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([client] as never);
    // 2026-08-01 1회차는 이미 등록돼 있다
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([
      {
        categoryId: 'cat-leaf',
        date: new Date('2026-08-01'),
        session: 1,
        clientId: 'cli-1',
        partnerId: null,
      },
    ] as never);
    vi.mocked(prisma.performanceRecord.createMany).mockResolvedValueOnce({ count: 1 } as never);

    const result = await bulkCreateIndividual(adminCtx, [
      { categoryId: 'cat-leaf', date: '2026-08-01', session: 1, clientNumber: 'C001' },
      { categoryId: 'cat-leaf', date: '2026-08-02', session: 1, clientNumber: 'C001' },
    ]);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.added).toBe(1);
    expect(result.skipped).toHaveLength(1);
    expect(result.skipped[0]).toMatchObject({
      index: 0,
      rowNo: 1,
      reason: '이미 등록된 실적입니다.',
    });
    // 어떤 실적인지 화면에서 바로 알아볼 수 있어야 한다
    expect(result.skipped[0]!.label).toContain('홍길동');
    expect(result.skipped[0]!.label).toContain('2026-08-01');

    // 빠진 행은 INSERT 대상에서도 제외돼야 한다
    const inserted = vi.mocked(prisma.performanceRecord.createMany).mock.calls[0]![0]!
      .data as Array<{ date: Date }>;
    expect(inserted).toHaveLength(1);
    expect(inserted[0]!.date.toISOString().slice(0, 10)).toBe('2026-08-02');
  });

  it('같은 파일 안에서 겹치는 행도 한 건만 남기고 알려준다', async () => {
    mockCategory();
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([client] as never);
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([] as never);
    vi.mocked(prisma.performanceRecord.createMany).mockResolvedValueOnce({ count: 1 } as never);

    const result = await bulkCreateIndividual(adminCtx, [
      { categoryId: 'cat-leaf', date: '2026-08-01', session: 1, clientNumber: 'C001' },
      { categoryId: 'cat-leaf', date: '2026-08-01', session: 1, clientNumber: 'C001' },
    ]);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.skipped).toHaveLength(1);
    expect(result.skipped[0]).toMatchObject({ rowNo: 2, reason: '같은 파일 안에서 겹치는 행입니다.' });
  });

  it('중복이 없으면 skipped는 비어 있다', async () => {
    mockCategory();
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([client] as never);
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([] as never);
    vi.mocked(prisma.performanceRecord.createMany).mockResolvedValueOnce({ count: 2 } as never);

    const result = await bulkCreateIndividual(adminCtx, [
      { categoryId: 'cat-leaf', date: '2026-08-01', session: 1, clientNumber: 'C001' },
      { categoryId: 'cat-leaf', date: '2026-08-01', session: 2, clientNumber: 'C001' },
    ]);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.added).toBe(2);
    expect(result.skipped).toEqual([]);
  });

  it('단체 실적도 이미 등록된 건을 빼고 알려준다', async () => {
    mockCategory();
    vi.mocked(prisma.partnerOrganization.findMany).mockResolvedValueOnce([
      { id: 'ptn-1', name: '봉사단' },
    ] as never);
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([
      {
        categoryId: 'cat-leaf',
        date: new Date('2026-08-01'),
        session: 1,
        clientId: null,
        partnerId: 'ptn-1',
      },
    ] as never);

    const result = await bulkCreatePartner(adminCtx, [
      { categoryId: 'cat-leaf', date: '2026-08-01', session: 1, partnerName: '봉사단', headCount: 10 },
    ]);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.added).toBe(0);
    expect(result.skipped[0]!.label).toContain('봉사단');
    // 넣을 행이 하나도 없으면 INSERT 자체를 하지 않는다
    expect(vi.mocked(prisma.performanceRecord.createMany)).not.toHaveBeenCalled();
  });

  it('집계형은 유일성 제약이 없으므로 중복으로 걸러내지 않는다', async () => {
    mockCategory();
    vi.mocked(prisma.performanceRecord.createMany).mockResolvedValueOnce({ count: 2 } as never);

    const result = await bulkCreateAggregate(adminCtx, [
      { categoryId: 'cat-leaf', date: '2026-08-01', session: 1, freeMaleCount: 1, freeFemaleCount: 0, paidMaleCount: 0, paidFemaleCount: 0 },
      { categoryId: 'cat-leaf', date: '2026-08-01', session: 1, freeMaleCount: 1, freeFemaleCount: 0, paidMaleCount: 0, paidFemaleCount: 0 },
    ]);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.added).toBe(2);
    expect(result.skipped).toEqual([]);
    expect(vi.mocked(prisma.performanceRecord.findMany)).not.toHaveBeenCalled();
  });
});

// 단체명은 유형별로만 유일하다(상가 "미누플레르"와 후원처 "미누플레르"가 함께 존재할 수 있다).
// 이름만으로 찾는 엑셀 경로는 그럴 때 누구인지 못 가리므로 거절하고, 화면에서 고른
// 경로는 id를 보내 헷갈릴 여지를 없앤다.
describe('bulkCreatePartner — 단체 식별', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.category.findMany).mockResolvedValue([categoryBase] as never);
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.performanceRecord.createMany).mockResolvedValue({ count: 1 } as never);
  });

  const row = { categoryId: 'cat-leaf', date: '2026-01-01', session: 1, headCount: 3 };

  it('partnerId로 보내면 그 단체로 등록한다', async () => {
    vi.mocked(prisma.partnerOrganization.findMany).mockResolvedValueOnce([
      { id: 'p-1', name: '미누플레르', types: [{ partnerType: { name: '상가' } }] },
    ] as never);

    const result = await bulkCreatePartner(adminCtx, [{ ...row, partnerId: 'p-1' }]);

    expect(result.ok).toBe(true);
    const arg = vi.mocked(prisma.performanceRecord.createMany).mock.calls[0]![0] as { data: Array<{ partnerId: string }> };
    expect(arg.data[0]!.partnerId).toBe('p-1');
  });

  it('남의 기관 partnerId는 찾을 수 없다고 돌려준다', async () => {
    vi.mocked(prisma.partnerOrganization.findMany).mockResolvedValueOnce([] as never);

    const result = await bulkCreatePartner(adminCtx, [{ ...row, partnerId: 'p-남의기관' }]);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]?.message).toContain('단체를 찾을 수 없습니다');
    expect(vi.mocked(prisma.performanceRecord.createMany)).not.toHaveBeenCalled();
  });

  it('같은 이름의 단체가 둘이면 유형을 알려주며 거절한다', async () => {
    vi.mocked(prisma.partnerOrganization.findMany).mockResolvedValueOnce([
      { id: 'p-1', name: '미누플레르', types: [{ partnerType: { name: '상가' } }] },
      { id: 'p-2', name: '미누플레르', types: [{ partnerType: { name: '후원처' } }] },
    ] as never);

    const result = await bulkCreatePartner(adminCtx, [{ ...row, partnerName: '미누플레르' }]);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors[0]?.message).toContain('2개입니다');
      expect(result.errors[0]?.message).toContain('상가');
      expect(result.errors[0]?.message).toContain('후원처');
    }
  });

  it('이름이 하나뿐이면 예전처럼 이름으로 찾는다', async () => {
    vi.mocked(prisma.partnerOrganization.findMany).mockResolvedValueOnce([
      { id: 'p-9', name: '방화초등학교', types: [{ partnerType: { name: '상가' } }] },
    ] as never);

    const result = await bulkCreatePartner(adminCtx, [{ ...row, partnerName: '방화초등학교' }]);

    expect(result.ok).toBe(true);
    const arg = vi.mocked(prisma.performanceRecord.createMany).mock.calls[0]![0] as { data: Array<{ partnerId: string }> };
    expect(arg.data[0]!.partnerId).toBe('p-9');
  });
});
