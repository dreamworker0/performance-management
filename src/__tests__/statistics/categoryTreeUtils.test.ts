import { describe, it, expect } from 'vitest';
import {
  collectLeaves,
  collectAllLeaves,
  compressCheckedIds,
  describeCategoryIds,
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

// 부서를 전부 체크하면 하위 세부분류 id 수백 개가 주소에 붙어 요청이 길이 한도에서 거절됐다
// ("요청에 실패했습니다" + 데이터 없음). 서버가 상위 분류 id를 하위로 펼쳐 주므로 그것만 보낸다.
describe('compressCheckedIds', () => {
  it('하위가 모두 체크된 분류는 그 분류 id 하나로 줄인다', () => {
    expect(compressCheckedIds(tree, new Set(['L1', 'L2', 'L3']))).toEqual(['R1']);
    expect(compressCheckedIds(tree, new Set(['L1', 'L2']))).toEqual(['M1']);
  });

  it('일부만 체크된 분류는 체크된 세부분류만 보낸다', () => {
    expect(compressCheckedIds(tree, new Set(['L1', 'L3']))).toEqual(['L1', 'L3']);
  });

  it('아무것도 체크하지 않으면 빈 목록', () => {
    expect(compressCheckedIds(tree, new Set())).toEqual([]);
  });

  it('여러 부서를 모두 체크해도 부서 수만큼만 보낸다', () => {
    const many = Array.from({ length: 4 }, (_, d) =>
      node(`D${d}`, false, Array.from({ length: 200 }, (__, i) => node(`D${d}-L${i}`, true))));
    const all = new Set(collectAllLeaves(many).map((n) => n.id));
    expect(compressCheckedIds(many, all)).toEqual(['D0', 'D1', 'D2', 'D3']);
  });
});

describe('describeCategoryIds — 내보내기 버튼·파일 이름에 쓸 범위 이름', () => {
  it('고른 분류 이름을 잇는다', () => {
    expect(describeCategoryIds(tree, ['M1', 'L3'])).toBe('M1, L3');
  });
  it('셋 이상이면 앞의 둘과 나머지 수로 줄인다', () => {
    expect(describeCategoryIds(tree, ['L1', 'L2', 'L3'])).toBe('L1, L2 외 1');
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
