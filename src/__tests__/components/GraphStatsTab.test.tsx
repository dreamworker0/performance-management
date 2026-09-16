import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import toast from 'react-hot-toast';
import GraphStatsTab from '../../components/admin/statistics/GraphStatsTab';
import { clearAllLoadNotices } from '../../hooks/useLoadNotice';
import type { CategoryTreeItem } from '../../types/category';
import type { PerformanceOverview } from '../../lib/api/statistics';

vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}));

vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ user: { uid: 'u-1' } }),
}));

const mockGetPerformanceOverview = vi.fn();
vi.mock('../../lib/api/statistics', () => ({
  getPerformanceOverview: (...a: unknown[]) => mockGetPerformanceOverview(...a),
  getMemberStats: vi.fn().mockResolvedValue({
    total: 0, gender: { male: 0, female: 0, unknown: 0 }, age: [], income: [], district: [], extra: [],
  }),
}));

const OVERVIEW: PerformanceOverview = {
  uniqueClients: 3,
  individualTotal: 5,
  aggregateTotal: 2,
  breakdown: { paidMale: 0, paidFemale: 0, paidUnknown: 0, freeMale: 0, freeFemale: 0, freeUnknown: 0 },
  age: [],
  income: [],
  byCategory: [{ name: '한글교실', path: '/A/한글교실', total: 5, unique: 3 }],
  extra: [],
};

const TREE: CategoryTreeItem[] = [];

function renderTab(props: { startDate?: string; endDate?: string } = {}) {
  return render(
    <GraphStatsTab
      tree={TREE}
      startDate={props.startDate ?? '2026-01-01'}
      endDate={props.endDate ?? '2026-12-31'}
      expanded={new Set()}
      onToggle={vi.fn()}
      levelLabels={['대분류', '중분류', '소분류']}
    />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  clearAllLoadNotices();
  mockGetPerformanceOverview.mockResolvedValue(OVERVIEW);
});

// 그래프는 recharts를 내려받은 뒤에 그려지기 시작해 다른 탭보다 눈에 띄게 기다린다.
// 기다린 끝이 빈 화면일 때 실패인지 자료가 없는 건지 알 수 있어야 한다.
describe('GraphStatsTab — 불러왔다는 알림', () => {
  it('첫 조회가 성공하면 한 번 알린다', async () => {
    renderTab();

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('그래프 통계를 불러왔습니다.', expect.anything()),
    );
    expect(toast.success).toHaveBeenCalledTimes(1);
  });

  it('분류별·나이대별과 따로 센다 — 그쪽에서 이미 알렸어도 이 탭에서 알린다', async () => {
    // 통계 화면에 들어오며 분류별이 먼저 알린 상태를 만든다.
    const { useLoadNotice } = await import('../../hooks/useLoadNotice');
    function Landed() {
      useLoadNotice('statistics', true, '실적 통계를 불러왔습니다.');
      return null;
    }
    render(<Landed />);
    expect(toast.success).toHaveBeenCalledTimes(1);

    renderTab();

    // 같은 키로 묶으면 정작 기다리는 이 탭에서 아무 말도 안 나온다.
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(2));
    expect(toast.success).toHaveBeenLastCalledWith('그래프 통계를 불러왔습니다.', expect.anything());
  });

  it('기간이 바뀌어 다시 불러와도 또 알리지 않는다', async () => {
    const { rerender } = renderTab();
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));

    rerender(
      <GraphStatsTab
        tree={TREE}
        startDate="2026-02-01"
        endDate="2026-02-28"
        expanded={new Set()}
        onToggle={vi.fn()}
        levelLabels={['대분류', '중분류', '소분류']}
      />,
    );

    await waitFor(() => expect(mockGetPerformanceOverview).toHaveBeenCalledTimes(2));
    expect(toast.success).toHaveBeenCalledTimes(1);
  });

  it('못 불러오면 알리지 않고 사유를 띄운다', async () => {
    mockGetPerformanceOverview.mockRejectedValue(new Error('통계 서버가 응답하지 않습니다.'));
    renderTab();

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.success).not.toHaveBeenCalled();
  });
});
