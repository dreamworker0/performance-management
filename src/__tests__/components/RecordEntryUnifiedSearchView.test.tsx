import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

// 사업이 하나도 안 보일 때 원인별로(연도·미등록·담당) 다르게 안내하는지 검증한다.
// 예전에는 원인을 전부 "담당 미지정"으로 단정해, 실제로 흔한 회계연도 불일치를 오진했다.

const mockNavigate = vi.fn();
vi.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
}));

const mockGetPagePermission = vi.fn();
let mockRole: string | undefined = 'employee';
vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ getPagePermission: mockGetPagePermission, userData: { role: mockRole } }),
}));

const ACTIVE_YEAR = 2026;
vi.mock('../../hooks/useFiscalYear', () => ({
  useFiscalYear: () => ({
    year: ACTIVE_YEAR,
    setYear: vi.fn(),
    currentYear: ACTIVE_YEAR,
    availableYears: [ACTIVE_YEAR + 1, ACTIVE_YEAR],
  }),
}));

const mockGetCategoryYears = vi.fn();
vi.mock('../../lib/api/categories', () => ({
  getCategoryYears: () => mockGetCategoryYears(),
}));

import { UnifiedSearchView } from '../../components/admin/RecordEntryUnifiedSearchView';

function renderView(totalCategories = 0, search = '') {
  return render(
    <UnifiedSearchView
      search={search}
      setSearch={vi.fn()}
      categories={[]}
      totalCategories={totalCategories}
      clientResults={[]}
      searchingClients={false}
      partnerResults={[]}
      searchingPartners={false}
      staffResults={[]}
      onPickCategory={vi.fn()}
      onPickPartner={vi.fn()}
      onPickStaff={vi.fn()}
      selectedClients={[]}
      onAddClient={vi.fn()}
      onRemoveClient={vi.fn()}
      onGoToPickCategory={vi.fn()}
    />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockRole = 'employee';
  mockGetCategoryYears.mockResolvedValue([ACTIVE_YEAR]);
});

describe('UnifiedSearchView — 사업 0개 안내', () => {
  it('사업이 아예 없으면 등록부터 하라고 안내한다', async () => {
    mockGetPagePermission.mockReturnValue('write');
    mockGetCategoryYears.mockResolvedValue([]);
    renderView();

    expect(await screen.findByText(/아직 등록된 사업이 없습니다/)).toBeInTheDocument();
    expect(screen.getByText(/사업을 먼저 등록/)).toBeInTheDocument();
  });

  it('다른 연도에만 사업이 있으면 그 연도를 알려주고 활성 회계연도를 짚어준다', async () => {
    mockGetPagePermission.mockReturnValue('write');
    mockGetCategoryYears.mockResolvedValue([ACTIVE_YEAR + 1, ACTIVE_YEAR - 1]);
    renderView();

    // 원래 신고("사업을 등록했는데 실적 입력에 안 보인다")의 실제 원인이 이것이었다
    expect(await screen.findByText(`${ACTIVE_YEAR}년도에 등록된 사업이 없습니다`)).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`${ACTIVE_YEAR + 1}년`))).toBeInTheDocument();
    expect(screen.getByText(/활성 회계연도/)).toBeInTheDocument();
    // 담당 문제로 오진하지 않는다
    expect(screen.queryByText(/담당으로 지정된 사업이 없습니다/)).not.toBeInTheDocument();
  });

  it('권한이 없으면 다른 연도 안내에서도 관리자에게 요청하라고 한다', async () => {
    mockGetPagePermission.mockReturnValue('none');
    mockGetCategoryYears.mockResolvedValue([ACTIVE_YEAR + 1]);
    renderView();

    expect(await screen.findByText(`${ACTIVE_YEAR}년도에 등록된 사업이 없습니다`)).toBeInTheDocument();
    expect(screen.getByText(/기관 관리자/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /사업 관리로 이동/ })).not.toBeInTheDocument();
  });

  it('그 연도에 사업이 있으면 담당 지정·활성 여부를 확인하라고 안내한다', async () => {
    mockGetPagePermission.mockReturnValue('write');
    mockGetCategoryYears.mockResolvedValue([ACTIVE_YEAR]);
    renderView();

    expect(await screen.findByText(/담당으로 지정된 사업이 없습니다/)).toBeInTheDocument();
    expect(screen.getByText(/담당 직원\(또는 담당 팀\) 지정과 활성 여부/)).toBeInTheDocument();
  });

  it('사업관리 권한이 있으면 사업관리로 이동하는 버튼을 보여준다', async () => {
    mockGetPagePermission.mockReturnValue('write');
    renderView();

    const btn = await screen.findByRole('button', { name: /사업 관리로 이동/ });
    fireEvent.click(btn);
    expect(mockNavigate).toHaveBeenCalledWith('/admin/categories');
  });

  it('권한이 없으면 관리자에게 요청하라고 안내한다', async () => {
    mockGetPagePermission.mockReturnValue('none');
    renderView();

    expect(await screen.findByText(/담당으로 지정된 사업이 없습니다/)).toBeInTheDocument();
    expect(screen.getByText(/기관 관리자/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /사업 관리로 이동/ })).not.toBeInTheDocument();
  });

  it('관리자에게는 담당 문제로 짚지 않고 활성 여부를 짚는다', async () => {
    // 관리자는 배정과 무관하게 전체를 받으므로, 0개라면 담당 지정 문제일 수 없다
    mockGetPagePermission.mockReturnValue('write');
    mockRole = 'admin';
    mockGetCategoryYears.mockResolvedValue([ACTIVE_YEAR]);
    renderView();

    expect(await screen.findByText(/입력할 수 있는 사업이 없습니다/)).toBeInTheDocument();
    expect(screen.getByText(/활성 상태인 사업 단위/)).toBeInTheDocument();
    expect(screen.queryByText(/담당으로 지정된 사업이 없습니다/)).not.toBeInTheDocument();
  });

  it('연도 조회가 실패하면 원인을 단정하지 않고 확인할 것만 알려준다', async () => {
    mockGetPagePermission.mockReturnValue('write');
    mockGetCategoryYears.mockRejectedValue(new Error('network'));
    renderView();

    expect(await screen.findByText(/원인을 확인하지 못했습니다/)).toBeInTheDocument();
    // 네트워크 실패를 "사업이 없다"로 단정하면 안 된다
    expect(screen.queryByText(/아직 등록된 사업이 없습니다/)).not.toBeInTheDocument();
  });

  it('검색 결과가 없을 때는 안내 대신 검색 결과 없음만 보여준다', async () => {
    mockGetPagePermission.mockReturnValue('write');
    renderView(5, '없는사업');

    expect(screen.getByText('검색 결과가 없습니다.')).toBeInTheDocument();
    await waitFor(() => expect(mockGetCategoryYears).not.toHaveBeenCalled());
    expect(screen.queryByText(/담당으로 지정된 사업이 없습니다/)).not.toBeInTheDocument();
  });
});
