import { useEffect, useMemo, useState, useCallback } from 'react';
import toast from 'react-hot-toast';
import { toLocalDateStr } from '../lib/dateUtils';
// xlsx는 사용 시점에 동적 import한다(초기 번들에서 제외 — excelExport.ts 패턴).
import {
  getCategories,
  createCategory,
  updateCategory,
  deleteCategory,
  bulkDeleteCategories,
  bulkUpdateCategories,
  getCategoryYearPolicies,
  type BulkDeleteCategoriesResult,
  type CategoryMetaPatch,
} from '../lib/api/categories';
import { getOrgMembers } from '../lib/api/users';
import { getMasterItems } from '../lib/api/master';
import type { CategoryNode, CategoryTreeItem, CategoryYearPolicy } from '../types/category';
import { DEFAULT_LEVEL_LABELS, buildCategoryTree } from '../types/category';
import { useConfirm } from './useConfirm';
import { useFiscalYear } from './useFiscalYear';
import { useCategoryBulkUpload } from './useCategoryBulkUpload';
import { useCategoryBulkAssign } from './useCategoryBulkAssign';
import type { FullCreatePayload } from '../components/admin/CategoryTreeHelpers';
import { assigneeLabelsOf } from '../components/admin/CategoryTreeShared';
import { getApiErrorMessage } from '../lib/api/errorMessage';

export interface UseCategoryTreeResult {
  year: number;
  setYear: (y: number) => void;
  /** 트리 페칭 실패 사유. 있으면 빈 트리 대신 이 문구를 보여준다. */
  error: string | null;
  retry: () => void;
  availableYears: number[];
  policies: CategoryYearPolicy[];
  currentPolicy: CategoryYearPolicy | null;
  levelLabels: string[];
  maxLevel: number;
  labelOf: (level: number) => string;
  flatNodes: CategoryNode[];
  tree: CategoryTreeItem[];
  loading: boolean;
  selectedId: string | null;
  setSelectedId: (id: string | null) => void;
  search: string;
  setSearch: (s: string) => void;
  showCreateRoot: boolean;
  setShowCreateRoot: (open: boolean) => void;
  addChildTarget: CategoryTreeItem | null;
  setAddChildTarget: (target: CategoryTreeItem | null) => void;
  newName: string;
  setNewName: (name: string) => void;
  creating: boolean;
  showBulkRegister: boolean;
  setShowBulkRegister: (open: boolean) => void;
  bulkUpload: ReturnType<typeof useCategoryBulkUpload>;
  /** 일괄 업로드 담당 지정(팀명 자동 매칭 + 전체 행 공통 담당) */
  bulkAssign: ReturnType<typeof useCategoryBulkAssign>;
  filteredLeafs: CategoryNode[];
  nodeIdByPath: Map<string, string>;
  leafCount: number;
  /** 사업의 담당(개인·팀·강사)을 사람이 읽는 이름으로 — 목록에 그대로 뿌린다 */
  assigneeOf: (node: CategoryNode) => { labels: string[]; unassigned: boolean };
  selectedNode: CategoryTreeItem | null;
  selectedAncestors: CategoryNode[];
  pathDescription: string;
  handleDownloadTemplate: (withExistingData: boolean) => void;
  submitFullCreate: (payload: FullCreatePayload) => Promise<void>;
  submitCreate: (parentId: string | null) => Promise<void>;
  handleDelete: (node: CategoryNode) => Promise<void>;
  load: () => Promise<void>;
  // 일괄 삭제 (다중 선택)
  selectedForDelete: Set<string>;
  toggleDeleteSelect: (id: string) => void;
  setDeleteSelection: (ids: string[]) => void;
  clearDeleteSelection: () => void;
  bulkDeleting: boolean;
  bulkDeleteResult: BulkDeleteCategoriesResult | null;
  resetBulkDeleteResult: () => void;
  submitBulkDelete: (ids: string[]) => Promise<void>;
  bulkUpdating: boolean;
  submitBulkUpdate: (ids: string[], patch: CategoryMetaPatch) => Promise<boolean>;
}

export function useCategoryTree(): UseCategoryTreeResult {
  const { year, setYear, availableYears } = useFiscalYear();
  const [policies, setPolicies] = useState<CategoryYearPolicy[]>([]);
  const [flatNodes, setFlatNodes] = useState<CategoryNode[]>([]);
  const [tree, setTree] = useState<CategoryTreeItem[]>([]);
  const [loading, setLoading] = useState(true);
  // 목록 페칭 실패를 화면에 남긴다 — 사라지는 토스트로는 "데이터 없음"과 구분되지 않는다.
  const [error, setError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const { confirm } = useConfirm();

  const [showCreateRoot, setShowCreateRoot] = useState(false);
  const [addChildTarget, setAddChildTarget] = useState<CategoryTreeItem | null>(null);
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  const [showBulkRegister, setShowBulkRegister] = useState(false);

  // 일괄 삭제 선택 상태
  const [selectedForDelete, setSelectedForDelete] = useState<Set<string>>(new Set());
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [bulkDeleteResult, setBulkDeleteResult] = useState<BulkDeleteCategoriesResult | null>(null);
  const [bulkUpdating, setBulkUpdating] = useState(false);

  const currentPolicy = useMemo(() => policies.find((p) => p.fiscalYear === year) ?? null, [policies, year]);
  const levelLabels = useMemo(() => {
    const labels = currentPolicy?.levelLabels?.length ? currentPolicy.levelLabels : Array.from(DEFAULT_LEVEL_LABELS);
    return labels;
  }, [currentPolicy]);
  const maxLevel = levelLabels.length;

  const labelOf = useCallback((level: number): string => {
    return levelLabels[level - 1] ?? `${level}단계`;
  }, [levelLabels]);

  // 일괄 업로드 담당 지정 — 업로드 훅이 행마다 이 계산을 쓴다.
  const bulkAssign = useCategoryBulkAssign();

  // 일괄 업로드 훅 연동
  const bulkUpload = useCategoryBulkUpload({
    year,
    levelLabels,
    onSuccess: () => { void load(); },
    resolveRowAssign: bulkAssign.resolveRow,
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const rows = await getCategories(year);
      setFlatNodes(rows);
      const built = buildCategoryTree(rows);
      setTree(built);
    } catch (err) {
      setError(getApiErrorMessage(err, '사업 트리를 불러오지 못했습니다.'));
      setFlatNodes([]);
      setTree([]);
    } finally {
      setLoading(false);
    }
  }, [year]);

  async function loadPolicies() {
    try {
      const rows = await getCategoryYearPolicies();
      setPolicies(rows);
    } catch {
      // 조용히 폴백
    }
  }

  useEffect(() => {
    void loadPolicies();
  }, []);

  useEffect(() => {
    void load();
    setSelectedId(null);
    setSelectedForDelete(new Set());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year]);

  const filteredLeafs = useMemo<CategoryNode[]>(() => {
    const leafs = flatNodes.filter((n) => n.isLeaf);
    const q = search.trim().toLowerCase();
    if (!q) return leafs;
    return leafs.filter((n) =>
      n.name.toLowerCase().includes(q) ||
      n.path.toLowerCase().includes(q)
    );
  }, [flatNodes, search]);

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

  const selectedNode = useMemo(() => selectedId ? findInTree(tree, selectedId) : null, [tree, selectedId]);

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

  const handleDownloadTemplate = useCallback(async (withExistingData: boolean) => {
    const header = [
      ...levelLabels,
      '무료/유료',
      '목표 회수',
      '목표 실인원',
      '목표 연인원',
      '상태',
    ];
    // isPaid: true=유료, false=무료, null=무관(빈칸)
    const isPaidToLabel = (v: boolean | null | undefined): string =>
      v === true ? '유료' : v === false ? '무료' : '';
    const isActiveToLabel = (v: boolean | null | undefined): string =>
      v === false ? '비활성' : '활성';
    const sampleNames = ['교육사업', '평생교육', '어학교실', '한글교실', '기초반'].slice(0, maxLevel);
    const sampleRow = [...sampleNames, '무료', 50, 20, 600, '활성'];

    let aoa: (string | number | undefined)[][];
    let fileNameSuffix: string;

    if (withExistingData) {
      const leafs = flatNodes.filter((n) => n.isLeaf);
      const existing = leafs.map((n) => {
        const parts = n.path.split('/').filter(Boolean);
        const nameCells = levelLabels.map((_, i) => parts[i] ?? '');
        return [
          ...nameCells,
          isPaidToLabel(n.isPaid),
          n.targetCount ?? '',
          n.targetUniquePeople ?? '',
          n.targetTotalPeople ?? '',
          isActiveToLabel(n.isActive),
        ];
      });
      aoa = [header, ...existing, ...(existing.length === 0 ? [sampleRow] : [])];
      fileNameSuffix = '현재데이터';
    } else {
      aoa = [header, sampleRow];
      fileNameSuffix = '빈틀';
    }

    const XLSX = await import('xlsx');
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = header.map(() => ({ wch: 14 }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '사업');
    const today = toLocalDateStr();
    XLSX.writeFile(wb, `사업_일괄등록_${fileNameSuffix}_${year}년_${today}.xlsx`);
  }, [levelLabels, maxLevel, flatNodes, year]);

  const submitFullCreate = useCallback(async (payload: FullCreatePayload) => {
    const names = payload.names.map((s) => s.trim()).slice(0, maxLevel);

    if (!names[0]) {
      toast.error(`${labelOf(1)} 이름을 입력해주세요.`);
      return;
    }

    let blankSeen = false;
    for (let i = 0; i < names.length; i++) {
      if (!names[i]) {
        blankSeen = true;
      } else if (blankSeen) {
        toast.error('중간 단계를 비워둘 수 없습니다. 위에서부터 순서대로 입력해주세요.');
        return;
      }
    }

    setCreating(true);
    try {
      let parentId: string | null = null;
      let lastCreated: CategoryNode | null = null;
      // useMemo 결과(nodeIdByPath)를 직접 변형하지 않고, 이번 생성분은 로컬 맵에 누적
      const createdByPath = new Map<string, string>();

      for (let i = 0; i < names.length; i++) {
        const n = names[i];
        if (!n) break;

        const currentPath = '/' + names.slice(0, i + 1).join('/');
        const existingId = nodeIdByPath.get(currentPath) ?? createdByPath.get(currentPath);

        if (existingId) {
          parentId = existingId;
          const found = flatNodes.find((f) => f.id === existingId);
          if (found) lastCreated = found;
        } else {
          lastCreated = await createCategory({ parentId, name: n, year });
          parentId = lastCreated.id;
          createdByPath.set(currentPath, lastCreated.id);
        }
      }

      if (lastCreated) {
        const { isActive, isPaid, targetCount, targetUniquePeople, targetTotalPeople } = payload.meta;
        const hasMetaChange =
          !isActive ||
          isPaid !== 'null' ||
          targetCount.trim() !== '' ||
          targetUniquePeople.trim() !== '' ||
          targetTotalPeople.trim() !== '';
        if (hasMetaChange) {
          await updateCategory(lastCreated.id, {
            isActive,
            isPaid: isPaid === 'null' ? null : isPaid === 'true',
            targetCount: targetCount.trim() ? Number(targetCount) : null,
            targetUniquePeople: targetUniquePeople.trim() ? Number(targetUniquePeople) : null,
            targetTotalPeople: targetTotalPeople.trim() ? Number(targetTotalPeople) : null,
          });
        }
      }

      toast.success('등록되었습니다.');
      setShowCreateRoot(false);
      await load();
      if (lastCreated) setSelectedId(lastCreated.id);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '등록에 실패했습니다.';
      toast.error(msg);
    } finally {
      setCreating(false);
    }
  }, [maxLevel, labelOf, flatNodes, nodeIdByPath, year, load]);

  const submitCreate = useCallback(async (parentId: string | null) => {
    const trimmed = newName.trim();
    if (!trimmed) {
      toast.error('이름을 입력해주세요.');
      return;
    }
    setCreating(true);
    try {
      const created = await createCategory({ parentId, name: trimmed, year });
      toast.success('등록되었습니다.');
      setNewName('');
      setShowCreateRoot(false);
      setAddChildTarget(null);
      await load();
      setSelectedId(created.id);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '등록에 실패했습니다.';
      toast.error(msg);
    } finally {
      setCreating(false);
    }
  }, [newName, year, load]);

  const handleDelete = useCallback(async (node: CategoryNode) => {
    const ok = await confirm({
      message: `"${node.name}" 항목을 삭제하시겠습니까?\n하위 항목·실적·출석부 명단이 있으면 삭제할 수 없습니다.`,
      confirmColor: 'danger',
    });
    if (!ok) return;
    try {
      await deleteCategory(node.id);
      toast.success('삭제되었습니다.');
      if (selectedId === node.id) setSelectedId(null);
      await load();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '삭제에 실패했습니다.';
      toast.error(msg);
    }
  }, [confirm, selectedId, load]);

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

  const resetBulkDeleteResult = useCallback(() => {
    setBulkDeleteResult(null);
  }, []);

  const submitBulkDelete = useCallback(async (ids: string[]) => {
    if (ids.length === 0) return;
    setBulkDeleting(true);
    try {
      const result = await bulkDeleteCategories(ids);
      setBulkDeleteResult(result);
      const parts: string[] = [];
      if (result.deletedCount > 0) parts.push(`${result.deletedCount}건 삭제`);
      if (result.skippedCount > 0) parts.push(`${result.skippedCount}건 건너뜀`);
      if (result.deletedCount > 0) {
        toast.success(parts.join(' · ') || '처리 완료');
      } else {
        toast.error(parts.join(' · ') || '삭제된 사업이 없습니다.');
      }
      // 삭제된 항목은 선택에서 제거하고, 상세 패널이 삭제 대상이면 닫는다.
      setSelectedForDelete((prev) => {
        const next = new Set(prev);
        for (const id of result.deleted) next.delete(id);
        return next;
      });
      if (selectedId && result.deleted.includes(selectedId)) setSelectedId(null);
      await load();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '일괄 삭제에 실패했습니다.';
      toast.error(msg);
    } finally {
      setBulkDeleting(false);
    }
  }, [selectedId, load]);

  const submitBulkUpdate = useCallback(async (ids: string[], patch: CategoryMetaPatch): Promise<boolean> => {
    if (ids.length === 0 || Object.keys(patch).length === 0) return false;
    setBulkUpdating(true);
    try {
      const { updatedCount } = await bulkUpdateCategories(ids, patch);
      toast.success(`${updatedCount}건 수정되었습니다.`);
      setSelectedForDelete(new Set());
      await load();
      return true;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '일괄 수정에 실패했습니다.';
      toast.error(msg);
      return false;
    } finally {
      setBulkUpdating(false);
    }
  }, [load]);

  const pathDescription = levelLabels.join(' → ') + ` ${maxLevel}단계 트리. 가장 아래 단계(leaf)가 실제 사업 단위입니다. 각 단계 셀을 클릭하면 해당 단계 항목을 수정할 수 있습니다.`;

  return {
    year,
    setYear,
    error,
    retry: () => { void load(); },
    availableYears,
    policies,
    currentPolicy,
    levelLabels,
    maxLevel,
    labelOf,
    flatNodes,
    tree,
    loading,
    selectedId,
    setSelectedId,
    search,
    setSearch,
    showCreateRoot,
    setShowCreateRoot,
    addChildTarget,
    setAddChildTarget,
    newName,
    setNewName,
    creating,
    showBulkRegister,
    setShowBulkRegister,
    bulkUpload,
    bulkAssign,
    filteredLeafs,
    nodeIdByPath,
    leafCount,
    assigneeOf,
    selectedNode,
    selectedAncestors,
    pathDescription,
    handleDownloadTemplate,
    submitFullCreate,
    submitCreate,
    handleDelete,
    load,
    selectedForDelete,
    toggleDeleteSelect,
    setDeleteSelection,
    clearDeleteSelection,
    bulkDeleting,
    bulkDeleteResult,
    resetBulkDeleteResult,
    submitBulkDelete,
    bulkUpdating,
    submitBulkUpdate,
  };
}

// 트리에서 노드 찾기 헬퍼 (의존성 경고 및 성능 저하 방지를 위해 파일 스코프로 격리 추출)
function findInTree(items: CategoryTreeItem[], id: string): CategoryTreeItem | null {
  for (const n of items) {
    if (n.id === id) return n;
    const found = findInTree(n.children, id);
    if (found) return found;
  }
  return null;
}
