import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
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
      id: 'u1', name: '김종원', role: 'employee',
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
      employee({ id: 'u1', name: '나재현', count: 0, assignedCount: 3, uninputCount: 3 }),
      employee({ id: 'u2', name: '김종원', count: 9, assignedCount: 2, uninputCount: 0 }),
    ]);
    render(<RecordsDashboard />);

    expect(await screen.findByText('확인 필요 1명')).toBeInTheDocument();
    expect(screen.getByText('3/3개')).toBeInTheDocument();
  });

  it('마지막 입력이 오래됐으면 날짜로, 없으면 그렇다고 적는다', async () => {
    givenEmployees([
      employee({ id: 'u1', name: '나재현', lastInputAt: '2026-06-20T05:30:00.000Z' }),
      employee({ id: 'u2', name: '권민지', lastInputAt: null }),
    ]);
    render(<RecordsDashboard />);

    expect(await screen.findByText('2026-06-20')).toBeInTheDocument();
    expect(screen.getByText('입력 이력 없음')).toBeInTheDocument();
  });

  it('서버가 보낸 순서를 그대로 쓴다 — 손이 가야 하는 사람이 위다', async () => {
    givenEmployees([
      employee({ id: 'u1', name: '나재현', uninputCount: 3, assignedCount: 3 }),
      employee({ id: 'u2', name: '권민지', uninputCount: 1, assignedCount: 4 }),
      employee({ id: 'u3', name: '김종원', uninputCount: 0, assignedCount: 2 }),
    ]);
    render(<RecordsDashboard />);

    await screen.findByText('확인 필요 2명');
    const names = screen.getAllByRole('row').slice(1).map((tr) => tr.querySelectorAll('td')[0]!.textContent);
    expect(names.map((n) => n!.replace(/직원|팀장|강사|영양사/, '').trim())).toEqual([
      '나재현', '권민지', '김종원',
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

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('권한이 없습니다.'));
    expect(toast.success).not.toHaveBeenCalled();
  });
});
