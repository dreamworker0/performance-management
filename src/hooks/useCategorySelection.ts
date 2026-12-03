/**
 * useCategorySelection — 사업 트리 화면의 선택·검색 상태
 *
 * API를 부르지 않는다. 조회 결과(useCategoryData)를 받아 "지금 무엇이 선택돼 있고
 * 무엇이 보이는가"만 계산한다. 연도가 바뀌면 선택을 비운다 — 지난 연도의 id를
 * 들고 있으면 상세 패널이 빈 채로 남는다.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CategoryNode, CategoryTreeItem } from '../types/category';
import { matchesSearch } from '../lib/searchMatch';
import { comparePathSegments } from '../lib/categoryMoveTargets';

interface Params {
  year: number;
  flatNodes: CategoryNode[];
  tree: CategoryTreeItem[];
  nodeIdByPath: Map<string, string>;
}

export interface UseCategorySelectionResult {
  selectedId: string | null;
  setSelectedId: (id: string | null) => void;
  search: string;
  setSearch: (s: string) => void;
  filteredLeafs: CategoryNode[];
  selectedNode: CategoryTreeItem | null;
  selectedAncestors: CategoryNode[];
  /** 일괄 삭제·수정 대상 다중 선택 */
  selectedForDelete: Set<string>;
  toggleDeleteSelect: (id: string) => void;
  setDeleteSelection: (ids: string[]) => void;
  clearDeleteSelection: () => void;
  /** 일괄 삭제가 성공한 id를 선택에서 빼낸다 */
  removeFromDeleteSelection: (ids: string[]) => void;
}

// 트리에서 노드 찾기 (의존성 경고 및 성능 저하 방지를 위해 파일 스코프로 격리)
function findInTree(items: CategoryTreeItem[], id: string): CategoryTreeItem | null {
  for (const n of items) {
    if (n.id === id) return n;
    const found = findInTree(n.children, id);
    if (found) return found;
  }
  return null;
}

export function useCategorySelection({ year, flatNodes, tree, nodeIdByPath }: Params): UseCategorySelectionResult {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [selectedForDelete, setSelectedForDelete] = useState<Set<string>>(new Set());

  // 연도가 바뀌면 이전 연도의 선택을 들고 있지 않는다.
  useEffect(() => {
    setSelectedId(null);
    setSelectedForDelete(new Set());
  }, [year]);

  const filteredLeafs = useMemo<CategoryNode[]>(() => {
    // 서버는 단계 깊이 → 경로 순으로 보낸다. 그대로 쓰면 3단계에서 끝나는 사업이 먼저 다 나오고
    // 4단계 사업이 그 뒤에 다시 대분류 순으로 나와 같은 대분류가 두 번 나뉘어 보인다
    // (장안종합사회복지관 2026-12). 단계 깊이와 상관없이 대분류 → 중분류 → … 순으로 다시 정렬한다.
    const leafs = flatNodes.filter((n) => n.isLeaf).sort(comparePathSegments);
    // 띄어쓰기와 상관없이 찾는다 — 모든 메뉴 검색이 같은 규칙(lib/searchMatch.ts)을 쓴다
    return leafs.filter((n) => matchesSearch(search, n.name, n.path));
  }, [flatNodes, search]);

  const selectedNode = useMemo(() => (selectedId ? findInTree(tree, selectedId) : null), [tree, selectedId]);

  const selectedAncestors = useMemo<CategoryNode[]>(() => {
    if (!selectedNode) return [];
    const parts = selectedNode.path.split('/').filter(Boolean);
    const list: CategoryNode[] = [];
    for (let i = 0; i < parts.length; i++) {
      const p = '/' + parts.slice(0, i + 1).join('/');
      const id = nodeIdByPath.get(p);
      if (!id) continue;
      const n = flatNodes.find((f) => f.id === id);
      if (n) list.push(n);
    }
    return list;
  }, [selectedNode, nodeIdByPath, flatNodes]);

  const toggleDeleteSelect = useCallback((id: string) => {
    setSelectedForDelete((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const setDeleteSelection = useCallback((ids: string[]) => {
    setSelectedForDelete(new Set(ids));
  }, []);

  const clearDeleteSelection = useCallback(() => {
    setSelectedForDelete(new Set());
  }, []);

  const removeFromDeleteSelection = useCallback((ids: string[]) => {
    setSelectedForDelete((prev) => {
      const next = new Set(prev);
      for (const id of ids) next.delete(id);
      return next;
    });
  }, []);

  return {
    selectedId,
    setSelectedId,
    search,
    setSearch,
    filteredLeafs,
    selectedNode,
    selectedAncestors,
    selectedForDelete,
    toggleDeleteSelect,
    setDeleteSelection,
    clearDeleteSelection,
    removeFromDeleteSelection,
  };
}

// 일괄 삭제 결과 반영 등 훅 바깥에서도 쓰는 헬퍼
export { findInTree };
