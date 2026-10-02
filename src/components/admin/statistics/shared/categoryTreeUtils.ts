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
 * 체크된 세부분류(leaf) 집합을 서버에 보낼 가장 짧은 id 목록으로 줄인다.
 *
 * 하위 leaf가 모두 체크된 분류는 그 분류 id 하나로 보낸다 — 서버(resolveLeafCategories)가
 * 분류 id를 하위 leaf로 펼친다. leaf id를 전부 주소에 붙이면 부서 몇 개만 체크해도
 * 수백 개가 돼 요청이 길이 한도에서 거절됐다("요청에 실패했습니다").
 */
export function compressCheckedIds(nodes: CategoryTreeItem[], checked: Set<string>): string[] {
  const out: string[] = [];
  const visit = (n: CategoryTreeItem) => {
    if (n.isLeaf) {
      if (checked.has(n.id)) out.push(n.id);
      return;
    }
    const leaves = collectLeaves(n);
    if (leaves.length > 0 && leaves.every((l) => checked.has(l.id))) {
      out.push(n.id);
      return;
    }
    n.children.forEach(visit);
  };
  nodes.forEach(visit);
  return out;
}

/** 고른 분류 id들을 사람이 읽는 이름으로 — 내보내기 버튼 설명·파일 이름에 쓴다. */
export function describeCategoryIds(nodes: CategoryTreeItem[], ids: string[]): string {
  const names: string[] = [];
  const find = (list: CategoryTreeItem[], id: string): CategoryTreeItem | null => {
    for (const n of list) {
      if (n.id === id) return n;
      const hit = find(n.children, id);
      if (hit) return hit;
    }
    return null;
  };
  for (const id of ids) names.push(find(nodes, id)?.name ?? '선택한 사업');
  return names.length > 2 ? `${names.slice(0, 2).join(', ')} 외 ${names.length - 2}` : names.join(', ');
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
