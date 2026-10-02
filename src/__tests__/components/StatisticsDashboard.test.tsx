import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

// ── Mocks ──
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

const mockGetCategories = vi.fn();
vi.mock('../../lib/api/categories', () => ({
  getCategories: (...args: unknown[]) => mockGetCategories(...args),
  getCategoryYearPolicy: () => Promise.resolve(null),
}));

const mockExportPerformanceRecords = vi.fn();
vi.mock('../../lib/api/performance', () => ({
  exportPerformanceRecords: (...args: unknown[]) => mockExportPerformanceRecords(...args),
}));

const mockDownloadPerformanceExcel = vi.fn();
vi.mock('../../lib/excelExport', () => ({
  downloadPerformanceExcel: (...args: unknown[]) => mockDownloadPerformanceExcel(...args),
}));

// 탭 본문은 이 테스트의 관심사가 아니다 — 연도 배선과 "고른 사업을 위로 알리는가"만 본다
type ScopeFn = (s: { categoryIds: string[]; label: string } | null) => void;
vi.mock('../../components/admin/statistics/CategoryStatsTab', () => ({
  default: ({ onExportScopeChange }: { onExportScopeChange?: ScopeFn }) => (
    <div>
      사업 분류별 실적 본문
      <button onClick={() => onExportScopeChange?.({ categoryIds: ['dept-1'], label: '곁에있기과' })}>곁에있기과 체크</button>
    </div>
  ),
}));
// 이 탭의 관심사는 "고른 사람을 위로 알리는가" 하나다.
vi.mock('../../components/admin/statistics/ClientStatsTab', () => ({
  default: ({ onSelectedClientChange }: { onSelectedClientChange?: (c: { id: string; name: string } | null) => void }) => (
    <div>
      이용자 본문
      <button onClick={() => onSelectedClientChange?.({ id: 'c-1', name: '오정희' })}>오정희 고르기</button>
    </div>
  ),
}));
vi.mock('../../components/admin/statistics/AgeStatsTab', () => ({
  default: () => <div>나이대 본문</div>,
}));

vi.mock('react-hot-toast', () => ({
  default: { success: vi.fn(), error: vi.fn(), promise: vi.fn() },
}));

import toast from 'react-hot-toast';
import StatisticsDashboard from '../../components/admin/StatisticsDashboard';

describe('StatisticsDashboard — 활성 회계연도', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockActiveYear = CURRENT_YEAR;
    mockGetCategories.mockResolvedValue([]);
  });

  it('조회 구간 기본값이 활성 회계연도 한 해다', async () => {
    mockActiveYear = CURRENT_YEAR - 1;
    render(<StatisticsDashboard />);

    expect(await screen.findByDisplayValue(`${CURRENT_YEAR - 1}-01-01`)).toBeInTheDocument();
    expect(screen.getByDisplayValue(`${CURRENT_YEAR - 1}-12-31`)).toBeInTheDocument();
  });

  it('트리를 못 불러오면 서버가 준 사유를 그대로 띄운다', async () => {
    mockGetCategories.mockRejectedValue(new Error('회계연도 정책이 없습니다.'));
    render(<StatisticsDashboard />);

    // 한 문장으로 뭉개면 "가끔 못 불러온다"는 제보를 좁힐 단서가 사라진다.
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('회계연도 정책이 없습니다.'));
  });

  it('사업 트리를 조회 구간의 회계연도로 불러온다', async () => {
    mockActiveYear = CURRENT_YEAR - 1;
    render(<StatisticsDashboard />);

    // 회귀 지점: 예전에는 year를 안 넘겨(undefined) 늘 올해 트리를 받았다 →
    // 다른 연도를 조회하면 실적은 나오는데 트리가 어긋나 집계 행이 사라졌다.
    await waitFor(() => expect(mockGetCategories).toHaveBeenCalledWith(CURRENT_YEAR - 1));
  });

  it('시작일 연도를 바꾸면 그 연도 트리를 다시 불러온다', async () => {
    render(<StatisticsDashboard />);
    await waitFor(() => expect(mockGetCategories).toHaveBeenCalledWith(CURRENT_YEAR));

    fireEvent.change(await screen.findByDisplayValue(`${CURRENT_YEAR}-01-01`), {
      target: { value: `${CURRENT_YEAR - 2}-03-01` },
    });

    await waitFor(() => expect(mockGetCategories).toHaveBeenCalledWith(CURRENT_YEAR - 2));
    // 트리를 다시 받는 동안 화면 전체가 "불러오는 중"으로 갈아치워지면 안 된다
    // (날짜 입력이 사라져 연도를 이어서 고칠 수 없다)
    expect(screen.getByDisplayValue(`${CURRENT_YEAR - 2}-03-01`)).toBeInTheDocument();
  });
});

// 한 사람을 보고 있는데 기관 전체가 내려받아졌다 — 놀랄 일이고, 개인정보도 필요 이상으로 나간다.
describe('StatisticsDashboard — 실적 엑셀 내보내기 범위', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockActiveYear = CURRENT_YEAR;
    mockGetCategories.mockResolvedValue([]);
    mockExportPerformanceRecords.mockResolvedValue([]);
    mockDownloadPerformanceExcel.mockResolvedValue(true);
  });

  async function openClientTab() {
    render(<StatisticsDashboard />);
    await screen.findByRole('button', { name: '실적 엑셀 내보내기' });
    fireEvent.click(screen.getByRole('button', { name: '이용자별 서비스 현황' }));
    await screen.findByText('이용자 본문');
  }

  // 사유를 적어야 실제 내보내기가 나간다.
  async function exportWithReason(openButtonName: string, reason = '구청 분기 보고 제출') {
    fireEvent.click(screen.getByRole('button', { name: openButtonName }));
    fireEvent.change(await screen.findByLabelText('내보내기 사유'), { target: { value: reason } });
    fireEvent.click(screen.getByRole('button', { name: '내보내기' }));
  }

  it('아무도 고르지 않았으면 기간 전체를 내보낸다', async () => {
    await openClientTab();
    await exportWithReason('실적 엑셀 내보내기');

    await waitFor(() => expect(mockExportPerformanceRecords).toHaveBeenCalled());
    expect(mockExportPerformanceRecords.mock.calls[0]![0]).not.toHaveProperty('clientId');
    expect(mockDownloadPerformanceExcel.mock.calls[0]![1]).toContain('전체');
  });

  it('이용자를 고르면 그 사람 실적만 내보낸다', async () => {
    await openClientTab();
    fireEvent.click(screen.getByRole('button', { name: '오정희 고르기' }));
    await screen.findByRole('button', { name: '오정희 실적 내보내기' });

    await exportWithReason('오정희 실적 내보내기', '본인 요청 자료 제공');

    await waitFor(() => expect(mockExportPerformanceRecords).toHaveBeenCalled());
    expect(mockExportPerformanceRecords.mock.calls[0]![0]).toMatchObject({ clientId: 'c-1' });
    // 파일 이름도 그 사람 것이어야 한다 — 열어 보기 전에 무엇인지 알 수 있어야 한다.
    expect(mockDownloadPerformanceExcel.mock.calls[0]![1]).toContain('오정희');
  });

  it('사유 없이는 내보내지 않는다 — 기록이 남아야 할 행위다', async () => {
    await openClientTab();
    fireEvent.click(screen.getByRole('button', { name: '실적 엑셀 내보내기' }));
    await screen.findByLabelText('내보내기 사유');

    expect(screen.getByRole('button', { name: '내보내기' })).toBeDisabled();
    expect(mockExportPerformanceRecords).not.toHaveBeenCalled();
  });

  it('적은 사유를 그대로 서버에 보낸다', async () => {
    await openClientTab();
    await exportWithReason('실적 엑셀 내보내기', '구청 분기 보고 제출');

    await waitFor(() => expect(mockExportPerformanceRecords).toHaveBeenCalled());
    expect(mockExportPerformanceRecords.mock.calls[0]![0]).toMatchObject({ reason: '구청 분기 보고 제출' });
  });

  // 부서를 체크하고 내보내도 기관 전체가 나왔다.
  it('사업 선택에서 체크한 부서·사업의 실적만 내보낸다', async () => {
    render(<StatisticsDashboard />);
    fireEvent.click(await screen.findByRole('button', { name: '곁에있기과 체크' }));
    await screen.findByRole('button', { name: '선택한 사업 실적 내보내기' });

    await exportWithReason('선택한 사업 실적 내보내기', '부서 실적 보고');

    await waitFor(() => expect(mockExportPerformanceRecords).toHaveBeenCalled());
    expect(mockExportPerformanceRecords.mock.calls[0]![0]).toMatchObject({ categoryIds: ['dept-1'] });
    expect(mockDownloadPerformanceExcel.mock.calls[0]![1]).toContain('곁에있기과');
  });

  it('체크한 사업은 이용자 탭으로 옮기면 내보내기 범위에서 빠진다', async () => {
    render(<StatisticsDashboard />);
    fireEvent.click(await screen.findByRole('button', { name: '곁에있기과 체크' }));
    await screen.findByRole('button', { name: '선택한 사업 실적 내보내기' });

    fireEvent.click(screen.getByRole('button', { name: '이용자별 서비스 현황' }));

    expect(await screen.findByRole('button', { name: '실적 엑셀 내보내기' })).toBeInTheDocument();
  });

  it('다른 탭으로 옮기면 다시 기간 전체가 된다', async () => {
    await openClientTab();
    fireEvent.click(screen.getByRole('button', { name: '오정희 고르기' }));
    await screen.findByRole('button', { name: '오정희 실적 내보내기' });

    fireEvent.click(screen.getByRole('button', { name: '나이대별 실적' }));

    expect(screen.getByRole('button', { name: '실적 엑셀 내보내기' })).toBeInTheDocument();
  });
});
