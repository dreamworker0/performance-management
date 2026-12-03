/**
 * 사업 분류 이동 — 옮길 곳 후보 계산과 경로 정렬. API 를 부르지 않는 순수 함수.
 *
 * 서버(api/src/services/categoryMoveService.ts)가 최종 판정을 한다. 여기서는 서버가 막을 것이
 * 뻔한 곳을 미리 빼서 고를 수 있는 곳만 보여 준다.
 */
import type { CategoryNode } from '../types/category';

/**
 * 경로를 단계별로 끊어 앞 단계부터 비교한다. 문자열 통째로 비교하면 '/' 와 띄어쓰기·숫자의
 * 순서가 섞여 같은 상위 항목의 사업이 떨어질 수 있다.
 */
export function comparePathSegments(a: Pick<CategoryNode, 'path'>, b: Pick<CategoryNode, 'path'>): number {
  const as = a.path.split('/').filter(Boolean);
  const bs = b.path.split('/').filter(Boolean);
  const len = Math.min(as.length, bs.length);
  for (let i = 0; i < len; i++) {
    const c = as[i]!.localeCompare(bs[i]!, 'ko', { numeric: true });
    if (c !== 0) return c;
  }
  return as.length - bs.length;
}

export interface MoveTarget {
  /** null 이면 맨 위(1단계) 자리 */
  id: string | null;
  path: string;
  level: number;
}

/**
 * 옮길 곳 후보. 맨 위 자리(id: null)가 있으면 맨 앞에 둔다.
 *
 * 빼는 곳: 사업 단위(leaf) — 실적이 있으면 서버가 막고, 비어 있는 사업 아래로 옮기는 일은 드물어
 * 목록을 단순하게 둔다 / 자기 자신·하위 / 지금 부모 / 단계 수를 넘게 되는 곳 / 같은 이름이 이미 있는 곳.
 */
export function listMoveTargets(flatNodes: CategoryNode[], node: CategoryNode, maxLevel: number): MoveTarget[] {
  const prefix = `${node.path}/`;
  const deepest = flatNodes
    .filter((n) => n.path.startsWith(prefix))
    .reduce((max, n) => Math.max(max, n.level), node.level);
  const subtreeDepth = deepest - node.level; // 하위가 몇 단계 더 있나
  const paths = new Set(flatNodes.map((n) => n.path));
  const fits = (parentLevel: number) => parentLevel + 1 + subtreeDepth <= maxLevel;

  const targets: MoveTarget[] = flatNodes
    .filter((n) =>
      !n.isLeaf &&
      n.id !== node.id &&
      !n.path.startsWith(prefix) &&
      n.id !== node.parentId &&
      fits(n.level) &&
      !paths.has(`${n.path}/${node.name}`),
    )
    .sort(comparePathSegments)
    .map((n) => ({ id: n.id, path: n.path, level: n.level }));

  if (node.parentId !== null && fits(0) && !paths.has(`/${node.name}`)) {
    targets.unshift({ id: null, path: '', level: 0 });
  }
  return targets;
}
