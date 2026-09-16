import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import CategoryCascadePicker from '../../components/admin/CategoryCascadePicker';
import { matchesOwner, parentPathOf } from '../../components/admin/categoryCascadeFilter';
import type { CategoryNode } from '../../types/category';

function leaf(over: Partial<CategoryNode> & { id: string; name: string; path: string }): CategoryNode {
  return {
    organizationId: 'org1',
    fiscalYear: 2026,
    parentId: null,
    level: 3,
    isLeaf: true,
    isActive: true,
    targetCount: null,
    targetUniquePeople: null,
    targetTotalPeople: null,
    isPaid: null,
    assignedUserIds: [],
    assignedTeamIds: [],
    instructorUserIds: [],
    sessionLabels: [],
    extraFieldsDef: null,
    createdAt: '',
    updatedAt: '',
    ...over,
  };
}

// 팀 담당으로 지정된 사업까지 전부 한 목록에 나오던 화면을 상정한다.
const CATEGORIES: CategoryNode[] = [
  leaf({
    id: 'c1',
    name: '평가회',
    path: '/답십리전농동팀/1인가구 커뮤니티/평가회',
    assignedUserIds: ['u-jeong'],
    assignedTeamIds: ['t-dap'],
  }),
  leaf({
    id: 'c2',
    name: '지역사회 기여활동',
    path: '/답십리전농동팀/1인가구 커뮤니티/지역사회 기여활동',
    assignedUserIds: ['u-jeong'],
    assignedTeamIds: ['t-dap'],
  }),
  leaf({
    id: 'c3',
    name: '주민공개강좌',
    path: '/답십리전농동팀/공간개방사업/주민공개강좌',
    assignedUserIds: ['u-kim'],
    assignedTeamIds: ['t-dap'],
  }),
  leaf({
    id: 'c4',
    name: '기초반',
    path: '/교육팀/컴퓨터교실/기초반',
    instructorUserIds: ['u-han'],
  }),
  leaf({ id: 'c5', name: '장안동사업', path: '/장안동사업' }),
];

const MEMBERS = [
  { id: 'u-jeong', name: '정이빈', role: 'instructor' as const, teamId: 't-dap' },
  { id: 'u-kim', name: '김효진', role: 'employee' as const, teamId: 't-dap' },
  { id: 'u-han', name: '한구희', role: 'instructor' as const, teamId: null },
];

const TEAMS = [{ id: 't-dap', name: '답십리/전농동팀' }] as never;

describe('matchesOwner', () => {
  it('개인 담당자로 걸러낸다', () => {
    expect(matchesOwner(CATEGORIES[0]!, 'user:u-jeong')).toBe(true);
    expect(matchesOwner(CATEGORIES[2]!, 'user:u-jeong')).toBe(false);
  });

  it('강사로 지정된 사업도 그 사람이 맡은 사업으로 본다', () => {
    expect(matchesOwner(CATEGORIES[3]!, 'user:u-han')).toBe(true);
  });

  it('팀으로도 걸러낸다', () => {
    expect(matchesOwner(CATEGORIES[0]!, 'team:t-dap')).toBe(true);
    expect(matchesOwner(CATEGORIES[3]!, 'team:t-dap')).toBe(false);
  });

  it('담당 없음은 개인·팀·강사가 모두 비어 있는 사업만', () => {
    expect(matchesOwner(CATEGORIES[4]!, 'unassigned')).toBe(true);
    expect(matchesOwner(CATEGORIES[0]!, 'unassigned')).toBe(false);
  });

  it('빈 값이면 전부 통과한다', () => {
    expect(CATEGORIES.every((c) => matchesOwner(c, ''))).toBe(true);
  });
});

describe('parentPathOf', () => {
  it('leaf 이름을 뺀 상위 경로를 준다', () => {
    expect(parentPathOf(CATEGORIES[0]!)).toBe('답십리전농동팀 / 1인가구 커뮤니티');
  });

  it('최상위 leaf는 상위 경로가 없다', () => {
    expect(parentPathOf(CATEGORIES[4]!)).toBe('');
  });
});

describe('CategoryCascadePicker', () => {
  const onOwnerChange = vi.fn();
  const onParentPathChange = vi.fn();
  const onCategoryChange = vi.fn();

  beforeEach(() => {
    onOwnerChange.mockClear();
    onParentPathChange.mockClear();
    onCategoryChange.mockClear();
  });

  function renderPicker(over: { owner?: string; parentPath?: string; categoryId?: string } = {}) {
    return render(
      <CategoryCascadePicker
        categories={CATEGORIES}
        members={MEMBERS}
        teams={TEAMS}
        owner={over.owner ?? ''}
        onOwnerChange={onOwnerChange}
        parentPath={over.parentPath ?? ''}
        onParentPathChange={onParentPathChange}
        categoryId={over.categoryId ?? ''}
        onCategoryChange={onCategoryChange}
      />,
    );
  }

  it('담당 선택지에 사업을 맡은 직원·팀·미지정이 모두 뜬다', () => {
    renderPicker();
    fireEvent.click(screen.getByLabelText('담당 선택'));

    const labels = screen.getAllByRole('option').map((o) => o.textContent);
    expect(labels.some((l) => l?.includes('정이빈'))).toBe(true);
    expect(labels.some((l) => l?.includes('김효진'))).toBe(true);
    expect(labels.some((l) => l?.includes('한구희'))).toBe(true);
    expect(labels.some((l) => l?.includes('답십리/전농동팀'))).toBe(true);
    expect(labels.some((l) => l?.includes('담당 없음'))).toBe(true);
  });

  it('담당을 고르면 세부 프로그램이 그 담당 것만 남는다', () => {
    renderPicker({ owner: 'user:u-jeong' });
    fireEvent.click(screen.getByLabelText('세부 프로그램 선택'));

    const labels = screen.getAllByRole('option').map((o) => o.textContent);
    expect(labels).toHaveLength(2);
    expect(labels.some((l) => l?.includes('평가회'))).toBe(true);
    expect(labels.some((l) => l?.includes('지역사회 기여활동'))).toBe(true);
    expect(labels.some((l) => l?.includes('주민공개강좌'))).toBe(false);
  });

  it('상위 사업까지 고르면 그 아래 세부 프로그램만 남는다', () => {
    renderPicker({ owner: 'team:t-dap', parentPath: '답십리전농동팀 / 공간개방사업' });
    fireEvent.click(screen.getByLabelText('세부 프로그램 선택'));

    const labels = screen.getAllByRole('option').map((o) => o.textContent);
    expect(labels).toHaveLength(1);
    expect(labels[0]).toContain('주민공개강좌');
  });

  it('상위 사업 선택지도 담당에 맞춰 좁혀진다', () => {
    renderPicker({ owner: 'user:u-jeong' });
    fireEvent.click(screen.getByLabelText('상위 사업 선택'));

    const labels = screen.getAllByRole('option').map((o) => o.textContent);
    // '전체 사업' + 1인가구 커뮤니티 하나뿐
    expect(labels).toEqual(['전체 사업', '답십리전농동팀 / 1인가구 커뮤니티']);
  });

  it('후보가 하나로 좁혀지면 세부 프로그램을 자동으로 고른다', () => {
    renderPicker({ owner: 'user:u-han' });
    expect(onCategoryChange).toHaveBeenCalledWith('c4');
  });

  it('여러 개면 자동 선택하지 않는다 — 남의 사업 명단을 보고 있게 된다', () => {
    renderPicker({ owner: '' });
    expect(onCategoryChange).toHaveBeenCalledWith('');
  });

  it('담당을 바꿔 지금 고른 사업이 목록에서 빠지면 선택을 비운다', () => {
    // c3(주민공개강좌)는 김효진 담당 — 정이빈으로 좁히면 남지 않는다
    renderPicker({ owner: 'user:u-jeong', categoryId: 'c3' });
    expect(onCategoryChange).toHaveBeenCalledWith('');
  });

  it('고른 사업이 여전히 목록에 있으면 건드리지 않는다', () => {
    renderPicker({ owner: 'user:u-jeong', categoryId: 'c1' });
    expect(onCategoryChange).not.toHaveBeenCalled();
  });
});

// 출석부 관리는 가운데 "사업" 단계를 쓰지 않는다 — 세부 프로그램이 이름으로 바로 검색된다.
describe('CategoryCascadePicker — showParent=false', () => {
  const onOwnerChange = vi.fn();
  const onParentPathChange = vi.fn();
  const onCategoryChange = vi.fn();

  beforeEach(() => vi.clearAllMocks());

  function renderWithoutParent(parentPath = '') {
    return render(
      <CategoryCascadePicker
        categories={CATEGORIES}
        members={MEMBERS}
        teams={TEAMS}
        owner=""
        onOwnerChange={onOwnerChange}
        parentPath={parentPath}
        onParentPathChange={onParentPathChange}
        categoryId=""
        onCategoryChange={onCategoryChange}
        showParent={false}
      />,
    );
  }

  it('사업 선택 칸이 없다', () => {
    renderWithoutParent();
    expect(screen.queryByLabelText('상위 사업 선택')).toBeNull();
    expect(screen.getByLabelText('담당 선택')).toBeInTheDocument();
    expect(screen.getByLabelText('세부 프로그램 선택')).toBeInTheDocument();
  });

  it('걸려 있던 상위 사업 필터는 푼다 — 숨기면 풀 수단이 없다', () => {
    renderWithoutParent('/A/B');
    expect(onParentPathChange).toHaveBeenCalledWith('');
  });
});
