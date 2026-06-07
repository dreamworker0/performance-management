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
