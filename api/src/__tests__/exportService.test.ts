/**
 * 실적 CSV 내보내기 조회 범위(findPerformanceRecordsForExport).
 *
 * 사업 경로는 이름으로 만든다(`/가족지원`, `/가족지원/상담`). 하위 사업을 `startsWith: path`로만
 * 고르면 이름 앞부분이 같은 형제 사업(`/가족지원센터`)까지 딸려 나온다. 또 경로는 회계연도마다
 * 따로 있어서(@@unique([organizationId, fiscalYear, path])) 연도를 묶지 않으면 다른 해의 같은
 * 이름 사업도 섞인다. 통계(statisticsPerformanceService)는 이미 `path + '/'`와 fiscalYear로 고른다.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    category: { findFirst: vi.fn() },
    performanceRecord: { findMany: vi.fn() },
  },
}));
vi.mock('../lib/statsGuard.js', () => ({
  assertStatsScope: vi.fn().mockResolvedValue(undefined),
  MAX_EXPORT_RECORDS: 50000,
}));

import { prisma } from '../lib/prisma.js';
import { findPerformanceRecordsForExport } from '../services/exportService.js';

const findFirst = prisma.category.findFirst as unknown as ReturnType<typeof vi.fn>;
const findMany = prisma.performanceRecord.findMany as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => {
  findFirst.mockReset();
  findMany.mockReset().mockResolvedValue([]);
});

function whereOfLastCall() {
  return findMany.mock.calls[findMany.mock.calls.length - 1]![0].where;
}

describe('findPerformanceRecordsForExport — 사업 범위', () => {
  it('선택한 사업 자신과 "경로/"로 시작하는 하위 사업만 고른다 — 이름 앞부분이 같은 형제 사업은 빠진다', async () => {
    findFirst.mockResolvedValue({ id: 'cat-1', path: '/가족지원', fiscalYear: 2026 });

    await findPerformanceRecordsForExport('org1', { from: '2026-01-01', to: '2026-12-31', categoryId: 'cat-1' });

    const category = whereOfLastCall().category;
    expect(category.OR).toEqual([
      { id: 'cat-1' },
      { path: { startsWith: '/가족지원/' } },
    ]);
    // `/가족지원센터`를 끌어들이던 접두사 조건이 남아 있으면 안 된다.
    expect(JSON.stringify(category)).not.toContain('"startsWith":"/가족지원"');
  });

  it('선택한 사업의 회계연도로 묶는다 — 다른 해의 같은 이름 사업은 빠진다', async () => {
    findFirst.mockResolvedValue({ id: 'cat-1', path: '/가족지원', fiscalYear: 2026 });

    await findPerformanceRecordsForExport('org1', { from: '2025-12-01', to: '2026-01-31', categoryId: 'cat-1' });

    expect(whereOfLastCall().category.fiscalYear).toBe(2026);
  });

  it('사업 조회는 기관으로 격리된다', async () => {
    findFirst.mockResolvedValue({ id: 'cat-1', path: '/가족지원', fiscalYear: 2026 });

    await findPerformanceRecordsForExport('org1', { from: '2026-01-01', to: '2026-12-31', categoryId: 'cat-1' });

    expect(findFirst).toHaveBeenCalledWith({ where: { id: 'cat-1', organizationId: 'org1' } });
    expect(whereOfLastCall().organizationId).toBe('org1');
  });

  // 예전에는 사업을 못 찾으면 사업 조건을 빼고 진행해서, 한 사업만 내려받으려던 요청이
  // 기관 전체(역할 스코프 안) 실적을 내보냈다. 지워진 사업·다른 기관 id·오타 모두 해당한다.
  it('없는(또는 다른 기관의) 사업 id면 404로 막고 실적을 조회하지 않는다', async () => {
    findFirst.mockResolvedValue(null);

    await expect(
      findPerformanceRecordsForExport('org1', { from: '2026-01-01', to: '2026-12-31', categoryId: 'other-org-cat' }),
    ).rejects.toMatchObject({ status: 404 });
    expect(findMany).not.toHaveBeenCalled();
  });
});
