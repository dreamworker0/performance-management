import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { format, startOfMonth, endOfMonth } from 'date-fns';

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
