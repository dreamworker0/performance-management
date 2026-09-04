/**
 * CategoryTreeManager 특성화 테스트 (characterization test)
 *
 * 이 화면은 700줄짜리 단일 함수였고 테스트가 하나도 없었다. 훅 분리와 하위
 * 컴포넌트 추출을 하기 전에 "지금 무엇이 보이고 어떻게 반응하는지"를 먼저 고정한다.
 * 옳은 동작을 규정하는 것이 아니라 현재 동작을 붙잡아 두는 것이 목적이다 —
 * 리팩토링 전후로 똑같이 통과해야 한다.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { CategoryNode } from '../../types/category';

vi.mock('../../hooks/useFiscalYear', () => ({
  useFiscalYear: () => ({
    year: 2026,
    setYear: vi.fn(),
    currentYear: 2026,
    availableYears: [2027, 2026, 2025],
  }),
}));

const mockGetCategories = vi.fn();
const mockBulkDelete = vi.fn();
vi.mock('../../lib/api/categories', () => ({
  getCategories: (...args: unknown[]) => mockGetCategories(...args),
  createCategory: vi.fn().mockResolvedValue({}),
  updateCategory: vi.fn().mockResolvedValue({}),
  deleteCategory: vi.fn().mockResolvedValue({}),
  bulkDeleteCategories: (...args: unknown[]) => mockBulkDelete(...args),
  bulkUpdateCategories: vi.fn().mockResolvedValue({ updatedCount: 0 }),
  bulkCreateCategories: vi.fn().mockResolvedValue({}),
  getCategoryYearPolicies: vi.fn().mockResolvedValue([]),
  getCategoryYears: vi.fn().mockResolvedValue([2026]),
}));

vi.mock('../../lib/api/users', () => ({
  getOrgMembers: vi.fn().mockResolvedValue([]),
  getUsers: vi.fn().mockResolvedValue([]),
}));
vi.mock('../../lib/api/master', () => ({
  getMasterItems: vi.fn().mockResolvedValue([]),
}));

vi.mock('react-hot-toast', () => {
  const fn = Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() });
  return { default: fn };
});

const mockConfirm = vi.fn().mockResolvedValue(true);
vi.mock('../../hooks/useConfirm', () => ({
  useConfirm: () => ({ confirm: mockConfirm }),
}));

vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ userData: { id: 'u1', role: 'admin', teamId: 't1' } }),
}));

vi.mock('xlsx', () => ({
  utils: { aoa_to_sheet: vi.fn(() => ({})), book_new: vi.fn(() => ({})), book_append_sheet: vi.fn() },
  writeFile: vi.fn(),
}));

import CategoryTreeManager from '../../components/admin/CategoryTreeManager';

function node(over: Partial<CategoryNode>): CategoryNode {
  return {
    id: 'x',
    organizationId: 'org-1',
    name: 'x',
    path: '/x',
    level: 1,
    isLeaf: false,
    isActive: true,
    isPaid: null,
    parentId: null,
    fiscalYear: 2026,
    assignedUserIds: [],
    assignedTeamIds: [],
    instructorUserIds: [],
    sessionLabels: [],
    extraFieldsDef: null,
    targetCount: null,
    targetUniquePeople: null,
    targetTotalPeople: null,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
    ...over,
  } as CategoryNode;
}

const CATEGORIES: CategoryNode[] = [
  node({ id: 'c1', name: '교육사업', path: '/교육사업', level: 1, isLeaf: false }),
  node({ id: 'c2', name: '한글교실', path: '/교육사업/한글교실', level: 2, isLeaf: true, parentId: 'c1', assignedUserIds: ['u1'] }),
  node({ id: 'c3', name: '영어교실', path: '/교육사업/영어교실', level: 2, isLeaf: true, parentId: 'c1' }),
];

beforeEach(() => {
  vi.clearAllMocks();
  mockGetCategories.mockResolvedValue(CATEGORIES);
  mockConfirm.mockResolvedValue(true);
});

// 행마다 이름이 두 번 나온다(단계 경로 칸 + 이름 칸). 행 단위로 고유한 것은
// 선택 체크박스의 aria-label뿐이라 목록 존재 확인은 그것으로 한다.
const rowCheckbox = (name: string) => screen.queryByLabelText(`${name} 선택`);

async function renderManager() {
  render(<CategoryTreeManager />);
  await waitFor(() => expect(rowCheckbox('한글교실')).toBeInTheDocument());
}

describe('CategoryTreeManager 특성화', () => {
  it('leaf 사업 목록과 전체 개수 뱃지를 보여준다', async () => {
    await renderManager();

    expect(rowCheckbox('한글교실')).toBeInTheDocument();
    expect(rowCheckbox('영어교실')).toBeInTheDocument();
    // 헤더 뱃지 — 전체 탭에서는 leaf 총개수 (텍스트가 여러 노드로 쪼개져 있다)
    expect(
      screen.getAllByText((_, el) => el?.textContent === '사업 단위: 2개').length,
    ).toBeGreaterThan(0);
  });

  it('검색어를 넣으면 목록이 좁혀진다', async () => {
    await renderManager();

    fireEvent.change(screen.getByPlaceholderText('사업명으로 검색'), { target: { value: '한글' } });

    expect(rowCheckbox('한글교실')).toBeInTheDocument();
    expect(rowCheckbox('영어교실')).toBeNull();
  });

  it('"내 담당 · 우리 팀" 탭은 명시 배정된 사업만 남긴다', async () => {
    await renderManager();

    fireEvent.click(screen.getByRole('button', { name: '내 담당 · 우리 팀' }));

    // c2만 assignedUserIds에 내 uid가 있다
    expect(rowCheckbox('한글교실')).toBeInTheDocument();
    expect(rowCheckbox('영어교실')).toBeNull();
  });

  it('"담당 없음" 탭은 안내 문구와 담당 미지정 사업을 보여준다', async () => {
    await renderManager();

    fireEvent.click(screen.getByRole('button', { name: /담당 없음/ }));

    expect(screen.getByText(/모든 강사가 입력 가능/)).toBeInTheDocument();
    expect(rowCheckbox('영어교실')).toBeInTheDocument();
    expect(rowCheckbox('한글교실')).toBeNull();
  });

  it('관리자는 항목을 선택하면 선택 액션 바가 뜨고, 선택 삭제가 확인을 거쳐 호출된다', async () => {
    mockBulkDelete.mockResolvedValue({ deletedCount: 1, skippedCount: 0, deleted: ['c2'], skipped: [] });
    await renderManager();

    fireEvent.click(rowCheckbox('한글교실')!);

    expect(screen.getByText('1개 사업 선택됨')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /선택 삭제/ }));

    await waitFor(() => expect(mockConfirm).toHaveBeenCalled());
    await waitFor(() => expect(mockBulkDelete).toHaveBeenCalled());
  });

  it('일괄 삭제 결과에 건너뛴 항목이 있으면 사유와 함께 결과 창을 띄운다', async () => {
    mockBulkDelete.mockResolvedValue({
      deletedCount: 0,
      skippedCount: 1,
      deleted: [],
      skipped: [{ id: 'c2', name: '한글교실', reason: '실적이 있습니다' }],
    });
    await renderManager();

    fireEvent.click(rowCheckbox('한글교실')!);
    fireEvent.click(screen.getByRole('button', { name: /선택 삭제/ }));

    const result = await screen.findByText('일괄 삭제 결과');
    expect(result).toBeInTheDocument();
    expect(screen.getByText('실적이 있습니다')).toBeInTheDocument();
  });

  it('일괄 업로드 창을 열면 엑셀 안내와 파일 선택이 보인다', async () => {
    await renderManager();

    fireEvent.click(screen.getByRole('button', { name: /일괄 업로드/ }));

    const dialog = await screen.findByText(/사업 일괄 업로드/);
    expect(dialog).toBeInTheDocument();
    expect(screen.getByText(/클릭하여 엑셀 파일 선택/)).toBeInTheDocument();
  });

  it('목록 조회가 실패하면 빈 목록이 아니라 실패 사유를 남긴다', async () => {
    mockGetCategories.mockRejectedValue(new Error('네트워크 오류'));
    render(<CategoryTreeManager />);

    const state = await screen.findByText(/불러오지 못했습니다|네트워크 오류/);
    expect(state).toBeInTheDocument();
  });

  it('사업을 클릭하면 우측 상세 패널이 그 사업으로 바뀐다', async () => {
    await renderManager();

    const before = screen.getAllByText('한글교실').length;
    fireEvent.click(screen.getAllByText('한글교실')[0]!);

    // 우측 상세 패널이 열리면서 이름이 한 번 더 등장한다
    await waitFor(() => {
      expect(screen.getAllByText('한글교실').length).toBeGreaterThan(before);
    });
  });

  it('전체 선택 체크박스는 화면에 보이는 항목만 선택한다', async () => {
    await renderManager();

    fireEvent.change(screen.getByPlaceholderText('사업명으로 검색'), { target: { value: '한글' } });
    const [selectAll] = screen.getAllByRole('checkbox');
    fireEvent.click(selectAll!);

    // 검색으로 걸러진 영어교실은 선택되지 않는다
    expect(screen.getByText('1개 사업 선택됨')).toBeInTheDocument();
  });
});
