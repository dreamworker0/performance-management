import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { format, startOfMonth, endOfMonth, subMonths } from 'date-fns';

// ── Mocks ──
vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ userData: { role: 'admin' } }),
}));

const mockGetPerformanceOverview = vi.fn();
const mockGetActivityMonitor = vi.fn();
vi.mock('../../lib/api/statistics', () => ({
  getPerformanceOverview: (...args: unknown[]) => mockGetPerformanceOverview(...args),
  getActivityMonitor: (...args: unknown[]) => mockGetActivityMonitor(...args),
}));

vi.mock('react-hot-toast', () => ({
  default: { success: vi.fn(), error: vi.fn(), promise: vi.fn() },
}));

import RecordsDashboard from '../../components/admin/RecordsDashboard';
import toast from 'react-hot-toast';
import { clearAllLoadNotices } from '../../hooks/useLoadNotice';

const OVERVIEW = {
  uniqueClients: 0,
  individualTotal: 0,
  aggregateTotal: 0,
  breakdown: {},
  age: [],
  income: [],
  byCategory: [],
  extra: [],
};
const MONITOR = { recentRecords: [], uninputCategories: [], employeeActivity: [] };

const now = new Date();
const thisMonth = format(now, 'yyyy-MM');
const thisFrom = format(startOfMonth(now), 'yyyy-MM-dd');
const thisTo = format(endOfMonth(now), 'yyyy-MM-dd');

function monthInput(): HTMLInputElement {
  return screen.getByDisplayValue(thisMonth) as HTMLInputElement;
}

describe('RecordsDashboard — 월 선택', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetPerformanceOverview.mockResolvedValue(OVERVIEW);
    mockGetActivityMonitor.mockResolvedValue(MONITOR);
  });

  it('월 입력을 비워도 터지지 않고 직전 조회 구간을 유지한다', async () => {
    render(<RecordsDashboard />);
    await waitFor(() => expect(mockGetActivityMonitor).toHaveBeenCalled());
    mockGetActivityMonitor.mockClear();

    // <input type="month">는 사용자가 값을 지우면 빈 문자열을 준다.
    // 예전에는 이 값으로 Invalid Date를 만들어 format()이 렌더 중에 RangeError를 던졌다.
    expect(() => fireEvent.change(monthInput(), { target: { value: '' } })).not.toThrow();

    expect(screen.getByText(new RegExp(`${thisFrom} ~ ${thisTo}`))).toBeInTheDocument();
    expect(mockGetActivityMonitor).not.toHaveBeenCalled();
  });

  it('형식이 깨진 월 값은 조회 구간을 바꾸지 않는다', async () => {
    render(<RecordsDashboard />);
    await waitFor(() => expect(mockGetActivityMonitor).toHaveBeenCalled());
    mockGetActivityMonitor.mockClear();

    expect(() => fireEvent.change(monthInput(), { target: { value: '2026-13' } })).not.toThrow();

    expect(screen.getByText(new RegExp(`${thisFrom} ~ ${thisTo}`))).toBeInTheDocument();
    expect(mockGetActivityMonitor).not.toHaveBeenCalled();
  });

  it('유효한 월을 고르면 그 달 구간으로 다시 조회한다', async () => {
    render(<RecordsDashboard />);
    await waitFor(() => expect(mockGetActivityMonitor).toHaveBeenCalled());
    mockGetActivityMonitor.mockClear();

    fireEvent.change(monthInput(), { target: { value: '2026-03' } });

    await waitFor(() =>
      expect(mockGetActivityMonitor).toHaveBeenCalledWith({ from: '2026-03-01', to: '2026-03-31' })
    );
    expect(mockGetPerformanceOverview).toHaveBeenCalledWith({ from: '2026-02-01', to: '2026-02-28' });
    expect(screen.getByText(/2026-03-01 ~ 2026-03-31/)).toBeInTheDocument();
  });
});

// 예전에는 건수만 보여 줬다. "0건"이 담당 사업이 없어서인지, 담당이 다섯인데 하나도
// 안 넣어서인지 구별되지 않았다 — 무엇을 해야 하는지가 안 나오는 숫자였다.
describe('RecordsDashboard — 직원별 입력 현황', () => {
  function employee(over: Partial<{
    id: string; name: string; role: string; count: number;
    assignedCount: number; uninputCount: number; lastInputAt: string | null;
  }> = {}) {
    return {
      id: 'u1', name: '김모의', role: 'employee',
      count: 3, assignedCount: 2, uninputCount: 0, lastInputAt: new Date().toISOString(),
      ...over,
    };
  }

  function givenEmployees(list: ReturnType<typeof employee>[]) {
    mockGetPerformanceOverview.mockResolvedValue(OVERVIEW);
    mockGetActivityMonitor.mockResolvedValue({ ...MONITOR, employeeActivity: list });
  }

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('입력 건수·미입력 담당 사업·마지막 입력을 한 줄에 놓는다', async () => {
    givenEmployees([employee({ count: 7, assignedCount: 5, uninputCount: 2 })]);
    render(<RecordsDashboard />);

    expect(await screen.findByText('7건')).toBeInTheDocument();
    expect(screen.getByText('2/5개')).toBeInTheDocument();
    expect(screen.getByText('오늘')).toBeInTheDocument();
  });

  it('담당 사업이 없어 0건인 사람은 미입력으로 세지 않는다', async () => {
    givenEmployees([employee({ count: 0, assignedCount: 0, uninputCount: 0 })]);
    render(<RecordsDashboard />);

    expect(await screen.findByText('담당 없음')).toBeInTheDocument();
    // 확인 필요 배지가 붙지 않는다 — 이 0건은 설명되는 0건이다.
    expect(screen.queryByText(/확인 필요/)).not.toBeInTheDocument();
  });

  it('담당이 있는데 안 넣은 사람은 확인 필요로 센다', async () => {
    givenEmployees([
      employee({ id: 'u1', name: '나보기', count: 0, assignedCount: 3, uninputCount: 3 }),
      employee({ id: 'u2', name: '김모의', count: 9, assignedCount: 2, uninputCount: 0 }),
    ]);
    render(<RecordsDashboard />);

    expect(await screen.findByText('확인 필요 1명')).toBeInTheDocument();
    expect(screen.getByText('3/3개')).toBeInTheDocument();
  });

  it('마지막 입력이 오래됐으면 날짜로, 없으면 그렇다고 적는다', async () => {
    givenEmployees([
      employee({ id: 'u1', name: '나보기', lastInputAt: '2026-06-20T05:30:00.000Z' }),
      employee({ id: 'u2', name: '권보기', lastInputAt: null }),
    ]);
    render(<RecordsDashboard />);

    expect(await screen.findByText('2026-06-20')).toBeInTheDocument();
    expect(screen.getByText('입력 이력 없음')).toBeInTheDocument();
  });

  it('서버가 보낸 순서를 그대로 쓴다 — 손이 가야 하는 사람이 위다', async () => {
    givenEmployees([
      employee({ id: 'u1', name: '나보기', uninputCount: 3, assignedCount: 3 }),
      employee({ id: 'u2', name: '권보기', uninputCount: 1, assignedCount: 4 }),
      employee({ id: 'u3', name: '김모의', uninputCount: 0, assignedCount: 2 }),
    ]);
    render(<RecordsDashboard />);

    await screen.findByText('확인 필요 2명');
    const names = screen.getAllByRole('row').slice(1).map((tr) => tr.querySelectorAll('td')[0]!.textContent);
    expect(names.map((n) => n!.replace(/직원|팀장|강사|영양사/, '').trim())).toEqual([
      '나보기', '권보기', '김모의',
    ]);
  });
});

// "가끔 못 불러온다"는 제보와 함께 "잘 불러왔으면 알려 달라"는 요청이 있었다.
// 다만 달을 옮길 때마다 띄우면 읽지 않게 되고, 그때부터 실패 알림도 같이 지나친다.
describe('RecordsDashboard — 불러왔다는 알림', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearAllLoadNotices();
    mockGetPerformanceOverview.mockResolvedValue(OVERVIEW);
    mockGetActivityMonitor.mockResolvedValue(MONITOR);
  });

  it('처음 들어왔을 때 한 번 알린다', async () => {
    render(<RecordsDashboard />);

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('실적 현황을 불러왔습니다.', expect.anything()),
    );
    expect(toast.success).toHaveBeenCalledTimes(1);
  });

  it('달을 옮겨 다시 불러와도 또 알리지 않는다', async () => {
    render(<RecordsDashboard />);
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));

    const prevMonth = format(subMonths(now, 1), 'yyyy-MM');
    fireEvent.change(monthInput(), { target: { value: prevMonth } });
    await waitFor(() => expect(mockGetActivityMonitor).toHaveBeenCalledTimes(2));

    expect(toast.success).toHaveBeenCalledTimes(1);
  });

  it('못 불러오면 알리지 않고, 서버가 준 사유를 그대로 띄운다', async () => {
    mockGetPerformanceOverview.mockRejectedValue(new Error('권한이 없습니다.'));
    render(<RecordsDashboard />);

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(String(vi.mocked(toast.error).mock.calls[0]![0])).toContain('권한이 없습니다.');
    expect(toast.success).not.toHaveBeenCalled();
  });
});

// 예전에는 세 조회를 Promise.all로 묶어, 하나가 실패하면 셋 다 버리고 화면이 통째로
// 비었다. 안내도 한 문장이라 어느 쪽이 문제인지 알 수 없었다.
describe('RecordsDashboard — 조회별 실패', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearAllLoadNotices();
    mockGetPerformanceOverview.mockResolvedValue(OVERVIEW);
    mockGetActivityMonitor.mockResolvedValue(MONITOR);
  });

  /** 이번 달 조회는 성공, 지난달 조회만 실패시킨다(호출 순서: 이번 달 → 지난달). */
  function failPrevMonthOnly(reason = '기간이 너무 넓습니다.') {
    mockGetPerformanceOverview
      .mockResolvedValueOnce(OVERVIEW)
      .mockRejectedValueOnce(new Error(reason));
  }

  it('지난달 비교만 실패하면 그 이름을 불러 알린다', async () => {
    failPrevMonthOnly();
    render(<RecordsDashboard />);

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    const msg = String(vi.mocked(toast.error).mock.calls[0]![0]);
    expect(msg).toContain('지난달 비교');
    expect(msg).toContain('기간이 너무 넓습니다.');
    // 어느 쪽이 실패했는지 모르던 문구는 더 쓰지 않는다.
    expect(msg).not.toBe('실적 현황을 불러오지 못했습니다.');
  });

  it('지난달만 실패해도 이번 달 화면은 그대로 그린다', async () => {
    failPrevMonthOnly();
    render(<RecordsDashboard />);

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    // 예전에는 여기서 화면이 통째로 비었다. 이번 달 숫자는 남아 있어야 한다.
    expect(screen.getByText('실인원 (순 이용자)')).toBeInTheDocument();
    expect(screen.getByText('총 연인원')).toBeInTheDocument();
    // 지난달을 못 불러왔으니 증감은 그리지 않는다 — 0으로 두면 "급증"으로 보인다.
    expect(screen.queryByText(/전월 대비/)).not.toBeInTheDocument();
    expect(screen.queryByText('전월과 동일')).not.toBeInTheDocument();
  });

  it('여러 조회가 실패하면 토스트를 여러 개 띄우지 않고 이름을 모아 적는다', async () => {
    mockGetPerformanceOverview.mockRejectedValue(new Error('서버가 응답하지 않습니다.'));
    mockGetActivityMonitor.mockRejectedValue(new Error('서버가 응답하지 않습니다.'));
    render(<RecordsDashboard />);

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.error).toHaveBeenCalledTimes(1);
    const msg = String(vi.mocked(toast.error).mock.calls[0]![0]);
    expect(msg).toContain('이번 달 실적');
    expect(msg).toContain('지난달 비교');
    expect(msg).toContain('운영 현황');
  });

  it('일부라도 실패하면 "불러왔습니다"라고 하지 않는다', async () => {
    failPrevMonthOnly();
    render(<RecordsDashboard />);

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    // 실패를 알리면서 성공을 알리면 둘 다 못 믿게 된다.
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe('RecordsDashboard — 유료·무료 연인원', () => {
  const PAID = { ...OVERVIEW, paidSplit: { paid: 12, free: 345, unset: 67, unsetRecords: 8 } };

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetPerformanceOverview.mockResolvedValue(PAID);
    mockGetActivityMonitor.mockResolvedValue(MONITOR);
  });

  const renderAt = (canOpenRecords: boolean) =>
    render(<MemoryRouter><RecordsDashboard canOpenRecords={canOpenRecords} /></MemoryRouter>);

  it('무료·유료·미지정을 따로 보여주고, 미지정 실적 목록으로 이어진다', async () => {
    renderAt(true);
    const link = await screen.findByRole('link', { name: /미지정 실적 8건 보기/ });
    expect(link).toHaveAttribute('href', `/admin/records?paid=unset&from=${thisFrom}&to=${thisTo}`);
    for (const [label, value] of [['무료 연인원', '345'], ['유료 연인원', '12'], ['유료/무료 미지정', '67']]) {
      expect(screen.getByText(label!).closest('.rounded-lg')).toHaveTextContent(value!);
    }
  });

  it('실적 목록을 볼 수 없는 사람에게는 링크를 보여주지 않는다', async () => {
    renderAt(false);
    await screen.findByText('유료/무료 미지정');
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('예전 서버가 값을 주지 않으면 0으로 꾸미지 않고 카드를 숨긴다', async () => {
    mockGetPerformanceOverview.mockResolvedValue(OVERVIEW);
    renderAt(true);
    await waitFor(() => expect(mockGetActivityMonitor).toHaveBeenCalled());
    await screen.findByText('사업별 실적 Top 10');
    expect(screen.queryByText('무료 연인원')).toBeNull();
  });
});
