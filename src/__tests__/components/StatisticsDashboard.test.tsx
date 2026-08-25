import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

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
  getCategoryYearPolicy: () => Promise.resolve(null),
}));

vi.mock('../../lib/api/performance', () => ({
  getPerformanceRecords: () => Promise.resolve([]),
}));

// 탭 본문은 이 테스트의 관심사가 아니다 — 연도 배선만 본다
vi.mock('../../components/admin/statistics/CategoryStatsTab', () => ({
  default: () => <div>사업 분류별 실적 본문</div>,
}));
vi.mock('../../components/admin/statistics/ClientStatsTab', () => ({
  default: () => <div>이용자 본문</div>,
}));
vi.mock('../../components/admin/statistics/AgeStatsTab', () => ({
  default: () => <div>나이대 본문</div>,
}));

vi.mock('react-hot-toast', () => ({
  default: { success: vi.fn(), error: vi.fn(), promise: vi.fn() },
}));

import StatisticsDashboard from '../../components/admin/StatisticsDashboard';

describe('StatisticsDashboard — 활성 회계연도', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockActiveYear = CURRENT_YEAR;
    mockGetCategories.mockResolvedValue([]);
  });

  it('조회 구간 기본값이 활성 회계연도 한 해다', async () => {
    mockActiveYear = CURRENT_YEAR - 1;
    render(<StatisticsDashboard />);

    expect(await screen.findByDisplayValue(`${CURRENT_YEAR - 1}-01-01`)).toBeInTheDocument();
    expect(screen.getByDisplayValue(`${CURRENT_YEAR - 1}-12-31`)).toBeInTheDocument();
  });

  it('사업 트리를 조회 구간의 회계연도로 불러온다', async () => {
    mockActiveYear = CURRENT_YEAR - 1;
    render(<StatisticsDashboard />);

    // 회귀 지점: 예전에는 year를 안 넘겨(undefined) 늘 올해 트리를 받았다 →
    // 다른 연도를 조회하면 실적은 나오는데 트리가 어긋나 집계 행이 사라졌다.
    await waitFor(() => expect(mockGetCategories).toHaveBeenCalledWith(CURRENT_YEAR - 1));
  });

  it('시작일 연도를 바꾸면 그 연도 트리를 다시 불러온다', async () => {
    render(<StatisticsDashboard />);
    await waitFor(() => expect(mockGetCategories).toHaveBeenCalledWith(CURRENT_YEAR));

    fireEvent.change(await screen.findByDisplayValue(`${CURRENT_YEAR}-01-01`), {
      target: { value: `${CURRENT_YEAR - 2}-03-01` },
    });

    await waitFor(() => expect(mockGetCategories).toHaveBeenCalledWith(CURRENT_YEAR - 2));
    // 트리를 다시 받는 동안 화면 전체가 "불러오는 중"으로 갈아치워지면 안 된다
    // (날짜 입력이 사라져 연도를 이어서 고칠 수 없다)
    expect(screen.getByDisplayValue(`${CURRENT_YEAR - 2}-03-01`)).toBeInTheDocument();
  });
});
