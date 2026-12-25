import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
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
const mockGetMemberStats = vi.fn();
vi.mock('../../lib/api/statistics', () => ({
  getPerformanceOverview: (...a: unknown[]) => mockGetPerformanceOverview(...a),
  getMemberStats: (...a: unknown[]) => mockGetMemberStats(...a),
}));

const MEMBERS = {
  total: 3,
  gender: { male: 1, female: 2, unknown: 0 },
  age: [], income: [], district: [], extra: [],
};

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
  mockGetMemberStats.mockResolvedValue(MEMBERS);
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

// 회원 통계는 실적이 아니라 등록 이용자 분포이고, 기관 전체를 훑는 별도의 조회다.
describe('GraphStatsTab — 회원 통계 서브탭', () => {
  async function openMemberTab() {
    renderTab();
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1)); // 실적 쪽 알림
    fireEvent.click(screen.getByRole('button', { name: /회원 통계/ }));
  }

  it('서브탭을 열면 회원 통계를 불러오고 한 번 알린다', async () => {
    await openMemberTab();

    await waitFor(() => expect(mockGetMemberStats).toHaveBeenCalled());
    await waitFor(() =>
      expect(toast.success).toHaveBeenLastCalledWith('회원 통계를 불러왔습니다.', expect.anything()),
    );
  });

  it('실적 쪽 알림과 따로 센다 — 실적에서 이미 알렸어도 이 탭은 알린다', async () => {
    await openMemberTab();

    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(2));
  });

  it('두 서브탭을 오가도 다시 알리지 않는다', async () => {
    await openMemberTab();
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(2));

    fireEvent.click(screen.getByRole('button', { name: /실적 통계/ }));
    fireEvent.click(screen.getByRole('button', { name: /회원 통계/ }));

    await waitFor(() => expect(mockGetMemberStats).toHaveBeenCalledTimes(2));
    expect(toast.success).toHaveBeenCalledTimes(2);
  });

  // 화면 위 기간 칸이 그대로 보여서, 전체 회원수(등록 이용자 전부)를 그 기간의 실인원과
  // 비교하고 "숫자가 안 맞는다"는 문의가 왔다(2026-12). 기간과 무관하다는 것을 화면에 밝힌다.
  it('기간과 관계없는 전체 등록 기준이라고 안내한다', async () => {
    await openMemberTab();

    const notice = await screen.findByRole('note');
    expect(notice).toHaveTextContent('위의 기간과 관계없이');
    expect(notice).toHaveTextContent('실인원');
    expect(screen.getByText('기간 무관 · 등록된 전체 이용자')).toBeInTheDocument();
  });

  it('못 불러오면 알리지 않고, 서버가 준 사유를 그대로 띄운다', async () => {
    mockGetMemberStats.mockRejectedValue(new Error('통계 범위가 너무 넓습니다.'));
    await openMemberTab();

    // 한 문장으로 뭉개면 "가끔 못 불러온다"는 제보를 좁힐 단서가 사라진다.
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('통계 범위가 너무 넓습니다.'));
    expect(toast.success).toHaveBeenCalledTimes(1); // 실적 쪽 알림만
  });
});

// 집계 기준을 바꿔도 위쪽 그래프는 그대로라 바뀐 줄 몰랐고, "기능별"로 보면 부서마다
// 같은 이름의 기능이 따로 나왔다.
describe('GraphStatsTab — 집계 기준별 표', () => {
  const WITH_DEPTH: PerformanceOverview = {
    ...OVERVIEW,
    uniqueClients: 4,
    byCategory: [
      { name: '주민모임', path: '/곁에있기과/지역조직/주민모임', total: 3, unique: 2 },
      { name: '마을곳곳', path: '/이어주기과/지역조직/마을곳곳', total: 1, unique: 1 },
    ],
    byDepth: {
      1: [{ name: '곁에있기과', total: 3, unique: 2 }, { name: '이어주기과', total: 1, unique: 1 }],
      2: [{ name: '지역조직', total: 4, unique: 2 }], // 서버가 이름으로 합치고 실인원은 합집합
      3: [{ name: '주민모임', total: 3, unique: 2 }, { name: '마을곳곳', total: 1, unique: 1 }],
    },
  };

  beforeEach(() => mockGetPerformanceOverview.mockResolvedValue(WITH_DEPTH));

  function tableRows() {
    const table = screen.getByRole('columnheader', { name: /^(대분류|중분류|소분류)$/ }).closest('table')!;
    return Array.from(table.querySelectorAll('tbody tr')).map((tr) => tr.querySelector('td')!.textContent);
  }

  it('표 제목과 첫 칸 이름이 고른 집계 기준을 따른다', async () => {
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: '중분류별' }));

    expect(await screen.findByText('중분류별 연인원 · 실인원')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: '중분류' })).toBeInTheDocument();
  });

  it('서버가 이름으로 합친 행을 그대로 쓴다 — 같은 이름 기능은 한 줄', async () => {
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: '중분류별' }));
    await screen.findByText('중분류별 연인원 · 실인원');

    expect(tableRows()).toEqual(['지역조직']);
  });

  it('합계 실인원은 행을 더하지 않고 전체 실인원을 쓴다', async () => {
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: '대분류별' }));
    await screen.findByText('대분류별 연인원 · 실인원');

    const foot = screen.getByText('합계').closest('tr')!;
    // 행 실인원 2 + 1 = 3이 아니라 전체 실인원 4
    expect(foot.textContent).toContain('4');
    expect(foot.textContent).not.toMatch(/(^|\D)3(\D|$)/);
  });

  it('집계 기준을 바꾸면 보이도록 표가 기준 버튼 바로 아래(그래프보다 위)에 있다', async () => {
    renderTab();
    const title = await screen.findByText(/별 연인원 · 실인원$/);
    const firstCard = screen.getByText('실인원', { selector: 'p, span, div' });
    expect(title.compareDocumentPosition(firstCard) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

// 분포 그래프가 전부 연인원 기준이라, 실인원 기준으로도 보고 싶다는 요청이 왔다(2026-12).
describe('GraphStatsTab — 분포 기준(연인원/실인원) 전환', () => {
  const WITH_UNIQUE: PerformanceOverview = {
    ...OVERVIEW,
    breakdown: { paidMale: 0, paidFemale: 0, paidUnknown: 0, freeMale: 120, freeFemale: 340, freeUnknown: 0 },
    income: [{ name: '수급자', male: 120, female: 340, unknown: 0, total: 460 }],
    unique: {
      persons: 7,
      breakdown: { paidMale: 0, paidFemale: 0, paidUnknown: 0, freeMale: 3, freeFemale: 4, freeUnknown: 0 },
      age: [],
      income: [{ name: '수급자', male: 3, female: 4, unknown: 0, total: 7 }],
      extra: [],
    },
  };

  beforeEach(() => mockGetPerformanceOverview.mockResolvedValue(WITH_UNIQUE));

  it('처음에는 지금처럼 연인원 기준으로 보여 준다', async () => {
    renderTab();
    expect(await screen.findByText('340명')).toBeInTheDocument();
    expect(screen.getAllByText('개별 연인원 기준').length).toBeGreaterThan(0);
  });

  it('실인원 기준을 누르면 분포가 사람마다 한 번씩 센 값으로 바뀐다', async () => {
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: '실인원 기준' }));

    expect(await screen.findByText('4명')).toBeInTheDocument(); // 여성 실인원
    expect(screen.queryByText('340명')).not.toBeInTheDocument();
    // 단체가 빠진다는 것을 밝힌다
    expect(screen.getAllByText(/개인 실인원 기준 · 단체 제외/).length).toBeGreaterThan(0);
  });

  it('예전 서버 응답(unique 없음)이면 전환 단추를 보이지 않는다', async () => {
    mockGetPerformanceOverview.mockResolvedValue(OVERVIEW);
    renderTab();
    await screen.findByText(/별 연인원 · 실인원$/);
    expect(screen.queryByRole('button', { name: '실인원 기준' })).not.toBeInTheDocument();
  });
});

describe('GraphStatsTab — 유료/무료 미지정', () => {
  const FREE_ONLY = { paidMale: 0, paidFemale: 0, paidUnknown: 0, freeMale: 10, freeFemale: 20, freeUnknown: 0 };

  it('미지정이 있으면 무료에 섞지 않고 따로 보여 주고, 성별에는 포함한다', async () => {
    mockGetPerformanceOverview.mockResolvedValue({
      ...OVERVIEW, breakdown: { ...FREE_ONLY, unsetMale: 1, unsetFemale: 5, unsetUnknown: 0 },
    });
    renderTab();
    expect((await screen.findAllByText('미지정')).length).toBeGreaterThan(0);
    expect(screen.getByText('6명')).toBeInTheDocument();  // 미지정
    expect(screen.getByText('30명')).toBeInTheDocument(); // 무료
    expect(screen.getByText('25명')).toBeInTheDocument(); // 여성 = 무료 20 + 미지정 5
  });

  it('없거나 예전 서버 응답이면 미지정 항목을 만들지 않는다', async () => {
    mockGetPerformanceOverview.mockResolvedValue({ ...OVERVIEW, breakdown: FREE_ONLY });
    renderTab();
    await screen.findByText('30명');
    expect(screen.queryByText('미지정')).not.toBeInTheDocument();
  });
});
