import type { CategoryNode } from '../../types/category';

/** 담당 선택값 — '' 전체 · `user:<uid>` · `team:<id>` · 'unassigned' */
export type OwnerFilter = string;

export const UNASSIGNED_OWNER = 'unassigned';

/** 사업 하나가 이 담당 조건에 걸리는지 */
export function matchesOwner(node: CategoryNode, owner: OwnerFilter): boolean {
  if (!owner) return true;
  if (owner === UNASSIGNED_OWNER) {
    return (
      node.assignedUserIds.length === 0 &&
      node.assignedTeamIds.length === 0 &&
      node.instructorUserIds.length === 0
    );
  }
  if (owner.startsWith('user:')) {
    const uid = owner.slice(5);
    // 개인 담당자와 강사 모두 "그 사람이 맡은 사업"으로 본다.
    return node.assignedUserIds.includes(uid) || node.instructorUserIds.includes(uid);
  }
  if (owner.startsWith('team:')) {
    return node.assignedTeamIds.includes(owner.slice(5));
  }
  return true;
}

/** 사업 경로에서 leaf 이름을 뺀 상위 경로. leaf가 최상위면 빈 문자열. */
export function parentPathOf(node: CategoryNode): string {
  const parts = node.path.split('/').filter(Boolean);
  return parts.slice(0, -1).join(' / ');
}
