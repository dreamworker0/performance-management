import { useEffect, useMemo, useState } from 'react';
import type { CategoryTreeItem } from '../../../../types/category';
import { collectLeaves, collectAllLeaves, compressCheckedIds } from './categoryTreeUtils';

interface Params {
  tree: CategoryTreeItem[];
  /** 회계연도 분류 단계명 (집계 깊이·열 머리글에 사용) */
  levelLabels: string[];
  /** 로그인 사용자 uid — "내 담당 사업만" 계산용 */
  userId?: string;
}

/**
 * 사업 분류 트리 선택 + 집계 깊이 상태머신.
 * CategoryStatsTab·AgeStatsTab이 문자 그대로 중복 보유하던 로직을 하나로 모은 것.
 * 데이터 페치(getCategoryStats vs getAgeStats)와 표 렌더링은 각 탭이 담당하고,
 * 이 훅은 "무엇을 선택했고 어느 깊이로 묶을지"만 관리한다.
 */
export function useCategorySelection({ tree, levelLabels, userId }: Params) {
  const maxLevel = Math.max(1, levelLabels.length);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [onlyMine, setOnlyMine] = useState(false);
  // 집계 깊이(0..maxLevel). 기본은 가장 깊은 단계(=leaf별).
  // 0은 "기관별" — 사업을 나누지 않고 기관 전체를 한 줄로 본다(나이대별 화면에서 쓴다).
  const [groupDepth, setGroupDepth] = useState<number>(maxLevel);

  // 정책 단계 수가 바뀌면(연도 변경 등) 깊이를 [0, maxLevel]로 보정.
  useEffect(() => {
    setGroupDepth((d) => Math.min(Math.max(0, d), maxLevel));
  }, [maxLevel]);

  const isLeafLevel = groupDepth >= maxLevel;
  const headerCols = useMemo(
    // 기관별(0)은 나눌 단계가 없다 — 열 하나로 "기관 전체"를 적는다.
    () => (groupDepth <= 0
      ? ['기관']
      : Array.from({ length: groupDepth }, (_, i) => levelLabels[i] ?? `${i + 1}단계`)),
    [levelLabels, groupDepth],
  );

  // 내 담당 사업 leaf IDs
  const myLeafIds = useMemo(() => {
    if (!userId) return new Set<string>();
    const all = collectAllLeaves(tree);
    return new Set(all.filter((n) => n.assignedUserIds.includes(userId)).map((n) => n.id));
  }, [tree, userId]);

  // "내 담당 사업만" 토글: 켜져 있을 때만 내 담당 leaf로 채운다.
  // else로 비우지 않는 이유 — 항목 수동 해제(handleCheck)가 onlyMine을 false로 바꾸는데,
  // 그때 이 effect가 재실행돼 선택 전체가 초기화되던 버그가 있었다.
  // onlyMine을 끌 때의 선택 초기화는 handleClearAll/handleSelectAll이 명시적으로 담당한다.
  useEffect(() => {
    if (onlyMine) setCheckedIds(new Set(myLeafIds));
  }, [onlyMine, myLeafIds]);

  // API 호출 트리거용 안정 키 (Set 참조 변화 대신 내용 기반)
  const checkedIdsKey = useMemo(() => [...checkedIds].sort().join(','), [checkedIds]);
  // 서버에 보낼 id — 하위가 모두 체크된 분류는 분류 id 하나로 줄인다(주소 길이 한도).
  const requestCategoryIds = useMemo(
    () => (checkedIds.size > 0 ? compressCheckedIds(tree, checkedIds) : undefined),
    [tree, checkedIds],
  );

  const handleCheck = (id: string, checked: boolean) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
    if (onlyMine) setOnlyMine(false); // 수동 체크 시 토글 해제
  };

  const handleCheckSubtree = (node: CategoryTreeItem, checked: boolean) => {
    const leaves = collectLeaves(node);
    setCheckedIds((prev) => {
      const next = new Set(prev);
      for (const l of leaves) {
        if (checked) next.add(l.id);
        else next.delete(l.id);
      }
      return next;
    });
    if (onlyMine) setOnlyMine(false);
  };

  const handleClearAll = () => {
    setCheckedIds(new Set());
    setOnlyMine(false);
  };

  const handleSelectAll = () => {
    const all = collectAllLeaves(tree);
    setCheckedIds(new Set(all.map((n) => n.id)));
    setOnlyMine(false);
  };

  return {
    maxLevel,
    checkedIds,
    onlyMine,
    setOnlyMine,
    groupDepth,
    setGroupDepth,
    isLeafLevel,
    headerCols,
    myLeafIds,
    checkedIdsKey,
    requestCategoryIds,
    handleCheck,
    handleCheckSubtree,
    handleClearAll,
    handleSelectAll,
  };
}
