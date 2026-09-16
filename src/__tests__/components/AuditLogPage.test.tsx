import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import AuditLogPage from '../../components/admin/AuditLogPage';

vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}));

const mockGetAuditLogs = vi.fn();
vi.mock('../../lib/api/auditLogs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api/auditLogs')>();
  return { ...actual, getAuditLogs: (...a: unknown[]) => mockGetAuditLogs(...a) };
});

const ROW = {
  id: 'a1',
  action: 'PERFORMANCE_EXPORT' as const,
  actorUid: 'u-1',
  actorName: '손오공',
  actorEmail: 'a@banghwa11.or.kr',
  targetType: 'PerformanceRecord',
  targetId: null,
  targetCount: 280,
  metadata: { reason: '구청 분기 보고 제출', from: '2026-01-01', to: '2026-12-31', scope: 'all' },
  createdAt: '2026-09-16T01:00:00.000Z',
};

beforeEach(() => {
  vi.clearAllMocks();
  mockGetAuditLogs.mockResolvedValue({ total: 1, rows: [ROW] });
});

// 기록은 진작 쌓이고 있었는데 볼 방법이 없었다. 특히 실적 내보내기의 사유는
// 관리자가 화면에서 확인할 수 있어야 의미가 있다.
describe('AuditLogPage', () => {
  it('내보내기 기록을 사유와 함께 보여준다', async () => {
    render(<AuditLogPage />);

    expect(await screen.findByText('실적 내보내기')).toBeInTheDocument();
    expect(screen.getByText(/구청 분기 보고 제출/)).toBeInTheDocument();
    expect(screen.getByText('280')).toBeInTheDocument();
    expect(screen.getByText('손오공')).toBeInTheDocument();
  });

  it('행위와 기간으로 좁힌다', async () => {
    render(<AuditLogPage />);
    await screen.findByText('실적 내보내기');

    fireEvent.change(screen.getByLabelText('행위'), { target: { value: 'CLIENT_DELETE' } });
    fireEvent.change(screen.getByLabelText('시작일'), { target: { value: '2026-09-01' } });

    await waitFor(() =>
      expect(mockGetAuditLogs).toHaveBeenLastCalledWith(
        expect.objectContaining({ action: 'CLIENT_DELETE', from: '2026-09-01' }),
      ),
    );
  });

  it('기록이 없으면 그렇게 말한다', async () => {
    mockGetAuditLogs.mockResolvedValue({ total: 0, rows: [] });
    render(<AuditLogPage />);

    expect(await screen.findByText('해당하는 기록이 없습니다.')).toBeInTheDocument();
  });

  it('읽기 전용이다 — 지우거나 고치는 버튼이 없다', async () => {
    render(<AuditLogPage />);
    await screen.findByText('실적 내보내기');

    expect(screen.queryByRole('button', { name: /삭제|수정/ })).toBeNull();
  });
});
