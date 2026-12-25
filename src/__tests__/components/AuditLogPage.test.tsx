import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import AuditLogPage from '../../components/admin/AuditLogPage';

vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}));

const mockGetAuditLogs = vi.fn();
const mockGetPerformanceChanges = vi.fn();
vi.mock('../../lib/api/auditLogs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api/auditLogs')>();
  return {
    ...actual,
    getAuditLogs: (...a: unknown[]) => mockGetAuditLogs(...a),
    getPerformanceChanges: (...a: unknown[]) => mockGetPerformanceChanges(...a),
  };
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
  ipAddress: '175.205.123.67',
  createdAt: '2026-09-16T01:00:00.000Z',
};

const CHANGE_ROW = {
  id: 'c1',
  action: 'UPDATE' as const,
  source: 'single',
  actorUid: 'u-2',
  actorName: '저팔계',
  actorEmail: null,
  recordId: 'rec1',
  recordCount: 1,
  recordType: 'INDIVIDUAL',
  recordDate: '2026-09-01',
  categoryName: '경로식당',
  targetName: '홍길동',
  hasTarget: true,
  changes: { session: { from: 1, to: 2 }, note: { changed: true } },
  ipAddress: '10.20.30.40',
  createdAt: '2026-10-05T01:00:00.000Z',
};

// 응답을 조금 늦게 준다. 바쁜 CI(커버리지 측정)에서는 목록이 첫 렌더보다 늦게 그려지는데,
// 즉시 풀리는 목으로는 그 순서가 재현되지 않아 화면에 늘 있는 글자(필터 <option>)를 기다리는
// 테스트가 로컬에서만 통과했다(2026-11-14 master CI #800).
const later = <T,>(value: T) => () => new Promise<T>((resolve) => setTimeout(() => resolve(value), 30));

// 목록이 그려질 때까지 기다린다. 행에만 나오는 글자(행위자 이름)를 본다.
const waitForRiskRows = () => screen.findByText('손오공');

beforeEach(() => {
  vi.clearAllMocks();
  mockGetAuditLogs.mockImplementation(later({ total: 1, rows: [ROW] }));
  mockGetPerformanceChanges.mockImplementation(later({ total: 1, rows: [CHANGE_ROW] }));
});

// 기록은 진작 쌓이고 있었는데 볼 방법이 없었다. 특히 실적 내보내기의 사유는
// 관리자가 화면에서 확인할 수 있어야 의미가 있다.
describe('AuditLogPage', () => {
  it('내보내기 기록을 사유와 함께 보여준다', async () => {
    render(<AuditLogPage />);

    expect(await screen.findByText(/구청 분기 보고 제출/)).toBeInTheDocument();
    // '실적 내보내기'는 행위 필터 <option>에도 있다 — 목록의 칸으로 좁혀 본다.
    expect(screen.getByRole('cell', { name: '실적 내보내기' })).toBeInTheDocument();
    expect(screen.getByText('280')).toBeInTheDocument();
    expect(screen.getByText('손오공')).toBeInTheDocument();
    // 접속지 정보(안전성 확보조치 기준 제8조)
    expect(screen.getByText('175.205.123.67')).toBeInTheDocument();
  });

  it('행위와 기간으로 좁힌다', async () => {
    render(<AuditLogPage />);
    await waitForRiskRows();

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
    await waitForRiskRows();

    expect(screen.queryByRole('button', { name: /삭제|수정/ })).toBeNull();
  });
});

// 실적 입력·수정·삭제는 하루 수십~수백 건이라 고위험 기록과 섞지 않고 탭을 나눈다.
describe('AuditLogPage — 실적 변경 이력 탭', () => {
  it('처음에는 고위험 행위만 불러온다', async () => {
    render(<AuditLogPage />);
    await waitForRiskRows();

    expect(screen.getByRole('tab', { name: '고위험 행위' })).toHaveAttribute('aria-selected', 'true');
    expect(mockGetPerformanceChanges).not.toHaveBeenCalled();
  });

  it('탭을 바꾸면 누가 어떤 실적을 무엇으로 고쳤는지 보여준다', async () => {
    render(<AuditLogPage />);
    await waitForRiskRows();

    fireEvent.click(screen.getByRole('tab', { name: '실적 변경 이력' }));

    expect(await screen.findByText('저팔계')).toBeInTheDocument();
    expect(screen.getByText('수정', { selector: 'span' })).toBeInTheDocument();
    expect(screen.getByText('개별 · 경로식당 · 2026-09-01 · 홍길동')).toBeInTheDocument();
    // 메모는 값 없이 바뀌었다는 사실만 보인다.
    expect(screen.getByText('회차 1 → 2 · 메모 변경')).toBeInTheDocument();
    expect(screen.getByText('10.20.30.40')).toBeInTheDocument();
  });

  it('일괄 작업은 경로 이름과 건수로 한 줄에 보여준다', async () => {
    mockGetPerformanceChanges.mockResolvedValue({
      total: 1,
      rows: [{
        ...CHANGE_ROW, id: 'c2', action: 'DELETE', source: 'bulk-delete', recordId: null,
        recordCount: 37, recordType: null, recordDate: null, categoryName: null,
        targetName: null, hasTarget: false, changes: null,
      }],
    });
    render(<AuditLogPage />);
    fireEvent.click(screen.getByRole('tab', { name: '실적 변경 이력' }));

    expect(await screen.findByText('일괄 삭제')).toBeInTheDocument();
    expect(screen.getByText('37')).toBeInTheDocument();
  });

  it('사업 삭제는 사업 이름과 영구 정리한 실적 수를 풀어서 보여준다', async () => {
    mockGetPerformanceChanges.mockResolvedValue({
      total: 1,
      rows: [{
        ...CHANGE_ROW, id: 'c3', action: 'DELETE', source: 'category-delete', recordId: null,
        recordCount: 12, recordType: null, recordDate: null, categoryName: '경로식당',
        targetName: null, hasTarget: false, changes: null,
      }],
    });
    render(<AuditLogPage />);
    fireEvent.click(screen.getByRole('tab', { name: '실적 변경 이력' }));

    expect(await screen.findByText('사업 삭제 · 경로식당')).toBeInTheDocument();
    expect(screen.getByText('이미 삭제된 실적 12건 영구 정리')).toBeInTheDocument();
  });

  it('구분으로 좁힌다', async () => {
    render(<AuditLogPage />);
    fireEvent.click(screen.getByRole('tab', { name: '실적 변경 이력' }));
    await screen.findByText('저팔계');

    fireEvent.change(screen.getByLabelText('구분'), { target: { value: 'DELETE' } });

    await waitFor(() =>
      expect(mockGetPerformanceChanges).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'DELETE' })),
    );
  });
});

describe('AuditLogPage — 공지 삭제', () => {
  it('보낸 시각·받은 인원·누가 보낸 공지였는지를 보여준다', async () => {
    mockGetAuditLogs.mockImplementation(later({
      total: 1,
      rows: [{
        ...ROW, action: 'NOTICE_DELETE' as const, targetType: 'OrgNotice', targetId: 'k1', targetCount: 1,
        metadata: { sentAt: '2026-12-25T01:00:00.000Z', recipientCount: 6, sentByActor: false },
      }],
    }));
    render(<AuditLogPage />);
    await waitForRiskRows();

    expect(screen.getByRole('cell', { name: '공지 삭제' })).toBeInTheDocument();
    expect(screen.getByText(/에 보낸 공지 · 받은 사람 6명 · 다른 사람이 보냄$/)).toBeInTheDocument();
  });
});
