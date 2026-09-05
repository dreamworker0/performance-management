import type { CategoryTreeItem } from '../../../../types/category';

/** 재귀적으로 하위 leaf 노드만 수집 */
export function collectLeaves(node: CategoryTreeItem): CategoryTreeItem[] {
  if (node.isLeaf) return [node];
  return node.children.flatMap((c) => collectLeaves(c));
}

/** 트리 배열 전체에서 leaf 노드만 수집 */
export function collectAllLeaves(nodes: CategoryTreeItem[]): CategoryTreeItem[] {
  return nodes.flatMap((n) => collectLeaves(n));
}

/**
 * 집계 그룹 키: path를 앞에서 depth개 단계로 묶는다.
 * 가장 깊은 단계(isLeafLevel)는 그룹핑 없이 path(leaf)별로 본다.
 *
 * 정본은 shared/categoryGroupKey.ts — **서버도 같은 기준으로 묶는다.**
 * 실인원은 합이 아니라 합집합이라 서버가 계산해야 하고(2026-09-06 중복 집계 수정),
 * 두 기준이 갈라지면 화면의 행과 서버의 행이 조용히 어긋난다.
 */
export { categoryGroupKey as getGroupKey } from '../../../../../shared/categoryGroupKey';
