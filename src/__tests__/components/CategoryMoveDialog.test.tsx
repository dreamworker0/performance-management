import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import CategoryMoveDialog from '../../components/admin/CategoryMoveDialog';
import type { CategoryNode } from '../../types/category';

const { mockMove, mockToast } = vi.hoisted(() => ({
  mockMove: vi.fn(),
  mockToast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}));
vi.mock('react-hot-toast', () => ({ default: mockToast }));
vi.mock('../../lib/api/categories', () => ({ moveCategory: mockMove }));

function node(id: string, path: string, isLeaf: boolean, parentId: string | null = null): CategoryNode {
  const parts = path.split('/').filter(Boolean);
  return {
    id,
    organizationId: 'o1',
    fiscalYear: 2026,
    parentId,
    level: parts.length,
    path,
    name: parts[parts.length - 1]!,
    isLeaf,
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
  };
}

const NODES = [
  node('d1', '/답십리', false),
  node('d2', '/답십리/공간개방', false, 'd1'),
  node('s1', '/서비스', false),
  node('s2', '/서비스/가정지원', false, 's1'),
  node('s3', '/서비스/가정지원/꿈지원금', true, 's2'),
];

const PREVIEW = {
  dryRun: true,
  category: null,
  fromPath: '/서비스/가정지원/꿈지원금',
  toPath: '/답십리/공간개방/꿈지원금',
  recordCount: 12,
  enrollmentCount: 3,
  movedNodeCount: 1,
  targetWasLeaf: false,
  emptiedParent: { id: 's2', name: '가정지원' },
};

function renderDialog(onMoved = vi.fn(), onClose = vi.fn()) {
  render(
    <CategoryMoveDialog
      node={NODES[4]!}
      flatNodes={NODES}
      maxLevel={4}
      labelOf={(level) => ['', '대분류', '중분류', '소분류', '프로그램'][level] ?? `${level}단계`}
      onClose={onClose}
      onMoved={onMoved}
    />,
  );
  return { onMoved, onClose };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('CategoryMoveDialog', () => {
  it('옮길 곳을 고르면 미리보기로 함께 옮겨질 실적 건수를 먼저 보여 준다', async () => {
    mockMove.mockResolvedValueOnce(PREVIEW);
    renderDialog();

    fireEvent.click(screen.getByRole('button', { name: /답십리 › 공간개방/ }));

    expect(mockMove).toHaveBeenCalledWith('s3', { parentId: 'd2', dryRun: true });
    expect(await screen.findByText(/실적 12건 · 출석부 명단 3명이 함께 옮겨집니다/)).toBeInTheDocument();
    expect(screen.getByText(/이미 출력한 보고서와\s*숫자가 달라질 수 있습니다/)).toBeInTheDocument();
    expect(screen.getByText(/「가정지원」 아래가 비어 사업 단위로 바뀝니다/)).toBeInTheDocument();
  });

  it('「옮기기」를 눌러야 실제로 옮기고, 끝나면 목록을 다시 불러온다', async () => {
    mockMove.mockResolvedValueOnce(PREVIEW).mockResolvedValueOnce({ ...PREVIEW, dryRun: false });
    const { onMoved, onClose } = renderDialog();

    fireEvent.click(screen.getByRole('button', { name: /답십리 › 공간개방/ }));
    fireEvent.click(await screen.findByRole('button', { name: '옮기기' }));

    await waitFor(() => expect(onMoved).toHaveBeenCalledWith('s3'));
    expect(mockMove).toHaveBeenLastCalledWith('s3', { parentId: 'd2' });
    expect(onClose).toHaveBeenCalled();
    expect(mockToast.success).toHaveBeenCalledWith(expect.stringContaining('실적 12건'));
  });

  it('서버가 막으면 이유를 알리고 목록으로 돌아간다', async () => {
    mockMove.mockRejectedValueOnce(new Error('"역량"은(는) 실적이나 출석부 명단이 있는 사업이라 그 아래로 옮길 수 없습니다.'));
    renderDialog();

    fireEvent.click(screen.getByRole('button', { name: /답십리 › 공간개방/ }));

    await waitFor(() => expect(mockToast.error).toHaveBeenCalledWith(expect.stringContaining('역량')));
    expect(screen.getByRole('button', { name: /답십리 › 공간개방/ })).toBeInTheDocument();
  });

  it('지금 부모와 사업 단위는 후보에 없다', () => {
    renderDialog();
    expect(screen.queryByRole('button', { name: /서비스 › 가정지원$/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /맨 위 \(대분류 자리\)/ })).toBeInTheDocument();
  });
});
