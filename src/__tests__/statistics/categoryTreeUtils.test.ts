import { describe, it, expect } from 'vitest';
import {
  collectLeaves,
  collectAllLeaves,
  getGroupKey,
} from '../../components/admin/statistics/shared/categoryTreeUtils';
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

describe('collectLeaves / collectAllLeaves', () => {
  it('중간 노드의 하위 leaf만 재귀 수집', () => {
    expect(collectLeaves(mid).map((n) => n.id)).toEqual(['L1', 'L2']);
    expect(collectLeaves(root).map((n) => n.id)).toEqual(['L1', 'L2', 'L3']);
  });
  it('leaf 자신은 자기 자신을 반환', () => {
    expect(collectLeaves(L1).map((n) => n.id)).toEqual(['L1']);
  });
  it('트리 배열 전체 leaf 수집', () => {
    expect(collectAllLeaves(tree).map((n) => n.id)).toEqual(['L1', 'L2', 'L3']);
  });
});

describe('getGroupKey', () => {
  it('isLeafLevel이면 path를 그대로 반환', () => {
    expect(getGroupKey('교육/평생교육/한글교실', 3, true)).toBe('교육/평생교육/한글교실');
  });
  it('depth개 단계로 묶어 " > "로 연결', () => {
    expect(getGroupKey('교육/평생교육/한글교실', 1, false)).toBe('교육');
    expect(getGroupKey('교육/평생교육/한글교실', 2, false)).toBe('교육 > 평생교육');
  });
  it('빈 path는 "기타"', () => {
    expect(getGroupKey('', 2, false)).toBe('기타');
    expect(getGroupKey('///', 2, false)).toBe('기타');
  });
});
