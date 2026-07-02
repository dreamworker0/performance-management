import { useEffect, useMemo, useState, useCallback } from 'react';
import toast from 'react-hot-toast';
// xlsx는 사용 시점에 동적 import한다(초기 번들에서 제외 — excelExport.ts 패턴).
import {
  getCategories,
  createCategory,
  updateCategory,
  deleteCategory,
  getCategoryYearPolicies,
} from '../lib/api/categories';
import type { CategoryNode, CategoryTreeItem, CategoryYearPolicy } from '../types/category';
import { DEFAULT_LEVEL_LABELS, buildCategoryTree } from '../types/category';
import { useConfirm } from './useConfirm';
import { useFiscalYear } from './useFiscalYear';
import { useCategoryBulkUpload } from './useCategoryBulkUpload';
import type { FullCreatePayload } from '../components/admin/CategoryTreeHelpers';

export interface UseCategoryTreeResult {
  year: number;
  setYear: (y: number) => void;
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
  filteredLeafs: CategoryNode[];
  nodeIdByPath: Map<string, string>;
  leafCount: number;
  selectedNode: CategoryTreeItem | null;
  selectedAncestors: CategoryNode[];
  pathDescription: string;
  handleDownloadTemplate: (withExistingData: boolean) => void;
  submitFullCreate: (payload: FullCreatePayload) => Promise<void>;
  submitCreate: (parentId: string | null) => Promise<void>;
  handleDelete: (node: CategoryNode) => Promise<void>;
  load: () => Promise<void>;
}

export function useCategoryTree(): UseCategoryTreeResult {
  const { year, setYear, availableYears } = useFiscalYear();
  const [policies, setPolicies] = useState<CategoryYearPolicy[]>([]);
  const [flatNodes, setFlatNodes] = useState<CategoryNode[]>([]);
  const [tree, setTree] = useState<CategoryTreeItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const { confirm } = useConfirm();

  const [showCreateRoot, setShowCreateRoot] = useState(false);
  const [addChildTarget, setAddChildTarget] = useState<CategoryTreeItem | null>(null);
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  const [showBulkRegister, setShowBulkRegister] = useState(false);

  const currentPolicy = useMemo(() => policies.find((p) => p.fiscalYear === year) ?? null, [policies, year]);
  const levelLabels = useMemo(() => {
    const labels = currentPolicy?.levelLabels?.length ? currentPolicy.levelLabels : Array.from(DEFAULT_LEVEL_LABELS);
    return labels;
  }, [currentPolicy]);
  const maxLevel = levelLabels.length;

  const labelOf = useCallback((level: number): string => {
    return levelLabels[level - 1] ?? `${level}단계`;
  }, [levelLabels]);

  // 일괄 업로드 훅 연동
  const bulkUpload = useCategoryBulkUpload({
    year,
    levelLabels,
    onSuccess: () => { void load(); },
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await getCategories(year);
      setFlatNodes(rows);
      const built = buildCategoryTree(rows);
      setTree(built);
    } catch {
      toast.error('사업 트리를 불러오지 못했습니다.');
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
    ];
    // isPaid: true=유료, false=무료, null=무관(빈칸)
    const isPaidToLabel = (v: boolean | null | undefined): string =>
      v === true ? '유료' : v === false ? '무료' : '';
    const sampleNames = ['교육사업', '평생교육', '어학교실', '한글교실', '기초반'].slice(0, maxLevel);
    const sampleRow = [...sampleNames, '무료', 50, 20, 600];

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
    const today = new Date().toISOString().slice(0, 10);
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
      message: `"${node.name}" 항목을 삭제하시겠습니까?\n하위 항목이 있으면 삭제할 수 없습니다.`,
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

  const pathDescription = levelLabels.join(' → ') + ` ${maxLevel}단계 트리. 가장 아래 단계(leaf)가 실제 사업 단위입니다. 각 단계 셀을 클릭하면 해당 단계 항목을 수정할 수 있습니다.`;

  return {
    year,
    setYear,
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
    filteredLeafs,
    nodeIdByPath,
    leafCount,
    selectedNode,
    selectedAncestors,
    pathDescription,
    handleDownloadTemplate,
    submitFullCreate,
    submitCreate,
    handleDelete,
    load,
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
