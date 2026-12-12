import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { ClientDetail, ClientListItem } from '../../types/client';

vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));

const mockGetClients = vi.fn();
const mockGetClient = vi.fn();
vi.mock('../../lib/api/clients', () => ({
  getClients: (...a: unknown[]) => mockGetClients(...a),
  getClient: (...a: unknown[]) => mockGetClient(...a),
}));
const mockGetPerformanceRecords = vi.fn();
vi.mock('../../lib/api/performance', () => ({
  getPerformanceRecords: (...a: unknown[]) => mockGetPerformanceRecords(...a),
}));

import ClientLookupPage from '../../components/employee/ClientLookupPage';
import ClientLookupDetailPage from '../../components/employee/ClientLookupDetailPage';

const LIST_ITEM: ClientListItem = {
  id: 'c1',
  clientNumber: 'GYWD-78BR',
  name: '권민지',
  status: 'active',
  closedAt: null,
  createdAt: '2026-01-01T00:00:00Z',
  // 목록은 관리자가 아니면 서버가 연락처를 가려 보낸다
  profile: { gender: 'female', birthDate: '1986-03-02', phone: '010-****-5678' },
};

const DETAIL: ClientDetail = {
  id: 'c1',
  clientNumber: 'GYWD-78BR',
  name: '권민지',
  status: 'active',
  closedAt: null,
  closureReason: null,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  statusChanges: [],
  profile: {
    clientId: 'c1',
    gender: 'female',
    birthDate: '1986-03-02',
    phone: '010-1234-5678',
    address: '서울시 어딘가 1',
    adminDistrictId: 'd1',
    incomeBracketId: 'i1',
    note: null,
    extraValues: null,
    adminDistrict: { id: 'd1', name: '방화1동' },
    incomeBracket: { id: 'i1', name: '수급자' },
  },
};

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/employee/clients" element={<ClientLookupPage />} />
        <Route path="/employee/clients/:id" element={<ClientLookupDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockGetClients.mockResolvedValue({ clients: [LIST_ITEM], total: 1, page: 1, limit: 30 });
  mockGetClient.mockResolvedValue(DETAIL);
  mockGetPerformanceRecords.mockResolvedValue([
    { id: 'r1', date: '2026-12-05T00:00:00Z', session: 1, recordType: 'INDIVIDUAL', category: { id: 'k', name: '사례관리', path: '/사례관리' } },
  ]);
});

// 밖에서 전화·문자를 하려고 휴대폰으로 이용자를 찾고 싶다는 요청(2026-12).
describe('이용자 찾기 — 검색', () => {
  it('검색어가 없으면 아무도 불러오지 않고 안내만 보인다', () => {
    renderAt('/employee/clients');
    expect(screen.getByText(/이름이나 이용자번호를 입력/)).toBeInTheDocument();
    expect(mockGetClients).not.toHaveBeenCalled();
  });

  it('이름으로 찾으면 카드에 이름·번호·가린 연락처가 보이고 상세로 이어진다', async () => {
    renderAt('/employee/clients');
    fireEvent.change(screen.getByRole('searchbox', { name: '이용자 검색' }), { target: { value: '권민지' } });

    const link = await screen.findByRole('link', { name: /권민지/ });
    expect(link).toHaveAttribute('href', '/employee/clients/c1');
    expect(link).toHaveTextContent('GYWD-78BR');
    expect(link).toHaveTextContent('010-****-5678');
  });

  it('주소의 검색어(?q=)로 다시 열면 그 결과를 다시 보여 준다 — 상세에서 돌아왔을 때', async () => {
    renderAt('/employee/clients?q=권민지');
    expect(screen.getByRole('searchbox', { name: '이용자 검색' })).toHaveValue('권민지');
    expect(await screen.findByRole('link', { name: /권민지/ })).toBeInTheDocument();
  });
});

describe('이용자 찾기 — 상세', () => {
  it('전화·문자 단추가 전체 번호로 휴대폰 앱을 연다', async () => {
    renderAt('/employee/clients/c1');

    const call = await screen.findByRole('link', { name: /전화/ });
    expect(call).toHaveAttribute('href', 'tel:01012345678');
    expect(screen.getByRole('link', { name: /문자/ })).toHaveAttribute('href', 'sms:01012345678');
    expect(screen.getByText('010-1234-5678')).toBeInTheDocument();
  });

  it('기본 정보와 최근 실적을 보여 준다', async () => {
    renderAt('/employee/clients/c1');

    expect(await screen.findByText('방화1동')).toBeInTheDocument();
    expect(screen.getByText('수급자')).toBeInTheDocument();
    expect(screen.getByText('서울시 어딘가 1')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('사례관리')).toBeInTheDocument());
    expect(mockGetPerformanceRecords).toHaveBeenCalledWith({ clientId: 'c1', limit: '10' });
  });

  it('연락처가 없으면 전화·문자 단추 대신 안내를 보인다', async () => {
    mockGetClient.mockResolvedValue({ ...DETAIL, profile: { ...DETAIL.profile!, phone: null } });
    renderAt('/employee/clients/c1');

    expect(await screen.findByText('등록된 연락처가 없습니다.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /전화/ })).not.toBeInTheDocument();
  });

  it('가려진 번호(*)로는 전화 단추를 만들지 않는다', async () => {
    mockGetClient.mockResolvedValue({ ...DETAIL, profile: { ...DETAIL.profile!, phone: '010-****-5678' } });
    renderAt('/employee/clients/c1');

    await screen.findByText('방화1동');
    expect(screen.queryByRole('link', { name: /전화/ })).not.toBeInTheDocument();
  });

  it('못 불러오면 이유와 목록으로 돌아가는 길을 보인다', async () => {
    mockGetClient.mockRejectedValue(Object.assign(new Error('담당 팀 사업의 이용자가 아닙니다.'), { status: 403 }));
    renderAt('/employee/clients/c1');

    expect(await screen.findByText(/담당 팀 사업의 이용자가 아닙니다/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /목록으로/ })).toHaveAttribute('href', '/employee/clients');
  });
});
