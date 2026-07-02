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

  // 회귀: "내 담당 사업만" 상태에서 항목 하나를 수동 해제하면
  // onlyMine이 풀리면서 나머지 선택까지 전부 사라지던 버그.
  it('onlyMine 상태에서 항목 하나 수동 해제 시 나머지 선택은 유지된다', () => {
    const { result } = renderHook(() => useCategorySelection({ tree, levelLabels, userId: 'u1' }));
    act(() => result.current.setOnlyMine(true));
    expect([...result.current.checkedIds].sort()).toEqual(['L1', 'L3']);

    act(() => result.current.handleCheck('L1', false));
    expect(result.current.onlyMine).toBe(false);
    expect([...result.current.checkedIds].sort()).toEqual(['L3']);
  });

  // 회귀: onlyMine=false 상태에서 트리가 재로딩(연도 변경 등)돼
  // myLeafIds 참조가 바뀌어도 수동 선택은 지워지면 안 된다.
  it('수동 선택 후 트리가 갱신돼도 선택이 유지된다', () => {
    const { result, rerender } = renderHook(
      ({ t }) => useCategorySelection({ tree: t, levelLabels, userId: 'u1' }),
      { initialProps: { t: tree } },
    );
    act(() => result.current.handleCheck('L2', true));
    expect([...result.current.checkedIds]).toEqual(['L2']);

    // 동일 내용·새 참조의 트리로 재렌더 → myLeafIds useMemo 재계산 유발
    const tree2 = [node('R1', false, [node('M1', false, [L1, L2]), L3])];
    rerender({ t: tree2 });
    expect([...result.current.checkedIds]).toEqual(['L2']);
  });
});
