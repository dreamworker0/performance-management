import { describe, it, expect } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useCategorySelection } from '../../components/admin/statistics/shared/useCategorySelection';
import type { CategoryTreeItem } from '../../types/category';

function node(id: string, isLeaf: boolean, children: CategoryTreeItem[] = [], assigned: string[] = []): CategoryTreeItem {
  return { id, name: id, isLeaf, children, assignedUserIds: assigned } as unknown as CategoryTreeItem;
}

const L1 = node('L1', true, [], ['u1']);
const L2 = node('L2', true, [], []);
const L3 = node('L3', true, [], ['u1']);
const mid = node('M1', false, [L1, L2]);
const root = node('R1', false, [mid, L3]);
const tree = [root];
const levelLabels = ['대분류', '중분류', '소분류']; // maxLevel = 3

describe('useCategorySelection', () => {
  it('초기 상태: 선택 없음, 기본 깊이는 최하단(leaf별)', () => {
    const { result } = renderHook(() => useCategorySelection({ tree, levelLabels }));
    expect(result.current.checkedIds.size).toBe(0);
    expect(result.current.maxLevel).toBe(3);
    expect(result.current.groupDepth).toBe(3);
    expect(result.current.isLeafLevel).toBe(true);
    expect(result.current.headerCols).toEqual(['대분류', '중분류', '소분류']);
  });

  it('handleCheck로 개별 추가·제거', () => {
    const { result } = renderHook(() => useCategorySelection({ tree, levelLabels }));
    act(() => result.current.handleCheck('L1', true));
    expect(result.current.checkedIds.has('L1')).toBe(true);
    expect(result.current.checkedIdsKey).toBe('L1');
    act(() => result.current.handleCheck('L1', false));
    expect(result.current.checkedIds.has('L1')).toBe(false);
  });

  it('handleCheckSubtree는 해당 노드 하위 leaf만 토글', () => {
    const { result } = renderHook(() => useCategorySelection({ tree, levelLabels }));
    act(() => result.current.handleCheckSubtree(mid, true));
    expect([...result.current.checkedIds].sort()).toEqual(['L1', 'L2']);
  });

  it('handleSelectAll / handleClearAll', () => {
    const { result } = renderHook(() => useCategorySelection({ tree, levelLabels }));
    act(() => result.current.handleSelectAll());
    expect([...result.current.checkedIds].sort()).toEqual(['L1', 'L2', 'L3']);
    act(() => result.current.handleClearAll());
    expect(result.current.checkedIds.size).toBe(0);
  });

  it('onlyMine 토글 시 내 담당 leaf로 채워짐', () => {
    const { result } = renderHook(() => useCategorySelection({ tree, levelLabels, userId: 'u1' }));
    act(() => result.current.setOnlyMine(true));
    expect([...result.current.checkedIds].sort()).toEqual(['L1', 'L3']);
  });

  it('groupDepth를 낮추면 isLeafLevel=false, headerCols 축소', () => {
    const { result } = renderHook(() => useCategorySelection({ tree, levelLabels }));
    act(() => result.current.setGroupDepth(1));
    expect(result.current.isLeafLevel).toBe(false);
    expect(result.current.headerCols).toEqual(['대분류']);
  });
});
