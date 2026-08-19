import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

// 사업이 하나도 안 보일 때(담당 미지정 또는 미등록) 무엇을 해야 하는지 안내하는지 검증한다.

const mockNavigate = vi.fn();
vi.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
}));

const mockGetPagePermission = vi.fn();
vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ getPagePermission: mockGetPagePermission }),
}));

import { UnifiedSearchView } from '../../components/admin/RecordEntryUnifiedSearchView';

function renderView() {
  return render(
    <UnifiedSearchView
      search=""
      setSearch={vi.fn()}
      categories={[]}
      totalCategories={0}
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
});

describe('UnifiedSearchView — 사업 0개 안내', () => {
  it('사업관리 권한이 있으면 사업관리로 이동하는 버튼을 보여준다', () => {
    mockGetPagePermission.mockReturnValue('write');
    renderView();

    expect(screen.getByText(/담당으로 지정된 사업이 없습니다/)).toBeInTheDocument();
    const btn = screen.getByRole('button', { name: /사업 관리로 이동/ });
    fireEvent.click(btn);
    expect(mockNavigate).toHaveBeenCalledWith('/admin/categories');
  });

  it('권한이 없으면 관리자에게 요청하라고 안내한다', () => {
    mockGetPagePermission.mockReturnValue('none');
    renderView();

    expect(screen.getByText(/담당으로 지정된 사업이 없습니다/)).toBeInTheDocument();
    expect(screen.getByText(/관리자/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /사업 관리로 이동/ })).not.toBeInTheDocument();
  });

  it('검색 결과가 없을 때는 안내 대신 검색 결과 없음만 보여준다', () => {
    mockGetPagePermission.mockReturnValue('write');
    render(
      <UnifiedSearchView
        search="없는사업"
        setSearch={vi.fn()}
        categories={[]}
        totalCategories={5}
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

    expect(screen.getByText('검색 결과가 없습니다.')).toBeInTheDocument();
    expect(screen.queryByText(/담당으로 지정된 사업이 없습니다/)).not.toBeInTheDocument();
  });
});
