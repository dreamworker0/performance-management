import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import NodeEditor from '../../components/admin/NodeEditor';
import type { CategoryNode } from '../../types/category';

vi.mock('react-hot-toast', () => {
  const fn = Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() });
  return { default: fn };
});
vi.mock('../../lib/api/categories', () => ({ updateCategory: vi.fn() }));
vi.mock('../../lib/api/users', () => ({ getUsers: vi.fn().mockResolvedValue([]) }));
vi.mock('../../lib/api/master', () => ({ getMasterItems: vi.fn().mockResolvedValue([]) }));
vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ userData: { role: 'admin', uid: 'admin1' } }),
}));

function makeNode(overrides: Partial<CategoryNode> = {}): CategoryNode {
  return {
    id: 'n1',
    organizationId: 'o1',
    fiscalYear: 2026,
    parentId: null,
    level: 1,
    path: '/한글교실',
    name: '한글교실',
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
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function renderEditor(node: CategoryNode, onMove = vi.fn()) {
  render(
    <NodeEditor
      node={node}
      ancestors={[node]}
      flatNodes={[node]}
      maxLevel={3}
      labelOf={(level) => `${level}단계`}
      onSaved={vi.fn()}
      onClose={vi.fn()}
      onAddChild={vi.fn()}
      onDelete={vi.fn()}
      onMove={onMove}
    />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('NodeEditor — 담당자 미지정 표시', () => {
  it('담당이 없으면 결과가 드러나는 문구로 알려준다', () => {
    renderEditor(makeNode());

    // "미지정(전원 허용)"은 지정 안 해도 괜찮다는 뜻으로 읽혀 오해를 샀다.
    expect(screen.queryByText('미지정 (전원 허용)')).not.toBeInTheDocument();
    expect(screen.getByText('담당자 없음 · 모든 강사 입력 가능')).toBeInTheDocument();
  });

  it('담당이 있으면 인원수를 보여준다', () => {
    renderEditor(makeNode({ assignedUserIds: ['u1'], assignedTeamIds: ['t1', 't2'] }));

    expect(screen.getByText('개인 1명 · 팀 2개')).toBeInTheDocument();
    expect(screen.queryByText('담당자 없음 · 모든 강사 입력 가능')).not.toBeInTheDocument();
  });
});

describe('NodeEditor — 분류 옮기기', () => {
  it('관리자는 「분류 옮기기」로 이동 창을 연다', () => {
    const onMove = vi.fn();
    renderEditor(makeNode(), onMove);

    fireEvent.click(screen.getByRole('button', { name: '분류 옮기기' }));
    expect(onMove).toHaveBeenCalledTimes(1);
  });
});
