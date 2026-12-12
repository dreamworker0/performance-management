import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ user: { uid: 'u1' } }),
}));
vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));
vi.mock('../../hooks/useConfirm', () => ({
  useConfirm: () => ({ confirm: vi.fn() }),
}));

const mockGetPerformanceRecords = vi.fn();
vi.mock('../../lib/api/performance', () => ({
  getPerformanceRecords: (...a: unknown[]) => mockGetPerformanceRecords(...a),
  deletePerformanceRecord: vi.fn(),
}));

import MyRecords from '../../components/employee/MyRecords';

beforeEach(() => {
  vi.clearAllMocks();
  mockGetPerformanceRecords.mockResolvedValue([]);
});

// 월 단위로만 고를 수 있어 특정 날짜·기간 실적을 찾기 어렵다는 요청(2026-12).
describe('MyRecords — 기간 직접 지정', () => {
  async function openCustom() {
    render(<MyRecords />);
    const select = await screen.findByDisplayValue(/년 \d+월|전체 월/);
    fireEvent.change(select, { target: { value: 'custom' } });
  }

  it('월 선택칸에 "기간 직접 지정"이 있고, 고르면 시작일·종료일 칸이 나온다', async () => {
    await openCustom();

    expect(screen.getByLabelText('시작일')).toBeInTheDocument();
    expect(screen.getByLabelText('종료일')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('시작일이 종료일보다 늦으면 이유를 보여 준다', async () => {
    await openCustom();

    fireEvent.change(screen.getByLabelText('시작일'), { target: { value: '2026-06-30' } });
    fireEvent.change(screen.getByLabelText('종료일'), { target: { value: '2026-06-01' } });

    expect(screen.getByRole('alert')).toHaveTextContent('시작일이 종료일보다 늦습니다.');
  });

  it('고른 기간을 서버에 요청한다', async () => {
    await openCustom();

    fireEvent.change(screen.getByLabelText('시작일'), { target: { value: '2026-03-02' } });
    fireEvent.change(screen.getByLabelText('종료일'), { target: { value: '2026-03-02' } });

    await waitFor(() =>
      expect(mockGetPerformanceRecords).toHaveBeenCalledWith({ mine: '1', from: '2026-03-02', to: '2026-03-02' }),
    );
  });
});
