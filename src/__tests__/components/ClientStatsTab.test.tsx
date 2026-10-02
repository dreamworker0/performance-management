import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ClientStatsTab from '../../components/admin/statistics/ClientStatsTab';
import type { ClientStatResult } from '../../lib/api/statistics';

vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}));

const mockGetClientStats = vi.fn();
vi.mock('../../lib/api/statistics', () => ({
  getClientStats: (...a: unknown[]) => mockGetClientStats(...a),
}));

// 검색은 useClientSearch가 맡고 그쪽에 테스트가 있다 — 여기서는 고정 결과를 준다.
vi.mock('../../hooks/useClientSearch', () => ({
  useClientSearch: (term: string) => ({
    results: term.trim()
      ? [{ id: 'c-1', name: '권민지', clientNumber: 'GYWD-78BR', status: 'active', closedAt: null, createdAt: '', profile: null }]
      : [],
    searching: false,
  }),
}));

const STATS: ClientStatResult = {
  client: {
    id: 'c-1',
    clientNumber: 'GYWD-78BR',
    name: '권민지',
    status: 'active',
    profile: {
      gender: 'female',
      birthDate: '1986-12-15',
      phone: '010-0000-0000',
      address: '강서구 개화동로 21길 4',
      adminDistrict: { id: 'd1', name: '방화2동' },
      incomeBracket: { id: 'i1', name: '일반' },
    },
  },
  byCategory: [{ categoryId: 'cat-1', name: '무료급식-밑반찬배달', path: '/A/무료급식-밑반찬배달', sessions: 2 }],
  timeline: [
    { date: '2026-09-14', session: 1, categoryId: 'cat-1', categoryName: '무료급식-밑반찬배달', categoryPath: '/A', note: '본인 부재로 경비실 보관' },
    { date: '2026-09-15', session: 1, categoryId: 'cat-1', categoryName: '무료급식-밑반찬배달', categoryPath: '/A', note: null },
  ],
} as ClientStatResult;

async function selectClient() {
  render(<ClientStatsTab startDate="2026-01-01" endDate="2026-12-31" />);
  fireEvent.change(screen.getByPlaceholderText('이름 또는 이용자번호'), { target: { value: '권민지' } });
  fireEvent.click(await screen.findByText('권민지'));
  await screen.findByText('날짜별 참여 프로그램');
}

beforeEach(() => {
  vi.clearAllMocks();
  mockGetClientStats.mockResolvedValue(STATS);
});

describe('ClientStatsTab — 날짜별 참여 프로그램', () => {
  it('실적 입력 때 적은 메모를 사업세부분류 옆에 보여준다', async () => {
    await selectClient();
    expect(screen.getByText('본인 부재로 경비실 보관')).toBeInTheDocument();
  });

  it('열 이름은 실적 입력 화면과 같은 "활동"이다', async () => {
    await selectClient();
    expect(screen.getByRole('columnheader', { name: '활동' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: '메모' })).toBeNull();
  });

  it('메모가 없는 날은 빈 칸 대신 "-"로 둔다', async () => {
    await selectClient();
    const row = screen.getByText('2026-09-15').closest('tr')!;
    expect(row.textContent).toContain('-');
  });

  it('서비스 현황을 인쇄할 수 있다', async () => {
    const print = vi.fn();
    vi.stubGlobal('print', print);
    await selectClient();

    fireEvent.click(screen.getByRole('button', { name: /서비스 현황 인쇄/ }));

    expect(print).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('고른 이용자를 위쪽 화면에 알린다 — 내보내기 범위가 그 사람으로 좁혀진다', async () => {
    const onSelectedClientChange = vi.fn();
    render(
      <ClientStatsTab startDate="2026-01-01" endDate="2026-12-31" onSelectedClientChange={onSelectedClientChange} />,
    );
    fireEvent.change(screen.getByPlaceholderText('이름 또는 이용자번호'), { target: { value: '권민지' } });
    fireEvent.click(await screen.findByText('권민지'));

    await waitFor(() =>
      expect(onSelectedClientChange).toHaveBeenCalledWith({ id: 'c-1', name: '권민지' }),
    );
  });
});

// 한 사람이 여러 사업에 참여하면 세부분류 이름만으로는 어느 사업의 것인지 알 수 없다.
// (실제로 같은 "밑반찬배달"이 두 상위 아래에 있는 기관이 있다.)
const TREE_STATS: ClientStatResult = {
  ...STATS,
  byCategory: [
    { categoryId: 'c1', name: '업사이클링', path: '/장안동팀/어르신 업사이클링 실버그린/업사이클링', sessions: 3 },
    { categoryId: 'c2', name: '밑반찬배달', path: '/장안동팀/재가지원/밑반찬배달', sessions: 3 },
    { categoryId: 'c3', name: '난방서비스(난방비 지원)', path: '/사례관리/위기가구지원/난방서비스(난방비 지원)', sessions: 1 },
  ],
} as ClientStatResult;

// 기본은 세부분류 줄만 — 기관에서는 실제 사업 단위인 세부분류의 횟수만 보면 된다는 요청.
// 단계별로 펼쳐 보는 방식은 "단계별로 보기"로 켤 수 있게 남긴다.
async function showTree() {
  fireEvent.click(screen.getByRole('checkbox', { name: '단계별로 보기' }));
}

function countTable() {
  return screen.getByText('프로그램별 참여 횟수').closest('section')!.querySelector('table')!;
}

describe('ClientStatsTab — 프로그램별 참여 횟수 (기본: 세부분류만)', () => {
  beforeEach(() => {
    mockGetClientStats.mockResolvedValue(TREE_STATS);
  });

  it('상위 분류 줄 없이 세부분류와 횟수만, 같은 사업끼리 모이도록 경로 순으로 보여준다', async () => {
    await selectClient();

    const rows = Array.from(countTable().querySelectorAll('tbody tr')).map((tr) => tr.textContent);
    expect(rows).toEqual(['난방서비스(난방비 지원)1', '업사이클링3', '밑반찬배달3']);
  });
});

describe('ClientStatsTab — 프로그램별 참여 횟수 (단계별로 보기)', () => {
  beforeEach(() => {
    mockGetClientStats.mockResolvedValue(TREE_STATS);
  });

  it('세부분류만이 아니라 상위 분류까지 단계별로 보여준다', async () => {
    await selectClient();
    await showTree();

    expect(screen.getByText('장안동팀')).toBeInTheDocument();
    expect(screen.getByText('어르신 업사이클링 실버그린')).toBeInTheDocument();
    expect(screen.getByText('업사이클링')).toBeInTheDocument();
  });

  it('상위 분류의 횟수는 그 아래 전부를 더한 값이다', async () => {
    await selectClient();
    await showTree();

    const row = screen.getByText('장안동팀').closest('tr')!;
    expect(row.textContent).toContain('6');
  });

  it('각 줄이 몇 단계인지 기관이 정한 이름으로 알려준다', async () => {
    await selectClient();
    await showTree();

    expect(screen.getByText('장안동팀').closest('tr')!.textContent).toContain('대분류');
    expect(screen.getByText('재가지원').closest('tr')!.textContent).toContain('중분류');
    expect(screen.getByText('밑반찬배달').closest('tr')!.textContent).toContain('소분류');
  });
});

// 당사자에게 필요한 서비스 현황만 뽑고 싶다 — 예: 사례관리를 고르면 사례관리 세부분류만 출력.
const FILTER_STATS: ClientStatResult = {
  ...STATS,
  byCategory: [
    { categoryId: 'k1', name: '자원연계', path: '/곁에있기과/사례관리/방화2동사례관리/자원연계', sessions: 2 },
    { categoryId: 'k2', name: '밑반찬배달', path: '/함께걷기과/서비스/무료급식사업/밑반찬배달', sessions: 3 },
    { categoryId: 'k3', name: '피아노', path: '/함께걷기과/서비스/교육문화사업/피아노', sessions: 1 },
  ],
  timeline: [
    { date: '2026-09-01', session: 1, categoryId: 'k1', categoryName: '자원연계', categoryPath: '', note: '후원품 전달' },
    { date: '2026-09-02', session: 1, categoryId: 'k2', categoryName: '밑반찬배달', categoryPath: '', note: null },
    { date: '2026-09-03', session: 1, categoryId: 'k3', categoryName: '피아노', categoryPath: '', note: null },
  ],
} as ClientStatResult;

describe('ClientStatsTab — 출력할 서비스 고르기', () => {
  beforeEach(() => {
    mockGetClientStats.mockResolvedValue(FILTER_STATS);
  });

  function timelineRows() {
    const table = screen.getByText('날짜별 참여 프로그램').closest('section')!.querySelector('table')!;
    return Array.from(table.querySelectorAll('tbody tr')).map((tr) => tr.querySelector('td')!.textContent);
  }

  it('아무것도 고르지 않으면 전부 보여준다', async () => {
    await selectClient();
    expect(countTable().querySelectorAll('tbody tr')).toHaveLength(3);
    expect(timelineRows()).toEqual(['2026-09-01', '2026-09-02', '2026-09-03']);
  });

  it('기본은 두 번째 단계(기능)의 분류를 고를 수 있게 늘어놓는다', async () => {
    await selectClient();
    expect(screen.getByRole('checkbox', { name: /^사례관리 / })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /^서비스 / })).toBeInTheDocument();
  });

  it('사례관리를 고르면 두 표 모두 사례관리 아래 기록만 남는다', async () => {
    await selectClient();
    fireEvent.click(screen.getByRole('checkbox', { name: /^사례관리 / }));

    expect(Array.from(countTable().querySelectorAll('tbody tr')).map((tr) => tr.textContent)).toEqual(['자원연계2']);
    expect(timelineRows()).toEqual(['2026-09-01']);
  });

  it('여러 분류를 함께 고를 수 있고, 단계를 바꿔 더 좁게 고를 수도 있다', async () => {
    await selectClient();
    fireEvent.change(screen.getByLabelText('고를 분류 단계'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /^무료급식사업 / }));
    fireEvent.click(screen.getByRole('checkbox', { name: /^방화2동사례관리 / }));

    expect(timelineRows()).toEqual(['2026-09-01', '2026-09-02']);
  });

  it('고른 범위를 인쇄물에 적는다 — 종이만 봐서는 일부만 뽑은 것인지 알 수 없다', async () => {
    await selectClient();
    fireEvent.click(screen.getByRole('checkbox', { name: /^사례관리 / }));
    expect(screen.getByText(/출력 범위: 사례관리/)).toBeInTheDocument();
  });
});
