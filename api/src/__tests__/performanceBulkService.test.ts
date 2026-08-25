import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    category: { findMany: vi.fn() },
    client: { findMany: vi.fn() },
    partnerOrganization: { findMany: vi.fn() },
    performanceRecord: { createMany: vi.fn() },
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

    expect(result).toEqual({ ok: true, added: 1, requested: 1 });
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
