// 달성률 연인원에 집계의 성별 미상 인원이 빠지지 않는지 — 빠지면 목표 대비 실적이 적게 나온다.
import { describe, it, expect, vi } from 'vitest';

vi.mock('../lib/prisma.js', () => ({
  prisma: { category: { findFirst: vi.fn() }, performanceRecord: { findMany: vi.fn() } },
}));

import { computeProgress } from '../lib/computeProgress.js';
import { prisma } from '../lib/prisma.js';

describe('computeProgress — 집계 성별 미상', () => {
  it('무료·유료 미상 인원을 연인원에 더하고, 옛 실적의 빈 칸은 0으로 본다', async () => {
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({
      id: 'leaf1', isLeaf: true, targetCount: null, targetUniquePeople: null, targetTotalPeople: null,
    } as never);
    const base = {
      recordType: 'AGGREGATE', date: new Date('2026-04-01'), session: 1,
      freeMaleCount: 1, freeFemaleCount: 2, paidMaleCount: 3, paidFemaleCount: 4,
    };
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([
      { ...base, freeUnknownCount: 30, paidUnknownCount: 5 },
      { ...base, freeUnknownCount: null, paidUnknownCount: null },
    ] as never);

    const res = await computeProgress('org1', 'leaf1', 2026);

    expect(res.byType.AGGREGATE.totalPeople).toBe(45 + 10);
    const select = vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]![0]!.select;
    expect(select).toMatchObject({ freeUnknownCount: true, paidUnknownCount: true });
  });
});
