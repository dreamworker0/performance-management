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
 * CategoryStatsTab·AgeStatsTab이 공유한다.
 */
export function getGroupKey(path: string, depth: number, isLeafLevel: boolean): string {
  if (isLeafLevel) return path;
  const parts = path.split('/').filter(Boolean);
  if (parts.length === 0) return '기타';
  return parts.slice(0, depth).join(' > ') || '기타';
}
