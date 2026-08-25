import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

// ── Mocks ──
import { currentFiscalYear } from '../../lib/fiscalYear';

vi.mock('../../hooks/useConfirm', () => ({
  useConfirm: () => ({ confirm: vi.fn() }),
}));

vi.mock('../../hooks/useOfflineQueue', () => ({
  useOfflineQueue: () => ({ isOnline: true, queue: [], syncing: false, syncAll: vi.fn() }),
}));

// 활성 회계연도 — 테스트마다 갈아끼운다.
// 연도를 상수로 박으면 해가 바뀔 때 테스트가 깨지므로 실제 회계연도에서 상대값으로 잡는다.
const CURRENT_YEAR = currentFiscalYear();
const PAST_YEAR = CURRENT_YEAR - 1;
const FUTURE_YEAR = CURRENT_YEAR + 1;
let mockYear = CURRENT_YEAR;
vi.mock('../../hooks/useFiscalYear', () => ({
  useFiscalYear: () => ({
    year: mockYear,
    setYear: vi.fn(),
    currentYear: CURRENT_YEAR,
    availableYears: [FUTURE_YEAR, CURRENT_YEAR, PAST_YEAR],
  }),
}));

const mockGetCategories = vi.fn();
vi.mock('../../lib/api/categories', () => ({
  getCategories: (...args: unknown[]) => mockGetCategories(...args),
}));

const mockGetPerformanceRecords = vi.fn();
vi.mock('../../lib/api/performance', () => ({
  getPerformanceRecords: (...args: unknown[]) => mockGetPerformanceRecords(...args),
  deletePerformanceRecord: vi.fn(),
}));

import { useRecordEntry } from '../../components/admin/hooks/useRecordEntry';

describe('useRecordEntry — 활성 회계연도', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockYear = CURRENT_YEAR;
    mockGetCategories.mockResolvedValue([]);
    mockGetPerformanceRecords.mockResolvedValue([]);
  });

  it('사업 목록을 활성 회계연도로 조회한다', async () => {
    mockYear = PAST_YEAR; // 기관이 지난 연도를 활성으로 선언한 상태
    renderHook(() => useRecordEntry());

    await waitFor(() => expect(mockGetCategories).toHaveBeenCalled());
    // 회귀 지점: 예전에는 year를 안 넘겨(undefined) 서버가 항상 올해로 채웠다 →
    // 다른 연도에 등록한 사업이 실적 입력에서 0개로 보였다.
    expect(mockGetCategories).toHaveBeenCalledWith(PAST_YEAR, true);
  });

  it('활성 회계연도가 올해면 조회 구간은 이번 달이다', async () => {
    const { result } = renderHook(() => useRecordEntry());

    await waitFor(() => expect(mockGetCategories).toHaveBeenCalled());
    const now = new Date();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    expect(result.current.from).toBe(`${now.getFullYear()}-${mm}-01`);
    expect(result.current.to.startsWith(`${now.getFullYear()}-${mm}-`)).toBe(true);
  });

  it('활성 회계연도가 올해가 아니면 조회 구간이 그 연도 전체로 옮겨진다', async () => {
    mockYear = FUTURE_YEAR;
    const { result } = renderHook(() => useRecordEntry());

    await waitFor(() => expect(result.current.from).toBe(`${FUTURE_YEAR}-01-01`));
    expect(result.current.to).toBe(`${FUTURE_YEAR}-12-31`);
  });

  it('실적도 그 구간으로 조회한다', async () => {
    mockYear = PAST_YEAR;
    renderHook(() => useRecordEntry());

    await waitFor(() =>
      expect(mockGetPerformanceRecords).toHaveBeenCalledWith(
        expect.objectContaining({ from: `${PAST_YEAR}-01-01`, to: `${PAST_YEAR}-12-31` }),
      ),
    );
  });

  it('활성 회계연도와 올해를 화면에 쓸 수 있게 내보낸다', async () => {
    mockYear = PAST_YEAR;
    const { result } = renderHook(() => useRecordEntry());

    await waitFor(() => expect(mockGetCategories).toHaveBeenCalled());
    expect(result.current.year).toBe(PAST_YEAR);
    expect(result.current.currentYear).toBe(CURRENT_YEAR);
  });
});
