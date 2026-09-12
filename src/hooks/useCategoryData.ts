/**
 * useCategoryData — 사업 트리 조회와 파생 데이터
 *
 * useCategoryTree에서 "읽기"만 떼어냈다. 쓰기(생성·삭제·일괄)는 useCategoryBulkOps,
 * 화면 상태(선택·검색)는 useCategorySelection이 맡는다. 셋을 useCategoryTree가 조립한다.
 *
 * 여기에는 API 호출과 그 결과에서 계산되는 것만 둔다 — 트리·정책·단계명·경로 색인·
 * 담당 이름 해석. 사용자 조작으로 바뀌는 상태는 없다.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAsyncData } from './useAsyncData';
import { getCategories, getCategoryYearPolicies } from '../lib/api/categories';
import { getOrgMembers } from '../lib/api/users';
import { getMasterItems } from '../lib/api/master';
import type { CategoryNode, CategoryTreeItem, CategoryYearPolicy } from '../types/category';
import { DEFAULT_LEVEL_LABELS, buildCategoryTree } from '../types/category';
import { assigneeLabelsOf } from '../components/admin/CategoryTreeShared';
import { getApiErrorMessage } from '../lib/api/errorMessage';
import { useFiscalYear } from './useFiscalYear';

// policies·currentPolicy는 밖으로 내보내지 않는다 — levelLabels를 만드는 재료일 뿐이고,
// 예전 useCategoryTree가 내보내던 두 키는 어디서도 쓰이지 않았다.
export interface UseCategoryDataResult {
  year: number;
  setYear: (y: number) => void;
  availableYears: number[];
  levelLabels: string[];
  maxLevel: number;
  labelOf: (level: number) => string;
  flatNodes: CategoryNode[];
  tree: CategoryTreeItem[];
  loading: boolean;
  /** 트리 페칭 실패 사유. 있으면 빈 트리 대신 이 문구를 보여준다. */
  error: string | null;
  load: () => Promise<void>;
  retry: () => void;
  nodeIdByPath: Map<string, string>;
  leafCount: number;
  /** 사업의 담당(개인·팀·강사)을 사람이 읽는 이름으로 — 목록에 그대로 뿌린다 */
  assigneeOf: (node: CategoryNode) => { labels: string[]; unassigned: boolean };
}

export function useCategoryData(): UseCategoryDataResult {
  const { year, setYear, availableYears } = useFiscalYear();
  const [policies, setPolicies] = useState<CategoryYearPolicy[]>([]);
  // 목록 페칭 실패를 화면에 남긴다 — 사라지는 토스트로는 "데이터 없음"과 구분되지 않는다.
  // useAsyncData는 실패 여부(boolean)만 주므로 문구는 여기서 들고 있는다.
  const [errorMessage, setErrorMessage] = useState('사업 트리를 불러오지 못했습니다.');

  const currentPolicy = useMemo(() => policies.find((p) => p.fiscalYear === year) ?? null, [policies, year]);
  const levelLabels = useMemo(
    () => (currentPolicy?.levelLabels?.length ? currentPolicy.levelLabels : Array.from(DEFAULT_LEVEL_LABELS)),
    [currentPolicy],
  );
  const maxLevel = levelLabels.length;

  const labelOf = useCallback(
    (level: number): string => levelLabels[level - 1] ?? `${level}단계`,
    [levelLabels],
  );

  // 연도를 바꾸면 요청이 겹친다 — 먼저 보낸 연도의 응답이 늦게 도착해도 화면을
  // 덮어쓰지 않아야 한다. useAsyncData가 마지막 요청만 반영한다.
  const fetchCategories = useCallback(() => getCategories(year), [year]);
  const { data, loading, error: failed, refresh: load } = useAsyncData(fetchCategories, {
    onError: (err) => setErrorMessage(getApiErrorMessage(err, '사업 트리를 불러오지 못했습니다.')),
  });

  // 실패하면 빈 트리를 보여준다 — 옛 목록이 남으면 "실패했는데 데이터가 있는" 화면이 된다.
  const flatNodes = useMemo(() => (failed ? [] : data ?? []), [failed, data]);
  const tree = useMemo(() => buildCategoryTree(flatNodes), [flatNodes]);
  const error = failed ? errorMessage : null;

  useEffect(() => {
    getCategoryYearPolicies()
      .then(setPolicies)
      .catch(() => {
        /* 정책을 못 받으면 DEFAULT_LEVEL_LABELS로 폴백한다 */
      });
  }, []);

  const nodeIdByPath = useMemo<Map<string, string>>(() => {
    const m = new Map<string, string>();
    for (const n of flatNodes) m.set(n.path, n.id);
    return m;
  }, [flatNodes]);

  const leafCount = flatNodes.filter((n) => n.isLeaf).length;

  // ── 담당(개인·팀·강사) 이름 해석 ─────────────────────────────
  // 노드에는 ID만 들어 있어 목록에 그대로 뿌릴 수 없다. 이름을 붙여야 관리자가
  // "누가 담당인지 / 어디가 비었는지"를 목록에서 바로 본다.
  // /users/members·/master/teams는 조회에 관리자 권한이 필요 없다(팀장도 이 화면을 본다).
  const [memberNameById, setMemberNameById] = useState<Map<string, string>>(new Map());
  const [teamNameById, setTeamNameById] = useState<Map<string, string>>(new Map());

  useEffect(() => {
    getOrgMembers()
      .then((rows) => setMemberNameById(new Map(rows.map((u) => [u.id, u.name]))))
      .catch(() => {
        /* 이름을 못 받으면 아래에서 ID 대신 '담당 1명'처럼 표기한다 */
      });
    getMasterItems('teams')
      .then((rows) => setTeamNameById(new Map(rows.map((t) => [t.id, t.name]))))
      .catch(() => {});
  }, []);

  const assigneeOf = useCallback(
    (node: CategoryNode) => assigneeLabelsOf(node, memberNameById, teamNameById),
    [memberNameById, teamNameById],
  );

  return {
    year,
    setYear,
    availableYears,
    levelLabels,
    maxLevel,
    labelOf,
    flatNodes,
    tree,
    loading,
    error,
    load,
    retry: () => { void load(); },
    nodeIdByPath,
    leafCount,
    assigneeOf,
  };
}
