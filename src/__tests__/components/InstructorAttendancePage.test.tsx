import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

// ── Mocks ──────────────────────────────────────────────────────
const mockGetCategories = vi.fn();
vi.mock('../../lib/api/categories', () => ({
  getCategories: (...args: unknown[]) => mockGetCategories(...args),
}));

// 담당 수업 목록은 활성 회계연도로 조회한다 — 연도 해석은 useFiscalYear가 하므로 여기선 고정한다
const CURRENT_YEAR = new Date().getFullYear();
let mockActiveYear = CURRENT_YEAR;
vi.mock('../../hooks/useFiscalYear', () => ({
  useFiscalYear: () => ({
    year: mockActiveYear,
    setYear: vi.fn(),
    currentYear: CURRENT_YEAR,
    availableYears: [CURRENT_YEAR + 1, CURRENT_YEAR, CURRENT_YEAR - 1],
  }),
}));

const mockGetEnrollments = vi.fn();
const mockGetPerformanceRecords = vi.fn();
const mockCreateBulkRecords = vi.fn();
const mockDeletePerformanceRecord = vi.fn();
const mockCreatePerformanceRecord = vi.fn(); // useOfflineQueue(syncAll)가 import
vi.mock('../../lib/api/performance', () => ({
  getEnrollments: (...args: unknown[]) => mockGetEnrollments(...args),
  getPerformanceRecords: (...args: unknown[]) => mockGetPerformanceRecords(...args),
  createBulkRecords: (...args: unknown[]) => mockCreateBulkRecords(...args),
  deletePerformanceRecord: (...args: unknown[]) => mockDeletePerformanceRecord(...args),
  createPerformanceRecord: (...args: unknown[]) => mockCreatePerformanceRecord(...args),
}));

const mockToastSuccess = vi.fn();
const mockToastError = vi.fn();
vi.mock('react-hot-toast', () => ({
  default: {
    success: (...args: unknown[]) => mockToastSuccess(...args),
    error: (...args: unknown[]) => mockToastError(...args),
    promise: vi.fn((p: Promise<unknown>) => p),
  },
}));

import InstructorAttendancePage from '../../components/employee/InstructorAttendancePage';
import { useOfflineQueueStore } from '../../store/useOfflineQueueStore';

function setOnline(value: boolean) {
  Object.defineProperty(navigator, 'onLine', { value, configurable: true });
}

// 컴포넌트와 동일한 로컬 기준 오늘 날짜 (readOnly=false가 되도록)
function todayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const CATEGORY = { id: 'cat-1', name: '한글교실', path: '/한글교실', isLeaf: true, isActive: true, fiscalYear: CURRENT_YEAR };

function enrollment(clientId: string, name: string) {
  return {
    id: `enr-${clientId}`,
    categoryId: 'cat-1',
    clientId,
    defaultIsPaid: null,
    note: null,
    createdAt: '2026-01-01T00:00:00Z',
    client: { id: clientId, clientNumber: clientId, name, status: 'active', profile: null },
    registeredBy: { id: 'admin', name: '관리자' },
  };
}

describe('InstructorAttendancePage — 오프라인 출석 체크', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockActiveYear = CURRENT_YEAR;
    useOfflineQueueStore.getState().setOwner('test-uid');
    useOfflineQueueStore.getState().clearQueue();
    setOnline(true);
    mockGetCategories.mockResolvedValue([CATEGORY]);
    mockGetEnrollments.mockResolvedValue([enrollment('c1', '김복지'), enrollment('c2', '박행복')]);
    mockGetPerformanceRecords.mockResolvedValue([]);
    mockCreateBulkRecords.mockResolvedValue({ added: 1, requested: 1, skipped: 0 });
  });

  afterEach(() => {
    useOfflineQueueStore.getState().clearQueue();
    setOnline(true);
  });

  it('오프라인 저장 시 이용자 이름·사업명을 포함해 createBulkRecords를 호출한다', async () => {
    setOnline(false);
    render(<InstructorAttendancePage />);

    // 명단 로드 대기 후 김복지 체크
    fireEvent.click(await screen.findByText('김복지'));
    fireEvent.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() => {
      expect(mockCreateBulkRecords).toHaveBeenCalledWith({
        recordType: 'ATTENDANCE',
        categoryId: 'cat-1',
        categoryName: '한글교실',
        date: todayStr(),
        entries: [{ clientId: 'c1', clientName: '김복지' }],
      });
    });
    // 오프라인 저장은 서버 재조회(load) 없이 종료 — 초기 로드 1회뿐
    expect(mockGetEnrollments).toHaveBeenCalledTimes(1);
    expect(mockToastError).not.toHaveBeenCalled();
  });

  it('동기화 대기 건은 "대기" 배지·통계·배너로 표시된다', async () => {
    // 큐에 이 수업·오늘 날짜의 드래프트를 미리 보관 (직전 오프라인 저장 시나리오)
    useOfflineQueueStore.getState().addToQueue({
      categoryId: 'cat-1',
      categoryName: '한글교실 - 김복지 (이용자)',
      date: todayStr(),
      session: 1,
      recordType: 'ATTENDANCE',
      clientId: 'c1',
      clientName: '김복지',
    });

    render(<InstructorAttendancePage />);

    // 행 배지: 대기
    expect(await screen.findByText('대기')).toBeInTheDocument();
    // 온라인 + 큐 존재 → 동기화 배너
    expect(screen.getByRole('button', { name: /지금 전송/ })).toBeInTheDocument();
    // 출석 통계에 대기 1건 포함 (출석 1 / 전체 2)
    const statLabel = screen.getByText('출석');
    expect(statLabel.parentElement).toHaveTextContent('1');
  });

  it('대기 건을 탭하면 큐에서 제거된다 (서버 호출 없음)', async () => {
    useOfflineQueueStore.getState().addToQueue({
      categoryId: 'cat-1',
      categoryName: '한글교실 - 김복지 (이용자)',
      date: todayStr(),
      session: 1,
      recordType: 'ATTENDANCE',
      clientId: 'c1',
      clientName: '김복지',
    });

    render(<InstructorAttendancePage />);
    fireEvent.click(await screen.findByText('김복지'));

    await waitFor(() => {
      expect(useOfflineQueueStore.getState().queue).toHaveLength(0);
    });
    expect(mockToastSuccess).toHaveBeenCalledWith('임시 보관된 출석을 취소했습니다.');
    expect(mockDeletePerformanceRecord).not.toHaveBeenCalled();
  });

  it('오프라인에서 서버에 저장된 출석의 취소는 차단된다', async () => {
    setOnline(false);
    mockGetPerformanceRecords.mockResolvedValue([
      { id: 'rec-1', clientId: 'c1', recordType: 'ATTENDANCE', date: todayStr() },
    ]);

    render(<InstructorAttendancePage />);

    // 서버 저장 출석(김복지)을 탭 → 차단 토스트 + 상태 유지
    fireEvent.click(await screen.findByText('김복지'));

    expect(mockToastError).toHaveBeenCalledWith(
      '오프라인에서는 저장된 출석을 취소할 수 없습니다. 연결 후 다시 시도해주세요.',
    );
    // 행 배지가 여전히 '출석'으로 유지된다 (통계 라벨 '출석' + 행 배지 '출석' = 2곳)
    expect(screen.getAllByText('출석').length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText(/변경사항이 있습니다/)).not.toBeInTheDocument();
  });

  it('오프라인 배너가 표시된다', async () => {
    setOnline(false);
    render(<InstructorAttendancePage />);
    expect(await screen.findByText(/오프라인 상태입니다\. 출석 체크는 기기에 임시 보관됩니다\./)).toBeInTheDocument();
  });

  it('담당 수업을 활성 회계연도로 조회한다', async () => {
    mockActiveYear = CURRENT_YEAR - 1; // 기관이 지난 연도를 활성으로 선언한 상태
    render(<InstructorAttendancePage />);

    // 회귀 지점: 예전에는 year를 안 넘겨(undefined) 서버가 항상 올해로 채웠다 →
    // 다른 연도로 등록한 사업을 담당한 강사에게 "담당 수업이 없습니다"만 떴다.
    await waitFor(() =>
      expect(mockGetCategories).toHaveBeenCalledWith(CURRENT_YEAR - 1, true),
    );
  });
});
