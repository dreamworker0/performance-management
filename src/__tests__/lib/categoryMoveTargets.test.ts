import { describe, it, expect } from 'vitest';
import { comparePathSegments, listMoveTargets } from '../../lib/categoryMoveTargets';
import type { CategoryNode } from '../../types/category';

function node(id: string, path: string, isLeaf: boolean, parentId: string | null = null): CategoryNode {
  const parts = path.split('/').filter(Boolean);
  return {
    id,
    organizationId: 'org-1',
    name: parts[parts.length - 1]!,
    path,
    level: parts.length,
    isLeaf,
    isActive: true,
    isPaid: null,
    parentId,
    fiscalYear: 2026,
    assignedUserIds: [],
    assignedTeamIds: [],
    instructorUserIds: [],
    sessionLabels: [],
    extraFieldsDef: null,
    targetCount: null,
    targetUniquePeople: null,
    targetTotalPeople: null,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
  };
}

const NODES: CategoryNode[] = [
  node('d1', '/답십리', false),
  node('d2', '/답십리/공간개방', false, 'd1'),
  node('d3', '/답십리/공간개방/문화행사', false, 'd2'),
  node('s1', '/서비스', false),
  node('s2', '/서비스/가정지원', false, 's1'),
  node('s3', '/서비스/가정지원/꿈지원금', true, 's2'),
  node('t1', '/총무', false),
  node('t2', '/총무/꿈지원금', false, 't1'),
  node('t3', '/총무/역량', true, 't1'),
];

const ids = (targets: ReturnType<typeof listMoveTargets>) => targets.map((t) => t.id);

describe('listMoveTargets — 분류 옮길 곳 후보', () => {
  it('사업 단위가 아닌 상위 항목만, 경로 순으로 보여 준다', () => {
    const targets = listMoveTargets(NODES, NODES[5]!, 4);
    // 지금 부모(s2)·사업 단위(s3, t3)는 빠진다. 아래에 같은 이름(꿈지원금)이 이미 있는 t1 도 빠진다.
    expect(ids(targets)).toEqual([null, 'd1', 'd2', 'd3', 's1', 't2']);
  });

  it('맨 위 자리는 null 로, 이미 맨 위에 있으면 빠진다', () => {
    expect(ids(listMoveTargets(NODES, NODES[0]!, 4))).not.toContain(null);
  });

  it('자기 자신과 자기 하위로는 옮길 수 없다', () => {
    const targets = ids(listMoveTargets(NODES, NODES[3]!, 4)); // s1(서비스) 이동
    expect(targets).not.toContain('s1');
    expect(targets).not.toContain('s2');
  });

  it('하위까지 포함해 단계 수를 넘게 되는 곳은 빠진다', () => {
    // s2(2단계, 하위 3단계)는 3단계 구성이면 1단계 항목 아래(→2·3단계)만 된다.
    const targets = ids(listMoveTargets(NODES, NODES[4]!, 3));
    expect(targets).toEqual([null, 'd1', 't1']);
  });
});

describe('comparePathSegments', () => {
  it('단계 깊이와 상관없이 앞 단계부터 비교한다', () => {
    const sorted = [
      node('a', '/총무/가', true),
      node('b', '/답십리/나/다', true),
      node('c', '/답십리/나', false),
    ].sort(comparePathSegments);
    expect(sorted.map((n) => n.id)).toEqual(['c', 'b', 'a']);
  });
});
