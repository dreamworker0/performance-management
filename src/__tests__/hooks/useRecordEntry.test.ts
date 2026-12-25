import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

// ── Mocks ──
import { currentFiscalYear } from '../../lib/fiscalYear';

vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}));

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
const mockGetPerformanceRecordCounts = vi.fn();
vi.mock('../../lib/api/performance', () => ({
  getPerformanceRecords: (...args: unknown[]) => mockGetPerformanceRecords(...args),
  getPerformanceRecordCounts: (...args: unknown[]) => mockGetPerformanceRecordCounts(...args),
  deletePerformanceRecord: vi.fn(),
}));

const EMPTY_COUNTS = {
  total: 0,
  byType: { INDIVIDUAL: 0, ATTENDANCE: 0, AGGREGATE: 0, PARTNER: 0, STAFF: 0 },
};

import toast from 'react-hot-toast';
import { clearAllLoadNotices } from '../../hooks/useLoadNotice';
import { useRecordEntry } from '../../components/admin/hooks/useRecordEntry';

describe('useRecordEntry — 활성 회계연도', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockYear = CURRENT_YEAR;
    mockGetCategories.mockResolvedValue([]);
    mockGetPerformanceRecords.mockResolvedValue([]);
    mockGetPerformanceRecordCounts.mockResolvedValue(EMPTY_COUNTS);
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

// 못 불러왔을 때만 말하면, 목록이 비어 보일 때 실패인지 자료가 없는 건지 알 수 없다.
// 다만 이 목록은 저장할 때마다·필터를 만질 때마다 다시 불러온다.
describe('useRecordEntry — 불러왔다는 알림', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearAllLoadNotices();
    mockYear = CURRENT_YEAR;
    mockGetCategories.mockResolvedValue([]);
    mockGetPerformanceRecords.mockResolvedValue([]);
    mockGetPerformanceRecordCounts.mockResolvedValue(EMPTY_COUNTS);
  });

  it('처음 들어왔을 때 한 번 알린다', async () => {
    renderHook(() => useRecordEntry());

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('실적 목록을 불러왔습니다.', expect.anything()),
    );
    expect(toast.success).toHaveBeenCalledTimes(1);
  });

  it('저장 뒤 목록을 다시 불러와도 또 알리지 않는다', async () => {
    const { result } = renderHook(() => useRecordEntry());
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));

    // 실적을 저장하면 화면이 이 함수로 목록을 다시 받는다.
    await result.current.fetchRecords();

    expect(mockGetPerformanceRecords).toHaveBeenCalledTimes(2);
    // 저장 성공 알림과 겹쳐 두 개가 연달아 올라오면 둘 다 읽지 않게 된다.
    expect(toast.success).toHaveBeenCalledTimes(1);
  });

  it('못 불러오면 알리지 않는다', async () => {
    mockGetPerformanceRecords.mockRejectedValue(new Error('boom'));
    renderHook(() => useRecordEntry());

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('화면을 떠났다 다시 들어오면 한 번 더 알린다', async () => {
    const first = renderHook(() => useRecordEntry());
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    first.unmount();

    renderHook(() => useRecordEntry());

    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(2));
  });
});

// 목록은 서버에서 1000건에 잘린다. 검색과 건수 세기를 화면이 맡고 있어서,
// 9월 한 달이 1000건을 넘자 "전체 탭에서는 1건, 개별 탭에서는 2건"이 됐다.
describe('useRecordEntry — 검색과 건수', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearAllLoadNotices();
    mockYear = CURRENT_YEAR;
    mockGetCategories.mockResolvedValue([]);
    mockGetPerformanceRecords.mockResolvedValue([]);
    mockGetPerformanceRecordCounts.mockResolvedValue(EMPTY_COUNTS);
  });

  it('검색어를 서버 조회 조건에 실어 보낸다', async () => {
    const { result } = renderHook(() => useRecordEntry());
    await waitFor(() => expect(mockGetPerformanceRecords).toHaveBeenCalled());

    act(() => result.current.setSearch('박보기'));

    await waitFor(() =>
      expect(mockGetPerformanceRecords).toHaveBeenCalledWith(
        expect.objectContaining({ search: '박보기' }),
      ),
    );
  });

  it('건수도 같은 조건으로 서버에 묻는다 — 유형만 빼고', async () => {
    const { result } = renderHook(() => useRecordEntry());
    await waitFor(() => expect(mockGetPerformanceRecordCounts).toHaveBeenCalled());

    act(() => result.current.setSearch('박보기'));

    await waitFor(() =>
      expect(mockGetPerformanceRecordCounts).toHaveBeenCalledWith(
        expect.objectContaining({ search: '박보기' }),
      ),
    );
    const last = mockGetPerformanceRecordCounts.mock.calls.at(-1)![0];
    expect(last).not.toHaveProperty('recordType');
  });

  it('서버가 센 유형별 건수를 그대로 내보낸다', async () => {
    mockGetPerformanceRecordCounts.mockResolvedValue({
      total: 1215,
      byType: { INDIVIDUAL: 250, ATTENDANCE: 965, AGGREGATE: 0, PARTNER: 0, STAFF: 0 },
    });
    const { result } = renderHook(() => useRecordEntry());

    await waitFor(() => expect(result.current.counts?.total).toBe(1215));
    expect(result.current.counts?.byType.INDIVIDUAL).toBe(250);
  });

  it('상한만큼 받아 오면 잘린 것으로 본다', async () => {
    mockGetPerformanceRecords.mockResolvedValue(
      Array.from({ length: 1000 }, (_, i) => ({ id: `r${i}`, recordType: 'ATTENDANCE' })),
    );
    const { result } = renderHook(() => useRecordEntry());

    await waitFor(() => expect(result.current.truncated).toBe(true));
    expect(result.current.listLimit).toBe(1000);
  });

  it('상한에 못 미치면 잘리지 않은 것으로 본다', async () => {
    mockGetPerformanceRecords.mockResolvedValue([{ id: 'r1', recordType: 'INDIVIDUAL' }]);
    const { result } = renderHook(() => useRecordEntry());

    await waitFor(() => expect(result.current.filtered).toHaveLength(1));
    expect(result.current.truncated).toBe(false);
  });

  it('건수 조회가 실패해도 목록은 보여준다', async () => {
    mockGetPerformanceRecords.mockResolvedValue([{ id: 'r1', recordType: 'INDIVIDUAL' }]);
    mockGetPerformanceRecordCounts.mockRejectedValue(new Error('boom'));
    const { result } = renderHook(() => useRecordEntry());

    await waitFor(() => expect(result.current.filtered).toHaveLength(1));
    expect(result.current.counts).toBeNull();
  });
});

describe('useRecordEntry — 머리글 정렬', () => {
  const rows = [
    { id: 'hyun', recordType: 'INDIVIDUAL', date: '2026-10-13', session: 1, client: { id: 'c1', clientNumber: 'A', name: '현보기' } },
    { id: 'kim', recordType: 'INDIVIDUAL', date: '2026-10-08', session: 1, client: { id: 'c2', clientNumber: 'B', name: '김예시' } },
    { id: 'lee', recordType: 'INDIVIDUAL', date: '2026-10-07', session: 1, client: { id: 'c3', clientNumber: 'C', name: '이예시' } },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    clearAllLoadNotices();
    mockYear = CURRENT_YEAR;
    mockGetCategories.mockResolvedValue([]);
    mockGetPerformanceRecords.mockResolvedValue(rows);
    mockGetPerformanceRecordCounts.mockResolvedValue(EMPTY_COUNTS);
  });

  it('처음에는 날짜 내림차순 — 서버가 준 순서 그대로', async () => {
    const { result } = renderHook(() => useRecordEntry());
    await waitFor(() => expect(result.current.filtered).toHaveLength(3));

    expect(result.current.sort).toEqual({ key: 'date', dir: 'desc' });
    expect(result.current.filtered.map((r) => r.id)).toEqual(['hyun', 'kim', 'lee']);
  });

  it('이름 머리글을 누르면 가나다순, 한 번 더 누르면 거꾸로', async () => {
    const { result } = renderHook(() => useRecordEntry());
    await waitFor(() => expect(result.current.filtered).toHaveLength(3));

    act(() => result.current.toggleSort('name'));
    expect(result.current.sort).toEqual({ key: 'name', dir: 'asc' });
    expect(result.current.filtered.map((r) => r.id)).toEqual(['kim', 'lee', 'hyun']);

    act(() => result.current.toggleSort('name'));
    expect(result.current.filtered.map((r) => r.id)).toEqual(['hyun', 'lee', 'kim']);
  });

  it('정렬만 바꿀 때는 서버에 다시 묻지 않는다', async () => {
    // 목록은 페이지 없이 한 번에 온다 — 받은 것 안에서 순서만 바꾸면 된다.
    const { result } = renderHook(() => useRecordEntry());
    await waitFor(() => expect(result.current.filtered).toHaveLength(3));
    const calls = mockGetPerformanceRecords.mock.calls.length;

    act(() => result.current.toggleSort('name'));
    act(() => result.current.toggleSort('session'));

    expect(mockGetPerformanceRecords).toHaveBeenCalledTimes(calls);
  });

  it('정렬한 뒤 목록을 다시 받아도 정렬은 유지된다', async () => {
    const { result } = renderHook(() => useRecordEntry());
    await waitFor(() => expect(result.current.filtered).toHaveLength(3));

    act(() => result.current.toggleSort('name'));
    await act(async () => { await result.current.fetchRecords(); });

    expect(result.current.filtered.map((r) => r.id)).toEqual(['kim', 'lee', 'hyun']);
  });

  it('옮겨 간 탭에 그 열이 없으면 기본 정렬로 돌아간다', async () => {
    // 인원·건수 탭에는 이름 열이 없다. 보이지 않는 열로 정렬된 채 남으면 순서를 설명할 길이 없다.
    const { result } = renderHook(() => useRecordEntry());
    await waitFor(() => expect(result.current.filtered).toHaveLength(3));

    act(() => result.current.toggleSort('name'));
    act(() => result.current.setTypeFilter('AGGREGATE'));

    expect(result.current.sort).toEqual({ key: 'date', dir: 'desc' });
  });

  it('옮겨 간 탭에도 그 열이 있으면 정렬을 그대로 둔다', async () => {
    const { result } = renderHook(() => useRecordEntry());
    await waitFor(() => expect(result.current.filtered).toHaveLength(3));

    act(() => result.current.toggleSort('session'));
    act(() => result.current.setTypeFilter('STAFF'));

    expect(result.current.sort).toEqual({ key: 'session', dir: 'asc' });
  });
});

describe('useRecordEntry — 유료/무료 미지정만 보기', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockYear = CURRENT_YEAR;
    mockGetCategories.mockResolvedValue([]);
    mockGetPerformanceRecords.mockResolvedValue([]);
    mockGetPerformanceRecordCounts.mockResolvedValue(EMPTY_COUNTS);
  });

  it('켜면 목록과 건수를 모두 서버에서 거르고, 처음에는 거르지 않는다', async () => {
    const { result } = renderHook(() => useRecordEntry());
    await waitFor(() => expect(mockGetPerformanceRecords).toHaveBeenCalled());
    expect(mockGetPerformanceRecords.mock.calls[0]![0]).not.toHaveProperty('paid');

    act(() => result.current.setUnsetPaidOnly(true));
    await waitFor(() =>
      expect(mockGetPerformanceRecords).toHaveBeenLastCalledWith(expect.objectContaining({ paid: 'unset' })),
    );
    expect(mockGetPerformanceRecordCounts).toHaveBeenLastCalledWith(expect.objectContaining({ paid: 'unset' }));
  });
});

describe('useRecordEntry — 링크로 정해 준 기간', () => {
  it('회계연도 구간으로 덮어쓰지 않고 미지정만 조회한다', async () => {
    vi.clearAllMocks();
    mockYear = PAST_YEAR;
    mockGetCategories.mockResolvedValue([]);
    mockGetPerformanceRecords.mockResolvedValue([]);
    mockGetPerformanceRecordCounts.mockResolvedValue(EMPTY_COUNTS);
    const initial = { from: '2026-03-01', to: '2026-03-31', unsetPaidOnly: true };
    const { result } = renderHook(() => useRecordEntry(initial));

    await waitFor(() => expect(result.current.loadingRecs).toBe(false));
    expect(result.current.from).toBe('2026-03-01');
    expect(result.current.unsetPaidOnly).toBe(true);
    for (const [q] of mockGetPerformanceRecords.mock.calls) {
      expect(q).toMatchObject({ from: '2026-03-01', to: '2026-03-31', paid: 'unset' });
    }
  });
});
