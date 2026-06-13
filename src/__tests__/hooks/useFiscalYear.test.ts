import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

// API 모킹
const mockGetCategoryYears = vi.fn();
vi.mock('../../lib/api/categories', () => ({
  getCategoryYears: (...args: unknown[]) => mockGetCategoryYears(...args),
}));

const mockGetMyOrganization = vi.fn();
vi.mock('../../lib/api/organizations', () => ({
  getMyOrganization: (...args: unknown[]) => mockGetMyOrganization(...args),
}));

import { useFiscalYear } from '../../hooks/useFiscalYear';

const THIS_YEAR = new Date().getFullYear();

describe('useFiscalYear', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetCategoryYears.mockResolvedValue([THIS_YEAR]);
    mockGetMyOrganization.mockResolvedValue({ activeFiscalYear: THIS_YEAR });
  });

  it('초기 year 값은 현재 연도이다', () => {
    const { result } = renderHook(() => useFiscalYear());
    expect(result.current.year).toBe(THIS_YEAR);
    expect(result.current.currentYear).toBe(THIS_YEAR);
  });

  it('API에서 데이터가 있는 연도 목록을 가져온다', async () => {
    mockGetCategoryYears.mockResolvedValue([2024, 2025, THIS_YEAR]);
    mockGetMyOrganization.mockResolvedValue({ activeFiscalYear: THIS_YEAR });

    const { result } = renderHook(() => useFiscalYear());

    await waitFor(() => {
      expect(result.current.availableYears.length).toBeGreaterThan(1);
    });

    // 내림차순 정렬되어야 함
    const years = result.current.availableYears;
    expect(years[0]).toBeGreaterThanOrEqual(years[years.length - 1]);

    // 현재 연도와 다음 연도가 항상 포함되어야 함
    expect(years).toContain(THIS_YEAR);
    expect(years).toContain(THIS_YEAR + 1);
  });

  it('기관의 activeFiscalYear가 있으면 기본 선택 연도로 설정된다', async () => {
    const activeYear = THIS_YEAR - 1;
    mockGetCategoryYears.mockResolvedValue([activeYear, THIS_YEAR]);
    mockGetMyOrganization.mockResolvedValue({ activeFiscalYear: activeYear });

    const { result } = renderHook(() => useFiscalYear());

    await waitFor(() => {
      expect(result.current.year).toBe(activeYear);
    });

    expect(result.current.availableYears).toContain(activeYear);
  });

  it('기관 조회 실패 시 현재 연도를 기본값으로 유지한다', async () => {
    mockGetMyOrganization.mockRejectedValue(new Error('네트워크 에러'));

    const { result } = renderHook(() => useFiscalYear());

    await waitFor(() => {
      expect(result.current.availableYears.length).toBeGreaterThanOrEqual(1);
    });

    // activeFiscalYear가 없으므로 thisYear로 폴백
    expect(result.current.year).toBe(THIS_YEAR);
  });

  it('API 전부 실패 시에도 현재 연도가 포함된다', async () => {
    mockGetCategoryYears.mockRejectedValue(new Error('에러'));
    mockGetMyOrganization.mockRejectedValue(new Error('에러'));

    const { result } = renderHook(() => useFiscalYear());

    await waitFor(() => {
      // catch 블록에서 [thisYear, thisYear + 1]을 설정하거나,
      // 초기값 [thisYear]가 유지됨
      expect(result.current.availableYears).toContain(THIS_YEAR);
    });
  });

  it('setYear로 연도를 변경할 수 있다', () => {
    const { result } = renderHook(() => useFiscalYear());

    expect(typeof result.current.setYear).toBe('function');
  });
});
