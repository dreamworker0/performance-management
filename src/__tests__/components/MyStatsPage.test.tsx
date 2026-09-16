import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import MyStatsPage from '../../components/employee/MyStatsPage';
import type { PerformanceRecord } from '../../types/performance';

vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}));

vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ user: { uid: 'u-1' } }),
}));

const mockGetPerformanceRecords = vi.fn();
vi.mock('../../lib/api/performance', () => ({
  getPerformanceRecords: (...a: unknown[]) => mockGetPerformanceRecords(...a),
}));

function rec(date: string, over: Partial<PerformanceRecord> = {}): PerformanceRecord {
  return {
    id: `r-${date}-${Math.random()}`,
    organizationId: 'org-1',
    categoryId: 'cat-1',
    date,
    session: 1,
    recordType: 'INDIVIDUAL',
    clientId: 'c-1',
    participantUserId: null,
    partnerId: null,
    headCount: null,
    freeMaleCount: null,
    freeFemaleCount: null,
    paidMaleCount: null,
    paidFemaleCount: null,
    extraValues: null,
    isPaid: false,
    note: null,
    createdById: 'u-1',
    createdAt: date,
    category: { id: 'cat-1', name: '무료급식-배달급식', path: '/A' },
    ...over,
  } as PerformanceRecord;
}

// 2026-09-16로 시계를 고정한다 — "이번 달"이 테스트 도는 날짜에 따라 달라지면 안 된다.
const TODAY = new Date('2026-09-16T00:00:00+09:00');

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(TODAY);
  vi.clearAllMocks();
  mockGetPerformanceRecords.mockResolvedValue([
    rec('2026-09-15T00:00:00.000Z'),
    rec('2026-09-14T00:00:00.000Z'),
    rec('2026-08-20T00:00:00.000Z'),
  ]);
});

afterEach(() => {
  vi.useRealTimers();
});

// 예전에는 이번 달만 볼 수 있었다 — 지난달 실적을 확인할 방법이 없었다.
describe('MyStatsPage — 달 이동', () => {
  it('처음에는 이번 달을 보여준다', async () => {
    render(<MyStatsPage />);
    expect(await screen.findByText('2026년 9월')).toBeInTheDocument();
    expect(await screen.findByText(/2026년 9월 요약/)).toBeInTheDocument();
  });

  it('이전 달 화살표로 지난달을 본다', async () => {
    render(<MyStatsPage />);
    await screen.findByText('2026년 9월');

    fireEvent.click(screen.getByLabelText('이전 달'));

    expect(await screen.findByText('2026년 8월')).toBeInTheDocument();
  });

  it('이번 달에서는 다음 달로 갈 수 없다 — 미래는 볼 것이 없다', async () => {
    render(<MyStatsPage />);
    await screen.findByText('2026년 9월');

    expect(screen.getByLabelText('다음 달')).toBeDisabled();
  });

  it('지난달로 갔다가 다시 돌아올 수 있다', async () => {
    render(<MyStatsPage />);
    await screen.findByText('2026년 9월');

    fireEvent.click(screen.getByLabelText('이전 달'));
    await screen.findByText('2026년 8월');
    expect(screen.getByLabelText('다음 달')).toBeEnabled();

    fireEvent.click(screen.getByLabelText('다음 달'));
    expect(await screen.findByText('2026년 9월')).toBeInTheDocument();
  });

  it('보는 달이 바뀌면 그 달로 끝나는 6개월만 조회한다', async () => {
    // 전 기간을 끌어오면 상한(1,000건)에 걸려 옛 달이 조용히 비어 보인다.
    render(<MyStatsPage />);
    await screen.findByText('2026년 9월');

    expect(mockGetPerformanceRecords.mock.calls[0]![0]).toEqual({
      from: '2026-04-01',
      to: '2026-09-30',
    });

    fireEvent.click(screen.getByLabelText('이전 달'));

    await waitFor(() =>
      expect(mockGetPerformanceRecords).toHaveBeenLastCalledWith({
        from: '2026-03-01',
        to: '2026-08-31',
      }),
    );
  });

  it('그 달에 실적이 없으면 다른 달을 보라고 알려준다', async () => {
    mockGetPerformanceRecords.mockResolvedValue([rec('2026-09-15T00:00:00.000Z')]);
    render(<MyStatsPage />);
    await screen.findByText('2026년 9월');

    fireEvent.click(screen.getByLabelText('이전 달'));

    expect(await screen.findByText(/2026년 8월에 입력한 실적이 없습니다/)).toBeInTheDocument();
    // 비어 있어도 달을 옮길 수단은 남는다.
    expect(screen.getByLabelText('이전 달')).toBeInTheDocument();
  });

  it('실적이 하나도 없으면 입력부터 하라고 안내한다', async () => {
    mockGetPerformanceRecords.mockResolvedValue([]);
    render(<MyStatsPage />);

    expect(await screen.findByText('통계를 보려면 먼저 실적을 입력해주세요')).toBeInTheDocument();
  });

  it('요약은 보고 있는 달의 건수다', async () => {
    render(<MyStatsPage />);
    await screen.findByText(/2026년 9월 요약/);

    // 9월 2건 · 8월 1건 — 9월을 보고 있으므로 2.
    const card = screen.getByText('실적 입력(건)').closest('div')!;
    expect(card.textContent).toContain('2');

    fireEvent.click(screen.getByLabelText('이전 달'));
    await screen.findByText(/2026년 8월 요약/);
    expect(screen.getByText('실적 입력(건)').closest('div')!.textContent).toContain('1');
  });
});
