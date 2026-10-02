import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import CategoryRosterTab from '../../components/admin/statistics/CategoryRosterTab';
import type { CategoryTreeItem } from '../../types/category';
import type { CategoryRosterResult, CategoryRosterRow } from '../../lib/api/statistics';

vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}));

const mockGetRoster = vi.fn();
const mockExportRoster = vi.fn();
vi.mock('../../lib/api/statistics', () => ({
  getCategoryRoster: (...a: unknown[]) => mockGetRoster(...a),
  exportCategoryRoster: (...a: unknown[]) => mockExportRoster(...a),
}));

const mockDownload = vi.fn();
vi.mock('../../lib/excelExport', () => ({
  downloadCategoryRosterExcel: (...a: unknown[]) => mockDownload(...a),
}));

function node(id: string, name: string, isLeaf: boolean, children: CategoryTreeItem[] = []): CategoryTreeItem {
  return {
    id, name, isLeaf, children,
    organizationId: 'org1', fiscalYear: 2026, parentId: null, level: 1,
    path: `/${name}`, isActive: true,
    targetCount: null, targetUniquePeople: null, targetTotalPeople: null, isPaid: null,
    assignedUserIds: [], assignedTeamIds: [], instructorUserIds: [], sessionLabels: [],
    extraFieldsDef: null, createdAt: '', updatedAt: '',
  } as CategoryTreeItem;
}

// 상위 사업 하나 아래 세부사업 둘.
const LEAF_A = node('leaf-a', '한글교실', true);
const LEAF_B = node('leaf-b', '서예교실', true);
const TREE = [node('branch', '평생교육', false, [LEAF_A, LEAF_B])];

function row(over: Partial<CategoryRosterRow> = {}): CategoryRosterRow {
  return {
    clientId: 'c1', clientNumber: 'NUM-0001', name: '강태희',
    gender: 'female', birthDate: '1960-05-10', age: 66, phone: '010-1234-5678',
    visits: 3, firstDate: '2026-03-02', lastDate: '2026-04-06',
    categoryNames: ['한글교실'],
    ...over,
  };
}

function result(rows: CategoryRosterRow[], unnamedRecords = 0): CategoryRosterResult {
  return {
    rows,
    uniqueClients: rows.length,
    totalVisits: rows.reduce((s, r) => s + r.visits, 0),
    unnamedRecords,
  };
}

function renderTab() {
  const onToggle = vi.fn();
  render(
    <CategoryRosterTab
      tree={TREE}
      startDate="2026-01-01"
      endDate="2026-12-31"
      expanded={new Set(['branch'])}
      onToggle={onToggle}
    />,
  );
}

/** 트리에서 사업을 고른다. */
function pickCategory(name: string) {
  fireEvent.click(screen.getByText(name));
}

beforeEach(() => {
  vi.clearAllMocks();
  mockGetRoster.mockResolvedValue(result([row()]));
  mockExportRoster.mockResolvedValue(result([row()]));
  mockDownload.mockResolvedValue(true);
});

// 분류별 실적은 "몇 명"까지만 알려준다. 누가 왔는지 보려면 실적 엑셀을 통째로
// 내려받아 손으로 추려야 했다.
describe('CategoryRosterTab', () => {
  it('사업을 고르기 전에는 조회하지 않는다', () => {
    renderTab();

    expect(mockGetRoster).not.toHaveBeenCalled();
    expect(screen.getByText(/왼쪽에서 사업을 고르면/)).toBeInTheDocument();
  });

  it('세부사업을 고르면 그 사업만 조회한다', async () => {
    renderTab();
    pickCategory('한글교실');

    await waitFor(() => expect(mockGetRoster).toHaveBeenCalledWith({
      from: '2026-01-01',
      to: '2026-12-31',
      categoryIds: ['leaf-a'],
    }));
  });

  // 상위 사업 id 하나만 보내고 서버가 그 아래 세부사업으로 펼친다. 세부사업 id를 전부
  // 주소에 붙이면 큰 부서에서 길이 한도에 걸려 "요청에 실패했습니다"가 났다.
  it('상위 사업을 고르면 그 사업 id 하나로 조회한다 — 서버가 아래 세부사업을 전부 본다', async () => {
    renderTab();
    pickCategory('평생교육');

    await waitFor(() => expect(mockGetRoster).toHaveBeenCalledWith({
      from: '2026-01-01',
      to: '2026-12-31',
      categoryIds: ['branch'],
    }));
  });

  it('참여 횟수와 첫·마지막 참여일을 한 줄에 보여준다', async () => {
    renderTab();
    pickCategory('한글교실');

    expect(await screen.findByText('강태희')).toBeInTheDocument();
    expect(screen.getByText('NUM-0001')).toBeInTheDocument();
    expect(screen.getByText('2026-03-02')).toBeInTheDocument();
    expect(screen.getByText('2026-04-06')).toBeInTheDocument();
    // 실인원·연인원을 함께 적는다 — 둘이 다른 수라는 게 이 화면의 요점이다.
    expect(screen.getByText(/실인원/)).toBeInTheDocument();
    expect(screen.getByText(/연인원 3명/)).toBeInTheDocument();
  });

  it('참여 많은 순으로 바꿔 볼 수 있다', async () => {
    mockGetRoster.mockResolvedValue(result([
      row({ clientId: 'c1', name: '강태희', visits: 1 }),
      row({ clientId: 'c2', name: '나재현', visits: 5 }),
    ]));
    renderTab();
    pickCategory('한글교실');
    await screen.findByText('강태희');

    fireEvent.change(screen.getByLabelText('정렬 기준'), { target: { value: 'visits' } });

    const names = screen.getAllByRole('row').slice(1).map((tr) => tr.querySelectorAll('td')[1]!.textContent);
    expect(names).toEqual(['나재현', '강태희']);
  });

  it('이름이 남지 않는 실적이 있으면 숨기지 않고 적는다', async () => {
    mockGetRoster.mockResolvedValue(result([row()], 12));
    renderTab();
    pickCategory('한글교실');

    // 이 수를 숨기면 "명단 1명"과 "실적 13건"이 설명되지 않는다.
    // 단체는 이제 명단에 따로 나오므로 빠지는 것은 집계·직원뿐이다.
    expect(await screen.findByText(/집계·직원 실적 12건/)).toBeInTheDocument();
  });

  // 단체도 실인원(1곳=1)으로 세는데 명단에는 없어, 머리글의 실인원과 명단 수가 맞지 않았다.
  it('참여 단체를 단체마다 한 줄로 따로 보여주고 실인원·연인원에 더한다', async () => {
    mockGetRoster.mockResolvedValue({
      ...result([row()]),
      partnerRows: [
        { partnerId: 'p1', name: '들녘', partnerType: '상가', visits: 2, headCount: 21, firstDate: '2026-10-02', lastDate: '2026-10-06', categoryNames: ['한글교실'] },
      ],
      uniquePartners: 1,
      partnerHeadCount: 21,
    });
    renderTab();
    pickCategory('한글교실');

    expect(await screen.findByText('참여 단체 1곳')).toBeInTheDocument();
    const partnerRow = screen.getByText('들녘').closest('tr')!;
    expect(partnerRow.textContent).toContain('상가');
    expect(partnerRow.textContent).toContain('21');
    // 이용자 1명 + 단체 1곳 = 실인원 2, 연인원 3 + 21 = 24
    expect(screen.getByText(/실인원/).textContent).toMatch(/실인원\s*2명/);
    expect(screen.getByText(/연인원 24명/)).toBeInTheDocument();
  });

  it('이용자가 없어도 단체가 있으면 단체 명단을 보여주고 내보낼 수 있다', async () => {
    mockGetRoster.mockResolvedValue({
      ...result([]),
      partnerRows: [
        { partnerId: 'p1', name: '들녘', partnerType: '상가', visits: 1, headCount: 20, firstDate: '2026-10-06', lastDate: '2026-10-06', categoryNames: ['한글교실'] },
      ],
      uniquePartners: 1,
      partnerHeadCount: 20,
    });
    renderTab();
    pickCategory('한글교실');

    expect(await screen.findByText('들녘')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '명단 엑셀 내보내기' })).toBeEnabled();
  });

  it('참여자가 없으면 그렇다고 알려준다', async () => {
    mockGetRoster.mockResolvedValue(result([]));
    renderTab();
    pickCategory('한글교실');

    expect(await screen.findByText(/이 기간에 참여한 이용자가 없습니다/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '명단 엑셀 내보내기' })).toBeDisabled();
  });
});

// 명단에는 이름·이용자번호가 줄줄이 담긴다. 사유 없이 나가면 나중에 경위를 되짚을 수 없다.
describe('CategoryRosterTab — 내보내기', () => {
  async function openReason() {
    renderTab();
    pickCategory('한글교실');
    await screen.findByText('강태희');
    fireEvent.click(screen.getByRole('button', { name: '명단 엑셀 내보내기' }));
  }

  it('사유를 적기 전에는 내보낼 수 없다', async () => {
    await openReason();

    expect(await screen.findByLabelText('내보내기 사유')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '내보내기' })).toBeDisabled();
    expect(mockExportRoster).not.toHaveBeenCalled();
  });

  it('사유를 적으면 서버에 사유를 보내고 파일을 만든다', async () => {
    await openReason();
    fireEvent.change(await screen.findByLabelText('내보내기 사유'), {
      target: { value: '구청 분기 보고 제출' },
    });
    fireEvent.click(screen.getByRole('button', { name: '내보내기' }));

    // 조회분을 그대로 쓰지 않는다 — 사유는 서버가 받아야 감사 로그에 남는다.
    await waitFor(() => expect(mockExportRoster).toHaveBeenCalledWith({
      from: '2026-01-01',
      to: '2026-12-31',
      categoryIds: ['leaf-a'],
      reason: '구청 분기 보고 제출',
    }));
    await waitFor(() => expect(mockDownload).toHaveBeenCalled());
    expect(mockDownload.mock.calls[0]![1]).toMatchObject({
      categoryLabel: '한글교실',
      from: '2026-01-01',
      to: '2026-12-31',
    });
  });
});

// 명단을 보며 바로 전화하는 쓰임이라 화면에도 늘 보인다(2026-09-16 현장 요청).
// 처음에는 체크박스로 켜게 했는데 켜는 손이 매번 든다고 해서 상시 노출로 바꿨다.
describe('CategoryRosterTab — 연락처', () => {
  it('화면에 바로 보인다 — 켜는 손이 들지 않는다', async () => {
    renderTab();
    pickCategory('한글교실');

    expect(await screen.findByText('010-1234-5678')).toBeInTheDocument();
    expect(screen.queryByLabelText('연락처 보기')).not.toBeInTheDocument();
  });

  it('연락처가 없는 사람은 빈 칸 표시로 둔다', async () => {
    mockGetRoster.mockResolvedValue(result([row({ phone: null })]));
    renderTab();
    pickCategory('한글교실');
    await screen.findByText('강태희');

    // 없는 것과 가려진 것이 같아 보이면 안 된다 — 열은 그대로 있고 값만 '-'다.
    const cells = screen.getAllByRole('row')[1]!.querySelectorAll('td');
    expect(Array.from(cells).some((td) => td.textContent === '-')).toBe(true);
  });

  it('엑셀에도 담긴다 — 사유를 적고 감사 기록이 남는 경로다', async () => {
    renderTab();
    pickCategory('한글교실');
    await screen.findByText('강태희');
    fireEvent.click(screen.getByRole('button', { name: '명단 엑셀 내보내기' }));
    fireEvent.change(await screen.findByLabelText('내보내기 사유'), {
      target: { value: '프로그램 안내 전화' },
    });
    fireEvent.click(screen.getByRole('button', { name: '내보내기' }));

    await waitFor(() => expect(mockDownload).toHaveBeenCalled());
    const rows = mockDownload.mock.calls[0]![0] as Array<{ phone: string | null }>;
    expect(rows[0]!.phone).toBe('010-1234-5678');
  });
});
