import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

// ── Mocks ──
const CURRENT_YEAR = new Date().getFullYear();
let mockActiveYear = CURRENT_YEAR;
vi.mock('../../hooks/useFiscalYear', () => ({
  useFiscalYear: () => ({
    year: mockActiveYear,
    setYear: vi.fn(),
    currentYear: CURRENT_YEAR,
    availableYears: [CURRENT_YEAR + 1, CURRENT_YEAR, CURRENT_YEAR - 1],
  }),
}));

const mockGetCategories = vi.fn();
vi.mock('../../lib/api/categories', () => ({
  getCategories: (...args: unknown[]) => mockGetCategories(...args),
}));

const mockGetAttendanceMatrix = vi.fn();
vi.mock('../../lib/api/performance', () => ({
  getAttendanceMatrix: (...args: unknown[]) => mockGetAttendanceMatrix(...args),
}));

vi.mock('../../lib/holidayApi', () => ({
  fetchPublicHolidays: () => Promise.resolve({}),
}));

vi.mock('react-hot-toast', () => ({
  default: { success: vi.fn(), error: vi.fn(), promise: vi.fn() },
}));

import { useInstructorMonthlyAttendance } from '../../components/employee/hooks/useInstructorMonthlyAttendance';

describe('useInstructorMonthlyAttendance — 활성 회계연도', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockActiveYear = CURRENT_YEAR;
    mockGetCategories.mockResolvedValue([]);
    mockGetAttendanceMatrix.mockResolvedValue(null);
  });

  it('담당 수업을 활성 회계연도로 조회한다', async () => {
    mockActiveYear = CURRENT_YEAR - 1;
    renderHook(() => useInstructorMonthlyAttendance());

    // 회귀 지점: 예전에는 year를 안 넘겨(undefined) 서버가 항상 올해로 채웠다
    await waitFor(() =>
      expect(mockGetCategories).toHaveBeenCalledWith(CURRENT_YEAR - 1, true),
    );
  });

  it('조회 연도도 활성 회계연도로 맞춘다', async () => {
    // 다른 연도 사업에 올해 매트릭스를 붙이면 늘 빈 표가 나온다
    mockActiveYear = CURRENT_YEAR - 1;
    const { result } = renderHook(() => useInstructorMonthlyAttendance());

    await waitFor(() => expect(result.current.year).toBe(CURRENT_YEAR - 1));
  });

  it('활성 회계연도가 올해면 올해로 조회한다', async () => {
    const { result } = renderHook(() => useInstructorMonthlyAttendance());

    await waitFor(() => expect(mockGetCategories).toHaveBeenCalledWith(CURRENT_YEAR, true));
    expect(result.current.year).toBe(CURRENT_YEAR);
  });
});
