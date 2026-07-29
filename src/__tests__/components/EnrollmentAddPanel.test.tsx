import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import type { ClientListItem } from '../../types/client';
import type { Enrollment } from '../../types/performance';

// ── 모킹 ─────────────────────────────────────────────
vi.mock('react-hot-toast', () => ({
  default: { error: vi.fn(), success: vi.fn() },
}));

const mockGetClients = vi.fn();
vi.mock('../../lib/api/clients', () => ({
  getClients: (...args: unknown[]) => mockGetClients(...args),
}));

const mockAddEnrollments = vi.fn();
vi.mock('../../lib/api/performance', () => ({
  addEnrollments: (...args: unknown[]) => mockAddEnrollments(...args),
}));

import { EnrollmentAddPanel } from '../../components/admin/EnrollmentPanels';

// ── 픽스처 ────────────────────────────────────────────
function makeClient(n: number, name = `이용자${n}`): ClientListItem {
  return {
    id: `c${n}`,
    clientNumber: `NUM-${String(n).padStart(4, '0')}`,
    name,
    status: 'active',
    closedAt: null,
    createdAt: '2026-01-01',
    profile: { gender: 'female', birthDate: '1960-01-01', phone: null },
  };
}

function makeEnrollment(client: ClientListItem): Enrollment {
  return {
    id: `e-${client.id}`,
    categoryId: 'cat1',
    clientId: client.id,
    defaultIsPaid: null,
    note: null,
    createdAt: '2026-07-01T00:00:00.000Z',
    client: {
      id: client.id,
      clientNumber: client.clientNumber,
      name: client.name,
      status: 'active',
      profile: null,
    },
    registeredBy: { id: 'u1', name: '김종원' },
  };
}

// getClients 응답(페이지네이션 형태) 헬퍼
function page(clients: ClientListItem[], total: number, pageNo = 1) {
  return { clients, total, page: pageNo, limit: 50 };
}

const SEARCH_INPUT = /이름 또는 번호 검색/;

function renderPanel(overrides: Partial<React.ComponentProps<typeof EnrollmentAddPanel>> = {}) {
  const onClose = vi.fn();
  const onSaved = vi.fn();
  const props = {
    categoryId: 'cat1',
    enrollments: [] as Enrollment[],
    onClose,
    onSaved,
    ...overrides,
  };
  render(<EnrollmentAddPanel {...props} />);
  return { onClose, onSaved };
}

// 초기 로드는 디바운스 후에 일어난다
async function settle(ms = 250) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe('EnrollmentAddPanel — 서버 검색 기반 후보 목록', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    mockGetClients.mockResolvedValue(page([makeClient(1), makeClient(2)], 2));
    mockAddEnrollments.mockResolvedValue({ added: 1 });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('전체 목록을 한 번에 받지 않고 첫 페이지(limit 50)만 서버에서 불러온다', async () => {
    renderPanel();
    await settle();

    expect(mockGetClients).toHaveBeenCalledTimes(1);
    expect(mockGetClients).toHaveBeenCalledWith({
      status: 'active',
      page: 1,
      limit: 50,
    });
    expect(screen.getByText('이용자1')).toBeInTheDocument();
  });

  it('검색어를 입력하면 디바운스 후 서버 search 파라미터로 다시 조회한다', async () => {
    renderPanel();
    await settle();
    mockGetClients.mockClear();
    mockGetClients.mockResolvedValue(page([makeClient(7, '홍길동')], 1));

    fireEvent.change(screen.getByPlaceholderText(SEARCH_INPUT), { target: { value: '홍길동' } });
    // 디바운스 전에는 호출되지 않는다
    expect(mockGetClients).not.toHaveBeenCalled();

    await settle();

    expect(mockGetClients).toHaveBeenCalledWith({
      status: 'active',
      search: '홍길동',
      page: 1,
      limit: 50,
    });
    expect(screen.getByText('홍길동')).toBeInTheDocument();
  });

  it('이미 등록된 이용자는 후보 목록에서 제외한다', async () => {
    const c1 = makeClient(1);
    const c2 = makeClient(2);
    mockGetClients.mockResolvedValue(page([c1, c2], 2));
    renderPanel({ enrollments: [makeEnrollment(c1)] });
    await settle();

    expect(screen.queryByText('이용자1')).not.toBeInTheDocument();
    expect(screen.getByText('이용자2')).toBeInTheDocument();
  });

  it('첫 페이지가 전부 등록된 이용자면 표시할 후보가 나올 때까지 다음 페이지를 이어서 불러온다', async () => {
    const enrolled = [makeClient(1), makeClient(2)];
    const fresh = makeClient(3);
    mockGetClients
      .mockResolvedValueOnce(page(enrolled, 3, 1))
      .mockResolvedValueOnce(page([fresh], 3, 2));

    renderPanel({ enrollments: enrolled.map(makeEnrollment) });
    await settle();

    expect(mockGetClients).toHaveBeenCalledTimes(2);
    expect(mockGetClients).toHaveBeenLastCalledWith({
      status: 'active',
      page: 2,
      limit: 50,
    });
    expect(screen.getByText('이용자3')).toBeInTheDocument();
  });

  it('더 보기를 누르면 다음 페이지를 이어서 붙인다', async () => {
    mockGetClients.mockResolvedValueOnce(page([makeClient(1)], 2, 1));
    renderPanel();
    await settle();

    mockGetClients.mockResolvedValueOnce(page([makeClient(2)], 2, 2));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /더 보기/ }));
    });

    expect(mockGetClients).toHaveBeenLastCalledWith({
      status: 'active',
      page: 2,
      limit: 50,
    });
    expect(screen.getByText('이용자1')).toBeInTheDocument();
    expect(screen.getByText('이용자2')).toBeInTheDocument();
  });

  it('후보를 모두 불러온 상태에서는 더 보기 버튼을 표시하지 않는다', async () => {
    mockGetClients.mockResolvedValue(page([makeClient(1), makeClient(2)], 2));
    renderPanel();
    await settle();

    expect(screen.queryByRole('button', { name: /더 보기/ })).not.toBeInTheDocument();
  });

  it('검색어를 바꿔 후보 목록이 교체돼도 선택은 유지되고 칩으로 확인할 수 있다', async () => {
    mockGetClients.mockResolvedValueOnce(page([makeClient(1, '강태희')], 1));
    renderPanel();
    await settle();

    fireEvent.click(screen.getByRole('checkbox', { name: /강태희/ }));
    expect(screen.getByText('1명 선택됨')).toBeInTheDocument();

    // 다른 검색어 → 목록이 완전히 교체된다
    mockGetClients.mockResolvedValueOnce(page([makeClient(9, '공상득')], 1));
    fireEvent.change(screen.getByPlaceholderText(SEARCH_INPUT), { target: { value: '공상득' } });
    await settle();

    expect(screen.queryByRole('checkbox', { name: /강태희/ })).not.toBeInTheDocument();
    // 선택 칩으로 남아 있다
    expect(screen.getByRole('button', { name: '강태희 선택 해제' })).toBeInTheDocument();
    expect(screen.getByText('1명 선택됨')).toBeInTheDocument();
  });

  it('선택 칩을 지우면 선택에서 빠진다', async () => {
    mockGetClients.mockResolvedValue(page([makeClient(1, '강태희')], 1));
    renderPanel();
    await settle();

    fireEvent.click(screen.getByRole('checkbox', { name: /강태희/ }));
    fireEvent.click(screen.getByRole('button', { name: '강태희 선택 해제' }));

    expect(screen.getByText('추가할 이용자를 선택하세요')).toBeInTheDocument();
  });

  it('Enter를 누르면 첫 후보를 선택하고 검색어를 비운다', async () => {
    mockGetClients.mockResolvedValue(page([makeClient(1, '강태희')], 1));
    renderPanel();
    await settle();

    const input = screen.getByPlaceholderText(SEARCH_INPUT);
    fireEvent.change(input, { target: { value: '강태희' } });
    await settle();
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(screen.getByText('1명 선택됨')).toBeInTheDocument();
    expect(input).toHaveValue('');
  });

  it('선택한 이용자 ID로 addEnrollments를 호출하고 onSaved를 부른다', async () => {
    mockGetClients.mockResolvedValue(page([makeClient(1), makeClient(2)], 2));
    const { onSaved } = renderPanel();
    await settle();

    fireEvent.click(screen.getByRole('checkbox', { name: /이용자1/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /이용자2/ }));

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '2명 추가' }));
    });

    expect(mockAddEnrollments).toHaveBeenCalledWith({ categoryId: 'cat1', clientIds: ['c1', 'c2'] });
    expect(onSaved).toHaveBeenCalled();
  });
});
