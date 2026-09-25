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

// 검색 결과에 함께 보여줄 항목은 기관 설정(미설정이면 성별·나이·연락처)이다.
vi.mock('../../hooks/useMyOrganization', () => ({
  useMyOrganization: () => ({ organization: null }),
}));

import { EnrollmentAddPanel } from '../../components/admin/EnrollmentPanels';

// ── 픽스처 ────────────────────────────────────────────
function makeClient(n: number, name = `이용자${n}`, birthDate = '1960-01-01'): ClientListItem {
  return {
    id: `c${n}`,
    clientNumber: `NUM-${String(n).padStart(4, '0')}`,
    name,
    status: 'active',
    closedAt: null,
    createdAt: '2026-01-01',
    profile: { gender: 'female', birthDate, phone: null },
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

/** 명부 훑어보기와 이름 검색 모두 페이지 형태로 응답한다(검색도 page·limit 로 부른다). */
function page(clients: ClientListItem[], total: number, pageNo = 1) {
  return { clients, total, page: pageNo, limit: 50 };
}

/** 이름 검색에만 다른 결과를 주고, 명부 훑어보기는 그대로 둔다. */
function respond(roster: ClientListItem[], rosterTotal: number, found: ClientListItem[]) {
  mockGetClients.mockImplementation((params: { search?: string }) =>
    Promise.resolve(params?.search ? { clients: found, total: found.length, page: 1, limit: 20 } : page(roster, rosterTotal)),
  );
}

const SEARCH_INPUT = /이름 또는 번호로 찾아/;

function renderPanel(overrides: Partial<React.ComponentProps<typeof EnrollmentAddPanel>> = {}) {
  const onClose = vi.fn();
  const onSaved = vi.fn();
  render(
    <EnrollmentAddPanel
      categoryId="cat1"
      enrollments={[] as Enrollment[]}
      onClose={onClose}
      onSaved={onSaved}
      {...overrides}
    />,
  );
  return { onClose, onSaved };
}

/** 디바운스(250ms)와 응답을 함께 흘려보낸다. */
async function settle(ms = 300) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function type(text: string) {
  fireEvent.change(screen.getByPlaceholderText(SEARCH_INPUT), { target: { value: text } });
  await settle();
}

function options() {
  return screen.getAllByRole('option');
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  respond([makeClient(1), makeClient(2)], 2, []);
  mockAddEnrollments.mockResolvedValue({ added: 1 });
});

afterEach(() => {
  vi.useRealTimers();
});

// 예전에는 검색창 아래 체크박스 목록으로 탭을 옮겨 가며 골라야 했고, Enter는 첫 후보를
// 그냥 집었다 — 동명이인이면 누가 집혔는지 알 수 없었다. 실적 개별 입력 방식으로 바꿨다.
describe('EnrollmentAddPanel — 이름을 치고 골라 담는다', () => {
  it('이름을 치면 서버 검색 결과가 목록에 뜬다', async () => {
    renderPanel();
    await settle();
    respond([], 0, [makeClient(7, '홍길동')]);

    await type('홍길동');

    expect(mockGetClients).toHaveBeenLastCalledWith(
      { search: '홍길동', status: 'active', page: 1, limit: 20 },
      expect.objectContaining({ signal: expect.anything() }),
    );
    expect(screen.getByRole('option', { name: /홍길동/ })).toBeInTheDocument();
  });

  it('화살표로 고르고 Enter로 담는다 — 탭으로 목록까지 내려가지 않는다', async () => {
    respond([], 0, [makeClient(1, '권민지', '1986-12-15'), makeClient(2, '권민지', '1990-11-11')]);
    renderPanel();
    await type('권민지');

    const input = screen.getByPlaceholderText(SEARCH_INPUT);
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });

    // 둘째 사람이 담겼다.
    expect(screen.getByRole('button', { name: '권민지 선택 해제' })).toBeInTheDocument();
    expect(screen.getByText('(NUM-0002)')).toBeInTheDocument();
    expect(input).toHaveValue('');
  });

  it('동명이인이면 생년월일까지 보여준다 — 나이만으로는 못 가린다', async () => {
    respond([], 0, [makeClient(1, '권민지', '1986-12-15'), makeClient(2, '권민지', '1990-11-11')]);
    renderPanel();
    await type('권민지');

    expect(options()[0]).toHaveTextContent('1986-12-15');
    expect(options()[1]).toHaveTextContent('1990-11-11');
  });

  it('동명이인일 때 Enter만 누르면 담지 않고 고르라고 알린다', async () => {
    respond([], 0, [makeClient(1, '권민지', '1986-12-15'), makeClient(2, '권민지', '1990-11-11')]);
    renderPanel();
    await type('권민지');

    fireEvent.keyDown(screen.getByPlaceholderText(SEARCH_INPUT), { key: 'Enter' });

    // 예전에는 여기서 첫 사람이 조용히 담겼다.
    expect(screen.getByText(/여러 명입니다/)).toBeInTheDocument();
    expect(screen.getByText('추가할 이용자를 선택하세요')).toBeInTheDocument();
  });

  it('찾은 사람이 한 명이면 Enter로 바로 담는다', async () => {
    respond([], 0, [makeClient(3, '김유빈')]);
    renderPanel();
    await type('김유빈');

    fireEvent.keyDown(screen.getByPlaceholderText(SEARCH_INPUT), { key: 'Enter' });

    expect(screen.getByText('1명 선택됨')).toBeInTheDocument();
  });

  it('목록을 눌러서도 담는다', async () => {
    respond([], 0, [makeClient(3, '김유빈')]);
    renderPanel();
    await type('김유빈');

    fireEvent.click(screen.getByRole('option', { name: /김유빈/ }));

    expect(screen.getByText('1명 선택됨')).toBeInTheDocument();
  });

  it('이미 명단에 있는 사람은 이유를 적어 두고 담기지 않는다', async () => {
    const enrolled = makeClient(1, '김유빈');
    respond([], 0, [enrolled]);
    renderPanel({ enrollments: [makeEnrollment(enrolled)] });
    await type('김유빈');

    // 검색 결과에서 지우지 않는다 — "검색 결과가 없습니다"보다 이유가 낫다.
    const row = screen.getByRole('option', { name: /김유빈/ });
    expect(row).toHaveTextContent('이미 명단에 있음');

    fireEvent.click(row);
    expect(screen.getByText('추가할 이용자를 선택하세요')).toBeInTheDocument();
  });

  it('같은 사람을 두 번 담지 않는다', async () => {
    respond([], 0, [makeClient(3, '김유빈')]);
    renderPanel();
    await type('김유빈');
    fireEvent.click(screen.getByRole('option', { name: /김유빈/ }));

    await type('김유빈');
    expect(screen.getByRole('option', { name: /김유빈/ })).toHaveTextContent('담음');
    expect(screen.getByText('1명 선택됨')).toBeInTheDocument();
  });

  it('검색어를 바꿔 목록이 교체돼도 담아 둔 사람은 칩으로 남는다', async () => {
    respond([], 0, [makeClient(1, '강태희')]);
    renderPanel();
    await type('강태희');
    fireEvent.click(screen.getByRole('option', { name: /강태희/ }));

    respond([], 0, [makeClient(9, '공상득')]);
    await type('공상득');

    expect(screen.queryByRole('option', { name: /강태희/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '강태희 선택 해제' })).toBeInTheDocument();
  });

  it('칩을 지우면 선택에서 빠진다', async () => {
    respond([], 0, [makeClient(1, '강태희')]);
    renderPanel();
    await type('강태희');
    fireEvent.click(screen.getByRole('option', { name: /강태희/ }));

    fireEvent.click(screen.getByRole('button', { name: '강태희 선택 해제' }));

    expect(screen.getByText('추가할 이용자를 선택하세요')).toBeInTheDocument();
  });

  it('담은 사람들의 id로 등록하고 onSaved를 부른다', async () => {
    respond([], 0, [makeClient(1, '강태희'), makeClient(2, '공상득')]);
    const { onSaved } = renderPanel();
    await type('ㄱ');
    fireEvent.click(screen.getByRole('option', { name: /강태희/ }));
    await type('ㄱ');
    fireEvent.click(screen.getByRole('option', { name: /공상득/ }));

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '2명 추가' }));
    });

    expect(mockAddEnrollments).toHaveBeenCalledWith({ categoryId: 'cat1', clientIds: ['c1', 'c2'] });
    expect(onSaved).toHaveBeenCalled();
  });
});

// 이름을 모르고 훑어보는 쓰임도 남긴다. 다만 전체를 한 번에 받지는 않는다 —
// 이용자가 수천 명인 기관에서 응답 크기와 렌더 노드 수가 그대로 늘어난다.
describe('EnrollmentAddPanel — 이름을 적지 않았을 때', () => {
    it('명부 첫 페이지(limit 50)만 불러와 보여준다', async () => {
    renderPanel();
    await settle();

    expect(mockGetClients).toHaveBeenCalledWith({ status: 'active', page: 1, limit: 50 });
    // 포커스만으로 50줄이 펼쳐지면 아래 "추가" 버튼을 덮는다 — 펼치는 것은 손으로 한다.
    expect(screen.queryByRole('option')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '명부에서 고르기' }));
    expect(screen.getByRole('option', { name: /이용자1/ })).toBeInTheDocument();
  });

  it('더 보기를 누르면 다음 페이지를 이어 붙인다', async () => {
    mockGetClients.mockResolvedValueOnce(page([makeClient(1)], 2, 1));
    renderPanel();
    await settle();
    fireEvent.click(screen.getByRole('button', { name: '명부에서 고르기' }));

    mockGetClients.mockResolvedValueOnce(page([makeClient(2)], 2, 2));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /더 보기/ }));
    });

    expect(mockGetClients).toHaveBeenLastCalledWith({ status: 'active', page: 2, limit: 50 });
    expect(screen.getByRole('option', { name: /이용자1/ })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /이용자2/ })).toBeInTheDocument();
  });

  it('다 불러왔으면 더 보기를 두지 않는다', async () => {
    renderPanel();
    await settle();
    fireEvent.click(screen.getByRole('button', { name: '명부에서 고르기' }));

    expect(screen.queryByRole('button', { name: /더 보기/ })).not.toBeInTheDocument();
  });
});

// 담은 직후에도 목록이 떠 있으면 하단 "추가" 버튼이 가려져 손이 한 번 더 간다.
describe('EnrollmentAddPanel — 담은 뒤', () => {
    it('목록을 닫아 "추가" 버튼을 가리지 않는다', async () => {
        respond([], 0, [makeClient(3, '김유빈')]);
        renderPanel();
        await type('김유빈');

        fireEvent.click(screen.getByRole('option', { name: /김유빈/ }));

        expect(screen.queryByRole('option')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: '1명 추가' })).toBeEnabled();
    });
});
