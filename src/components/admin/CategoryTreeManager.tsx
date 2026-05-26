import { useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import * as XLSX from 'xlsx';
import {
  getCategories,
  createCategory,
  updateCategory,
  deleteCategory,
  getCategoryYearPolicies,
} from '../../lib/api/categories';
import type { CategoryNode, CategoryTreeItem, CategoryYearPolicy } from '../../types/category';
import { DEFAULT_LEVEL_LABELS, buildCategoryTree } from '../../types/category';
import { getUsers, type ApiUser } from '../../lib/api/users';
import { useConfirm } from '../../hooks/useConfirm';
import { useFiscalYear } from '../../hooks/useFiscalYear';
import { useCategoryBulkUpload } from '../../hooks/useCategoryBulkUpload';
import CategoryBulkRegisterModal from './CategoryBulkRegisterModal';

interface FullCreatePayload {
  names: string[]; // 단계 수만큼. 빈 문자열이면 미입력
  meta: {
    isActive: boolean;
    isInternal: boolean;
    isPaid: 'null' | 'true' | 'false';
    targetCount: string;
    targetUniquePeople: string;
    targetTotalPeople: string;
  };
}

const LEVEL_CHIP_STYLE: Record<number, string> = {
  1: 'bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300',
  2: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300',
  3: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300',
  4: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300',
  5: 'bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300',
};

// path 구분자와 충돌하므로 이름에 '/'는 허용하지 않는다.
function stripSlash(value: string): string {
  return value.replace(/\//g, '');
}

// 같은 단계의 기존 이름 후보. 윗 단계가 모두 채워져 있으면 그 경로의 자식들만, 아니면 같은 level 전체.
function suggestionsForLevel(
  flatNodes: CategoryNode[],
  names: string[],
  level: number,
): string[] {
  const parts = names.slice(0, level - 1).map((s) => s.trim());
  const allPartsFilled = parts.length === level - 1 && parts.every((p) => p);
  let pool: CategoryNode[];
  if (allPartsFilled) {
    const prefix = parts.length === 0 ? '/' : '/' + parts.join('/');
    pool = flatNodes.filter((n) => {
      if (n.level !== level) return false;
      const lastSlash = n.path.lastIndexOf('/');
      const parentPath = lastSlash <= 0 ? '/' : n.path.slice(0, lastSlash);
      return parentPath === prefix;
    });
  } else {
    pool = flatNodes.filter((n) => n.level === level);
  }
  return Array.from(new Set(pool.map((n) => n.name))).sort((a, b) =>
    a.localeCompare(b, 'ko'),
  );
}

// 입력값에서 '/'를 제거하고, 제거된 경우에만 토스트로 안내한다.
function sanitizeName(raw: string): string {
  const cleaned = stripSlash(raw);
  if (cleaned !== raw) {
    toast.error("이름에 '/'는 사용할 수 없습니다.", { id: 'category-name-slash' });
  }
  return cleaned;
}

export default function CategoryTreeManager() {
  const { year, setYear, availableYears } = useFiscalYear();
  const [policies, setPolicies] = useState<CategoryYearPolicy[]>([]);
  const currentPolicy = useMemo(() => policies.find((p) => p.fiscalYear === year) ?? null, [policies, year]);
  const levelLabels: string[] = useMemo(() => {
    const labels = currentPolicy?.levelLabels?.length ? currentPolicy.levelLabels : Array.from(DEFAULT_LEVEL_LABELS);
    return labels;
  }, [currentPolicy]);
  const maxLevel = levelLabels.length;

  function labelOf(level: number): string {
    return levelLabels[level - 1] ?? `${level}단계`;
  }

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

  // 일괄 업로드 (단일 단계 흐름). 상태머신은 훅에 위임.
  const bulkUpload = useCategoryBulkUpload({
    year,
    levelLabels,
    onSuccess: () => load(),
  });
  const {
    showBulkUpload,
    setShowBulkUpload,
    bulkUploading,
    bulkResult,
    fileInputRef,
    resetBulkUpload,
    handleBulkUploadFile,
  } = bulkUpload;

  function handleDownloadTemplate(withExistingData: boolean) {
    const header = [
      ...levelLabels,
      '목표 회수',
      '목표 실인원',
      '목표 연인원',
    ];
    const sampleNames = ['교육사업', '평생교육', '어학교실', '한글교실', '기초반'].slice(0, maxLevel);
    const sampleRow = [...sampleNames, 50, 20, 600];

    let aoa: (string | number | undefined)[][];
    let fileNameSuffix: string;

    if (withExistingData) {
      const leafs = flatNodes.filter((n) => n.isLeaf);
      const existing = leafs.map((n) => {
        const parts = n.path.split('/').filter(Boolean);
        const nameCells = levelLabels.map((_, i) => parts[i] ?? '');
        return [
          ...nameCells,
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

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = header.map(() => ({ wch: 14 }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '사업');
    const today = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `사업_일괄등록_${fileNameSuffix}_${year}년_${today}.xlsx`);
  }

  async function submitFullCreate(payload: FullCreatePayload) {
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
      for (let i = 0; i < names.length; i++) {
        const n = names[i];
        if (!n) break;
        lastCreated = await createCategory({ parentId, name: n, year });
        parentId = lastCreated.id;
      }

      if (lastCreated) {
        const { isActive, isInternal, isPaid, targetCount, targetUniquePeople, targetTotalPeople } = payload.meta;
        const hasMetaChange =
          !isActive ||
          isInternal ||
          isPaid !== 'null' ||
          targetCount.trim() !== '' ||
          targetUniquePeople.trim() !== '' ||
          targetTotalPeople.trim() !== '';
        if (hasMetaChange) {
          await updateCategory(lastCreated.id, {
            isActive,
            isInternal,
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
  }

  async function load() {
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
  }

  async function loadPolicies() {
    try {
      const rows = await getCategoryYearPolicies();
      setPolicies(rows);
    } catch {
      // 조용히 폴백
    }
  }

  useEffect(() => {
    loadPolicies();
  }, []);

  useEffect(() => {
    load();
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

  // 부분 경로 → 노드 id 매핑 (단계 컬럼 클릭 시 상위 노드 선택용)
  const nodeIdByPath = useMemo<Map<string, string>>(() => {
    const m = new Map<string, string>();
    for (const n of flatNodes) m.set(n.path, n.id);
    return m;
  }, [flatNodes]);

  const leafCount = flatNodes.filter((n) => n.isLeaf).length;
  const selectedNode = selectedId ? findInTree(tree, selectedId) : null;

  // 선택된 노드의 1단계부터 자기 자신까지의 조상 체인 (다단계 편집용)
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

  async function submitCreate(parentId: string | null) {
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
  }

  async function handleDelete(node: CategoryNode) {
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
  }

  const pathDescription = levelLabels.join(' → ') + ` ${maxLevel}단계 트리. 가장 아래 단계(leaf)가 실제 사업 단위입니다. 각 단계 셀을 클릭하면 해당 단계 항목을 수정할 수 있습니다.`;

  return (
    <div className="p-4 space-y-4">
      {/* 헤더 */}
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-semibold text-surface-900 dark:text-surface-100">사업 관리</h1>
          <span className="text-xs px-2 py-0.5 rounded-full bg-primary-100 text-primary-700 dark:bg-primary-900/30 dark:text-primary-300">
            사업 단위: {leafCount}개
          </span>
          <span className="text-xs text-surface-500">· {year}년도 기준</span>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className="px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
            aria-label="회계연도 선택"
          >
            {availableYears.map((y) => (
              <option key={y} value={y}>{y}년</option>
            ))}
          </select>
          <button
            onClick={() => { resetBulkUpload(); setShowBulkUpload(true); }}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-900 dark:text-surface-100 text-sm font-medium rounded border border-surface-300 dark:border-surface-600"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5-5m0 0l5 5m-5-5v12" />
            </svg>
            일괄 업로드
          </button>
          <button
            onClick={() => setShowBulkRegister(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-900 dark:text-surface-100 text-sm font-medium rounded border border-surface-300 dark:border-surface-600"
            title="표에 직접 입력하거나 엑셀에서 셀 단위로 붙여넣기"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            일괄 등록
          </button>
          <button
            onClick={() => { setNewName(''); setShowCreateRoot(true); }}
            className="px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium rounded"
          >
            + 사업 목록 추가
          </button>
        </div>
      </div>
      <p className="text-sm text-surface-600 dark:text-surface-400">{pathDescription}</p>

      <input
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="사업명으로 검색"
        className="w-full px-4 py-2.5 border border-surface-300 dark:border-surface-600 rounded-lg bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
      />

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_400px] gap-4">
        <div className="border border-surface-200 dark:border-surface-700 rounded-lg bg-white dark:bg-surface-900 overflow-hidden">
          {/* 컬럼 헤더 — 이름(leaf) + 단계별 컬럼 */}
          <div
            className="grid gap-2 px-3 py-2.5 bg-surface-50 dark:bg-surface-800/60 text-xs font-medium text-surface-600 dark:text-surface-400 border-b border-surface-200 dark:border-surface-700"
            style={{ gridTemplateColumns: `1.2fr ${levelLabels.map(() => '1fr').join(' ')} 70px` }}
          >
            <div>이름(leaf)</div>
            {levelLabels.map((label, i) => <div key={i}>{label}</div>)}
            <div className="text-center">상태</div>
          </div>

          {loading ? (
            <p className="p-6 text-sm text-surface-500 text-center">불러오는 중...</p>
          ) : filteredLeafs.length === 0 ? (
            <p className="p-6 text-sm text-surface-500 text-center">
              {search.trim() ? '검색 결과가 없습니다.' : `${year}년도에 등록된 사업이 없습니다. ${labelOf(1)}을(를) 먼저 추가하거나, 마스터 데이터에서 직전 년도 트리를 복제하세요.`}
            </p>
          ) : (
            <ul className="divide-y divide-surface-100 dark:divide-surface-700">
              {filteredLeafs.map((node) => (
                <FlatRow
                  key={node.id}
                  node={node}
                  selectedId={selectedId}
                  onSelect={setSelectedId}
                  maxLevel={maxLevel}
                />
              ))}
            </ul>
          )}
        </div>

        <aside className="lg:sticky lg:top-4 lg:self-start">
          {!selectedNode ? (
            <div className="border border-dashed border-surface-300 dark:border-surface-700 rounded-lg p-8 text-center min-h-[400px] flex flex-col items-center justify-center">
              <div className="w-16 h-16 rounded-full bg-surface-100 dark:bg-surface-800 flex items-center justify-center mb-3">
                <svg className="w-8 h-8 text-surface-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
                </svg>
              </div>
              <p className="text-sm font-medium text-surface-700 dark:text-surface-300">사업 정보</p>
              <p className="text-xs text-surface-500 mt-1">왼쪽 목록에서 항목을 선택하면<br />상세 정보와 편집 화면이 표시됩니다</p>
            </div>
          ) : (
            <NodeEditor
              key={selectedNode.id}
              node={selectedNode}
              ancestors={selectedAncestors}
              flatNodes={flatNodes}
              maxLevel={maxLevel}
              labelOf={labelOf}
              onSaved={load}
              onClose={() => setSelectedId(null)}
              onAddChild={() => { setNewName(''); setAddChildTarget(selectedNode); }}
              onDelete={() => handleDelete(selectedNode)}
            />
          )}
        </aside>
      </div>

      {showCreateRoot && (
        <Modal
          title={`사업 추가 (${year}년도)`}
          subtitle={`${labelOf(1)}부터 입력하세요. 가장 아래 입력한 단계가 실제 사업 단위(leaf)가 됩니다.`}
          maxWidth="max-w-xl"
          onClose={() => { if (!creating) setShowCreateRoot(false); }}
        >
          <FullCreateForm
            levelLabels={levelLabels}
            flatNodes={flatNodes}
            onSubmit={submitFullCreate}
            onCancel={() => setShowCreateRoot(false)}
            submitting={creating}
          />
        </Modal>
      )}

      {addChildTarget && (
        <Modal
          title={`하위 ${labelOf(addChildTarget.level + 1)} 추가`}
          subtitle={addChildTarget.path}
          onClose={() => { if (!creating) setAddChildTarget(null); }}
        >
          <CreateForm
            label={`${labelOf(addChildTarget.level + 1)} 이름`}
            value={newName}
            onChange={setNewName}
            onSubmit={() => submitCreate(addChildTarget.id)}
            onCancel={() => setAddChildTarget(null)}
            submitting={creating}
          />
        </Modal>
      )}

      <CategoryBulkRegisterModal
        open={showBulkRegister}
        onClose={() => setShowBulkRegister(false)}
        levelLabels={levelLabels}
        year={year}
        onCreated={() => { void load(); }}
      />

      {showBulkUpload && (
        <div
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
          onClick={() => { if (!bulkUploading) { setShowBulkUpload(false); resetBulkUpload(); } }}
        >
          <div
            className="relative bg-white dark:bg-surface-900 rounded-lg shadow-xl w-full max-w-xl max-h-[90vh] overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* 업로드 중 오버레이 */}
            {bulkUploading && (
              <div
                className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-white/70 dark:bg-surface-900/70 backdrop-blur-sm"
                role="status"
                aria-live="polite"
              >
                <svg className="w-10 h-10 text-primary-600 dark:text-primary-400 animate-spin" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
                </svg>
                <p className="text-sm font-medium text-surface-900 dark:text-surface-100">엑셀 파일 처리 중…</p>
                <p className="text-xs text-surface-500">건수가 많으면 시간이 다소 걸릴 수 있습니다.</p>
              </div>
            )}

            <div className="flex items-center justify-between px-5 py-3 bg-primary-600 text-white">
              <h2 className="text-base font-semibold flex items-center gap-2">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5-5m0 0l5 5m-5-5v12" />
                </svg>
                사업 일괄 업로드 · {year}년도
                {bulkResult && <span className="text-xs font-normal opacity-80">· 결과</span>}
              </h2>
              <button
                onClick={() => { if (!bulkUploading) { setShowBulkUpload(false); resetBulkUpload(); } }}
                className="hover:bg-white/10 rounded p-1"
                disabled={bulkUploading}
                aria-label="닫기"
              >
                ×
              </button>
            </div>

            {!bulkResult ? (
              <div className="overflow-y-auto p-5 space-y-5">
                <div className="flex gap-3">
                  <span className="flex-shrink-0 w-6 h-6 rounded-full bg-primary-600 text-white text-xs font-semibold flex items-center justify-center">1</span>
                  <div className="flex-1 space-y-2">
                    <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">엑셀 파일 다운로드</p>
                    <p className="text-xs text-surface-500">처음 등록하면 <strong>빈 틀</strong>을, 기존 자료를 정리하려면 <strong>현재 데이터 포함</strong>을 받으세요.</p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={() => handleDownloadTemplate(false)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-primary-600 hover:bg-primary-700 text-white text-xs font-medium rounded"
                      >
                        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V3" />
                        </svg>
                        빈 틀 다운로드
                      </button>
                      <button
                        onClick={() => handleDownloadTemplate(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-900 dark:text-surface-100 text-xs font-medium rounded border border-surface-300 dark:border-surface-600"
                      >
                        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V3" />
                        </svg>
                        현재 데이터 포함 다운로드
                      </button>
                    </div>
                  </div>
                </div>

                <div className="border-t border-surface-200 dark:border-surface-700" />

                <div className="flex gap-3">
                  <span className="flex-shrink-0 w-6 h-6 rounded-full bg-primary-600 text-white text-xs font-semibold flex items-center justify-center">2</span>
                  <div className="flex-1 space-y-2">
                    <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">엑셀에 사업 정보 추가</p>
                    <p className="text-xs text-surface-500">
                      <strong className="text-surface-900 dark:text-surface-100">{labelOf(1)}은(는) 필수</strong>입니다. 같은 경로의 사업이 이미 있으면 건너뜁니다.
                    </p>
                    <div className="overflow-x-auto border border-surface-200 dark:border-surface-700 rounded">
                      <table className="w-full text-xs">
                        <thead className="bg-surface-50 dark:bg-surface-800/50 text-surface-600 dark:text-surface-400">
                          <tr>
                            {levelLabels.map((l, i) => (
                              <th key={i} className="px-2 py-1.5 text-left font-medium">
                                {l}{i === 0 && '*'}
                              </th>
                            ))}
                            <th className="px-2 py-1.5 text-left font-medium">목표 회수</th>
                            <th className="px-2 py-1.5 text-left font-medium">목표 실인원</th>
                            <th className="px-2 py-1.5 text-left font-medium">목표 연인원</th>
                          </tr>
                        </thead>
                        <tbody className="text-surface-700 dark:text-surface-300">
                          <tr>
                            {['교육사업', '평생교육', '어학교실', '한글교실', '기초반'].slice(0, maxLevel).map((v, i) => (
                              <td key={i} className="px-2 py-1.5">{v}</td>
                            ))}
                            <td className="px-2 py-1.5">50</td>
                            <td className="px-2 py-1.5">20</td>
                            <td className="px-2 py-1.5">600</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                    <p className="text-xs text-surface-500">
                      목표 회수·실인원·연인원 열은 숫자만 입력하세요 (비워두면 미설정).
                    </p>
                    <p className="text-xs text-surface-500">
                      대상·유료/무료·상태는 등록 후 사업 상세에서 개별 설정합니다.
                    </p>
                  </div>
                </div>

                <div className="border-t border-surface-200 dark:border-surface-700" />

                <div className="flex gap-3">
                  <span className="flex-shrink-0 w-6 h-6 rounded-full bg-primary-600 text-white text-xs font-semibold flex items-center justify-center">3</span>
                  <div className="flex-1 space-y-2">
                    <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">엑셀 파일 업로드</p>
                    <label
                      className={`block border-2 border-dashed rounded-lg p-6 text-center cursor-pointer transition-colors ${
                        bulkUploading
                          ? 'border-surface-300 dark:border-surface-700 opacity-50 cursor-not-allowed'
                          : 'border-surface-300 dark:border-surface-600 hover:border-primary-500 hover:bg-primary-50/30 dark:hover:bg-primary-900/10'
                      }`}
                    >
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".xlsx,.xls"
                        disabled={bulkUploading}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void handleBulkUploadFile(file);
                        }}
                        className="sr-only"
                      />
                      <svg className="w-8 h-8 text-surface-400 mx-auto mb-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
                      </svg>
                      <p className="text-sm font-medium text-surface-700 dark:text-surface-300">
                        {bulkUploading ? '업로드 중...' : '클릭하여 엑셀 파일 선택'}
                      </p>
                      <p className="text-xs text-surface-500 mt-1">.xlsx 또는 .xls</p>
                    </label>
                  </div>
                </div>
              </div>
            ) : (
              <div className="overflow-y-auto p-5 space-y-4">
                <div className="grid grid-cols-3 gap-3">
                  <div className="rounded-lg border border-surface-200 dark:border-surface-700 p-3 text-center">
                    <p className="text-xs text-surface-500">신규 등록</p>
                    <p className="text-2xl font-semibold text-primary-600 dark:text-primary-400">
                      {bulkResult.success.filter((s) => s.action === 'create').length}
                    </p>
                  </div>
                  <div className="rounded-lg border border-surface-200 dark:border-surface-700 p-3 text-center">
                    <p className="text-xs text-surface-500">건너뜀</p>
                    <p className="text-2xl font-semibold text-surface-600 dark:text-surface-300">{bulkResult.skippedCount}</p>
                  </div>
                  <div className="rounded-lg border border-surface-200 dark:border-surface-700 p-3 text-center">
                    <p className="text-xs text-surface-500">실패</p>
                    <p className={`text-2xl font-semibold ${bulkResult.failedCount > 0 ? 'text-red-600 dark:text-red-400' : 'text-surface-400'}`}>
                      {bulkResult.failedCount}
                    </p>
                  </div>
                </div>

                {bulkResult.failed.length > 0 && (
                  <div className="border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/20 rounded-md p-3">
                    <p className="text-xs font-semibold text-red-700 dark:text-red-300 mb-2">실패한 행</p>
                    <ul className="text-xs text-red-700 dark:text-red-300 space-y-1 max-h-48 overflow-y-auto">
                      {bulkResult.failed.map((f) => (
                        <li key={f.row}>
                          행 {f.row} · {f.name} — {f.reason}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="flex gap-2 justify-end pt-2">
                  <button
                    onClick={() => { setShowBulkUpload(false); resetBulkUpload(); }}
                    className="px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium rounded"
                  >
                    닫기
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function findInTree(tree: CategoryTreeItem[], id: string): CategoryTreeItem | null {
  for (const n of tree) {
    if (n.id === id) return n;
    const found = findInTree(n.children, id);
    if (found) return found;
  }
  return null;
}

interface FlatRowProps {
  node: CategoryNode;
  selectedId: string | null;
  onSelect: (id: string) => void;
  maxLevel: number;
}

function FlatRow({ node, selectedId, onSelect, maxLevel }: FlatRowProps) {
  const isSelected = selectedId === node.id;
  const parts = node.path.split('/').filter(Boolean);

  return (
    <li>
      <div
        className={`grid gap-2 items-center px-3 py-2.5 cursor-pointer transition-colors ${
          isSelected
            ? 'bg-primary-50 dark:bg-primary-900/20'
            : 'hover:bg-surface-50 dark:hover:bg-surface-800/40'
        }`}
        style={{
          gridTemplateColumns: `1.2fr ${Array.from({ length: maxLevel }, () => '1fr').join(' ')} 70px`,
        }}
        onClick={() => onSelect(node.id)}
      >
        <div className={`text-sm font-medium truncate ${isSelected ? 'text-primary-700 dark:text-primary-300' : 'text-surface-900 dark:text-surface-100'}`}>
          {node.name}
        </div>
        {Array.from({ length: maxLevel }, (_, i) => {
          const partName = parts[i];
          if (!partName) {
            return (
              <div key={i} className="text-xs text-surface-400 dark:text-surface-600 truncate">-</div>
            );
          }
          return (
            <div key={i} className="text-xs text-surface-600 dark:text-surface-400 truncate">
              {partName}
            </div>
          );
        })}
        <div className="text-center text-xs">
          <span
            className={`px-1.5 py-0.5 rounded ${
              node.isActive
                ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300'
                : 'bg-surface-200 text-surface-500 dark:bg-surface-700 dark:text-surface-400'
            }`}
          >
            {node.isActive ? '활성' : '비활성'}
          </span>
        </div>
      </div>
    </li>
  );
}

interface NodeEditorProps {
  node: CategoryNode;
  ancestors: CategoryNode[]; // 1단계부터 자기 자신까지의 체인
  flatNodes: CategoryNode[];
  maxLevel: number;
  labelOf: (level: number) => string;
  onSaved: () => Promise<void> | void;
  onClose: () => void;
  onAddChild: () => void;
  onDelete: () => void;
}

function NodeEditor({ node, ancestors, flatNodes, maxLevel, labelOf, onSaved, onClose, onAddChild, onDelete }: NodeEditorProps) {
  const [names, setNames] = useState<string[]>(() => ancestors.map((a) => a.name));
  const [targetCount, setTargetCount] = useState(node.targetCount?.toString() ?? '');
  const [targetUniquePeople, setTargetUniquePeople] = useState(node.targetUniquePeople?.toString() ?? '');
  const [targetTotalPeople, setTargetTotalPeople] = useState(node.targetTotalPeople?.toString() ?? '');
  const [assignedUserIds, setAssignedUserIds] = useState<string[]>(() => [...node.assignedUserIds]);
  const [allowNonAssigneeInput, setAllowNonAssigneeInput] = useState<boolean>(node.allowNonAssigneeInput);
  const [users, setUsers] = useState<ApiUser[]>([]);
  const [saving, setSaving] = useState(false);
  // 우측 패널은 기본 '보기' 상태로 열고, '수정' 버튼을 눌러야 편집 가능하다.
  const [mode, setMode] = useState<'view' | 'edit'>('view');

  // 같은 기관 직원 목록을 한 번만 로드 (담당자 선택용)
  useEffect(() => {
    getUsers()
      .then((rows) =>
        setUsers(rows.filter((u) => u.organizationId && u.status === 'active')),
      )
      .catch(() => toast.error('직원 목록을 불러오지 못했습니다.'));
  }, []);

  // reload 후 같은 노드라도 path/이름이 바뀐 새 객체가 들어오면 폼을 동기화하고 보기 모드로 복귀
  useEffect(() => {
    setNames(ancestors.map((a) => a.name));
    setTargetCount(node.targetCount?.toString() ?? '');
    setTargetUniquePeople(node.targetUniquePeople?.toString() ?? '');
    setTargetTotalPeople(node.targetTotalPeople?.toString() ?? '');
    setAssignedUserIds([...node.assignedUserIds]);
    setAllowNonAssigneeInput(node.allowNonAssigneeInput);
    setMode('view');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [node.id, node.updatedAt, ancestors.length]);

  const dirty = useMemo(() => {
    if (ancestors.length !== names.length) return true;
    if (ancestors.some((a, i) => (names[i] ?? '').trim() !== a.name)) return true;
    if ((node.targetCount?.toString() ?? '') !== targetCount) return true;
    if ((node.targetUniquePeople?.toString() ?? '') !== targetUniquePeople) return true;
    if ((node.targetTotalPeople?.toString() ?? '') !== targetTotalPeople) return true;
    // 담당자 목록 비교 (순서 무관, 집합 비교)
    const origSet = new Set(node.assignedUserIds);
    if (origSet.size !== assignedUserIds.length) return true;
    if (assignedUserIds.some((id) => !origSet.has(id))) return true;
    if (node.allowNonAssigneeInput !== allowNonAssigneeInput) return true;
    return false;
  }, [
    ancestors,
    names,
    targetCount,
    targetUniquePeople,
    targetTotalPeople,
    assignedUserIds,
    allowNonAssigneeInput,
    node,
  ]);

  function resetForm() {
    setNames(ancestors.map((a) => a.name));
    setTargetCount(node.targetCount?.toString() ?? '');
    setTargetUniquePeople(node.targetUniquePeople?.toString() ?? '');
    setTargetTotalPeople(node.targetTotalPeople?.toString() ?? '');
    setAssignedUserIds([...node.assignedUserIds]);
    setAllowNonAssigneeInput(node.allowNonAssigneeInput);
  }

  function enterEdit() {
    resetForm();
    setMode('edit');
  }

  function cancelEdit() {
    resetForm();
    setMode('view');
  }

  async function handleSave() {
    const trimmed = names.map((s) => s.trim());
    if (trimmed.some((s) => !s)) {
      toast.error('모든 단계의 이름을 입력해주세요.');
      return;
    }
    setSaving(true);
    try {
      // 상위 → 하위 순서로 이름 변경된 단계만 patch
      for (let i = 0; i < ancestors.length; i++) {
        const orig = ancestors[i].name;
        const next = trimmed[i];
        if (next !== orig) {
          await updateCategory(ancestors[i].id, { name: next });
        }
      }
      if (node.isLeaf) {
        await updateCategory(node.id, {
          targetCount: targetCount ? Number(targetCount) : null,
          targetUniquePeople: targetUniquePeople ? Number(targetUniquePeople) : null,
          targetTotalPeople: targetTotalPeople ? Number(targetTotalPeople) : null,
          assignedUserIds,
          allowNonAssigneeInput,
        });
      }
      toast.success('저장되었습니다.');
      setMode('view');
      await onSaved();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '저장에 실패했습니다.';
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="border border-surface-200 dark:border-surface-700 rounded-lg bg-white dark:bg-surface-900 overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-surface-200 dark:border-surface-700">
        <div className="flex items-center gap-2 min-w-0">
          <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium flex-shrink-0 ${LEVEL_CHIP_STYLE[node.level] ?? 'bg-surface-200 text-surface-700'}`}>
            {labelOf(node.level)}
          </span>
          <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 truncate">{node.name}</p>
        </div>
        <button
          onClick={onClose}
          className="text-surface-400 hover:text-surface-600 dark:hover:text-surface-200 text-lg leading-none px-1"
          title="닫기"
        >
          ×
        </button>
      </div>

      <div className="p-4 space-y-5">
        {/* 경로 + 저장/취소 */}
        <div>
          <p className="text-xs text-surface-500">
            {node.fiscalYear}년도 · {labelOf(node.level)} ({node.level}/{maxLevel}단계)
          </p>
          <div className="mt-3 flex justify-end gap-2">
            {mode === 'edit' ? (
              <>
                <button
                  onClick={cancelEdit}
                  disabled={saving}
                  className="text-xs px-3 py-1.5 bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 text-surface-900 dark:text-surface-100 rounded disabled:opacity-50 font-medium"
                >
                  취소
                </button>
                <button
                  onClick={handleSave}
                  disabled={saving || !dirty}
                  className="text-xs px-3 py-1.5 bg-primary-600 hover:bg-primary-700 text-white rounded disabled:opacity-50 font-medium"
                >
                  {saving ? '저장 중...' : '저장'}
                </button>
              </>
            ) : (
              <button
                onClick={enterEdit}
                className="text-xs px-3 py-1.5 bg-primary-600 hover:bg-primary-700 text-white rounded font-medium flex items-center gap-1.5"
              >
                ✎ 수정
              </button>
            )}
          </div>
        </div>

        {/* 기본 정보 — 전체 단계(maxLevel) 슬롯을 모두 표시. 미생성 하위 단계는 안내. */}
        <section>
          <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 mb-2">기본 정보</p>
          <div className="space-y-3">
            {Array.from({ length: maxLevel }, (_, i) => {
              const level = i + 1;
              const ancestor = ancestors[i];
              if (ancestor) {
                const options = suggestionsForLevel(flatNodes, names, level);
                return (
                  <div key={ancestor.id}>
                    <label className="flex items-center gap-2 text-xs text-surface-500 mb-1">
                      <span className={`px-1.5 py-0.5 rounded font-medium ${LEVEL_CHIP_STYLE[ancestor.level] ?? 'bg-surface-200 text-surface-700'}`}>
                        {labelOf(ancestor.level)}
                      </span>
                      {ancestor.id === node.id && (
                        <span className="text-[10px] text-primary-600 dark:text-primary-400 font-semibold">선택 항목</span>
                      )}
                    </label>
                    {mode === 'edit' ? (
                      <ComboInput
                        value={names[i] ?? ''}
                        onChange={(v) => {
                          const cleaned = sanitizeName(v);
                          setNames((prev) => prev.map((cur, j) => (i === j ? cleaned : cur)));
                        }}
                        options={options}
                        placeholder="선택"
                      />
                    ) : (
                      <p className="px-2 py-1.5 text-sm text-surface-900 dark:text-surface-100">
                        {ancestor.name}
                      </p>
                    )}
                  </div>
                );
              }
              // 미생성 하위 단계: 비활성 placeholder + 안내
              return (
                <div key={`empty-${level}`} className="opacity-70">
                  <label className="flex items-center gap-2 text-xs text-surface-500 mb-1">
                    <span className={`px-1.5 py-0.5 rounded font-medium ${LEVEL_CHIP_STYLE[level] ?? 'bg-surface-200 text-surface-700'}`}>
                      {labelOf(level)}
                    </span>
                    <span className="text-[10px] text-surface-400 dark:text-surface-500 font-medium">미생성</span>
                  </label>
                  <div className="px-2 py-1.5 border border-dashed border-surface-300 dark:border-surface-600 rounded bg-surface-50 dark:bg-surface-800/40 text-xs text-surface-500 dark:text-surface-400">
                    아직 만들어지지 않은 단계입니다. 아래 「+ 하위 {labelOf(node.level + 1)} 추가」로 만드세요.
                  </div>
                </div>
              );
            })}
            {mode === 'edit' && ancestors.length > 1 && (
              <p className="text-[11px] text-surface-500">
                상위 단계 이름을 바꾸면 그 단계를 공유하는 다른 사업의 경로도 함께 갱신됩니다.
              </p>
            )}
          </div>
        </section>

        {/* 사업 메타 (leaf 전용) — 목표값만 노출 */}
        {node.isLeaf && (
          <section className="pt-1 border-t border-surface-200 dark:border-surface-700">
            <div className="flex items-center justify-between mb-2 mt-3">
              <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">사업 메타</p>
              <span className="text-xs text-surface-500">leaf 전용</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {mode === 'edit' ? (
                <>
                  <NumberField label="목표 회수" value={targetCount} onChange={setTargetCount} />
                  <NumberField label="목표 실인원" value={targetUniquePeople} onChange={setTargetUniquePeople} />
                  <NumberField label="목표 연인원" value={targetTotalPeople} onChange={setTargetTotalPeople} />
                </>
              ) : (
                <>
                  <ReadOnlyField label="목표 회수" value={targetCount || '-'} />
                  <ReadOnlyField label="목표 실인원" value={targetUniquePeople || '-'} />
                  <ReadOnlyField label="목표 연인원" value={targetTotalPeople || '-'} />
                </>
              )}
            </div>
          </section>
        )}

        {/* 담당자 (leaf 전용) — 복수 선택 + 담당자 외 입력 허용 토글 */}
        {node.isLeaf && (
          <section className="pt-1 border-t border-surface-200 dark:border-surface-700">
            <div className="flex items-center justify-between mb-2 mt-3">
              <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">담당자</p>
              <span className="text-xs text-surface-500">
                {assignedUserIds.length === 0 ? '미지정' : `${assignedUserIds.length}명 지정`}
              </span>
            </div>
            <p className="text-[11px] text-surface-500 mb-2">
              지정된 담당자(강사)만 이 사업에 실적을 입력할 수 있습니다. 관리자·팀장은 항상 입력 가능합니다.
            </p>
            {mode === 'edit' ? (
              <>
                <AssigneePicker
                  users={users}
                  selectedIds={assignedUserIds}
                  onChange={setAssignedUserIds}
                />
                <label className="flex items-start gap-2 text-sm cursor-pointer mt-3">
                  <input
                    type="checkbox"
                    checked={allowNonAssigneeInput}
                    onChange={(e) => setAllowNonAssigneeInput(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span className="text-surface-700 dark:text-surface-300">
                    담당자 외에도 입력 허용
                    <span className="block text-xs text-surface-500 mt-0.5">
                      켜면 담당자로 지정되지 않은 강사도 이 사업에 실적을 입력할 수 있습니다.
                    </span>
                  </span>
                </label>
              </>
            ) : (
              <>
                {assignedUserIds.length === 0 ? (
                  <p className="text-sm text-surface-500">미지정</p>
                ) : (
                  <div className="flex flex-wrap gap-1">
                    {assignedUserIds.map((id) => {
                      const user = users.find((u) => u.id === id);
                      const label = user?.name ?? '(알 수 없음)';
                      return (
                        <span
                          key={id}
                          className="text-xs px-2 py-0.5 rounded bg-primary-100 text-primary-700 dark:bg-primary-900/30 dark:text-primary-300"
                        >
                          {label}
                        </span>
                      );
                    })}
                  </div>
                )}
                <p className="text-sm text-surface-700 dark:text-surface-300 mt-3">
                  담당자 외 입력:{' '}
                  <span className="font-medium">
                    {allowNonAssigneeInput ? '허용' : '미허용'}
                  </span>
                </p>
              </>
            )}
          </section>
        )}

        {/* 액션 */}
        <div className="pt-2 border-t border-surface-200 dark:border-surface-700 space-y-2">
          {node.level < maxLevel && (
            <button
              onClick={onAddChild}
              disabled={saving}
              className="w-full px-3 py-2 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-900 dark:text-surface-100 text-sm font-medium rounded disabled:opacity-50"
            >
              + 하위 {labelOf(node.level + 1)} 추가
            </button>
          )}
          <button
            onClick={onDelete}
            disabled={saving}
            className="w-full px-3 py-2 bg-red-50 hover:bg-red-100 dark:bg-red-900/20 dark:hover:bg-red-900/30 text-red-700 dark:text-red-300 text-sm font-medium rounded disabled:opacity-50"
          >
            삭제
          </button>
        </div>
      </div>
    </div>
  );
}

function NumberField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">
        {label}
      </label>
      <input
        type="number"
        value={value}
        min={0}
        onChange={(e) => onChange(e.target.value)}
        className="w-full px-2 py-1.5 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
      />
    </div>
  );
}

function ReadOnlyField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">{label}</p>
      <p className="px-2 py-1.5 text-sm text-surface-900 dark:text-surface-100">{value}</p>
    </div>
  );
}

// 담당자 다중 선택 — 자동완성 드롭다운 + 쉼표/엔터로 토큰 확정.
function AssigneePicker({
  users,
  selectedIds,
  onChange,
}: {
  users: ApiUser[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const availableUsers = useMemo(
    () => users.filter((u) => !selectedIds.includes(u.id)),
    [users, selectedIds],
  );

  const suggestions = useMemo(() => {
    const sorted = [...availableUsers].sort((a, b) => a.name.localeCompare(b.name, 'ko'));
    const q = query.trim().toLowerCase();
    if (!q) return sorted;
    return sorted.filter(
      (u) => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q),
    );
  }, [availableUsers, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, suggestions.length]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  function addUser(user: ApiUser) {
    if (!selectedIds.includes(user.id)) {
      onChange([...selectedIds, user.id]);
    }
    setQuery('');
    setOpen(true);
    // 선택 후 즉시 input에 포커스 복구 → 남은 직원 드롭다운이 바로 열림
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  function removeId(id: string) {
    onChange(selectedIds.filter((x) => x !== id));
  }

  // 토큰 문자열에서 사용 가능한 직원을 찾는다. 정확 일치(이름/이메일) 우선, 그다음 부분 일치.
  function findMatch(token: string, excludeIds: string[]): ApiUser | undefined {
    const candidates = availableUsers.filter((u) => !excludeIds.includes(u.id));
    const lowered = token.toLowerCase();
    return (
      candidates.find((u) => u.name === token || u.email === token) ??
      candidates.find(
        (u) =>
          u.name.toLowerCase().includes(lowered) || u.email.toLowerCase().includes(lowered),
      )
    );
  }

  function commitFromQuery() {
    const q = query.trim();
    if (!q) return;
    const target = findMatch(q, []) ?? suggestions[activeIndex];
    if (target) addUser(target);
  }

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    const value = e.target.value;
    setOpen(true);
    if (!value.includes(',')) {
      setQuery(value);
      return;
    }
    // 쉼표가 포함된 경우: 콤마 앞 토큰들을 한 번에 매칭해 추가하고, 마지막 조각은 query로 남긴다.
    const parts = value.split(',');
    const last = parts.pop() ?? '';
    const additions: string[] = [];
    for (const part of parts) {
      const token = part.trim();
      if (!token) continue;
      const match = findMatch(token, additions);
      if (match) additions.push(match.id);
    }
    if (additions.length > 0) {
      onChange([...selectedIds, ...additions]);
    }
    setQuery(last);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      if (query.trim()) {
        e.preventDefault();
        commitFromQuery();
      }
    } else if (e.key === 'Backspace' && !query && selectedIds.length > 0) {
      e.preventDefault();
      removeId(selectedIds[selectedIds.length - 1]);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActiveIndex((i) => Math.min(i + 1, Math.max(0, suggestions.length - 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  }

  const showDropdown = open && (suggestions.length > 0 || query.trim().length > 0);

  return (
    <div className="relative" ref={containerRef}>
      <div
        className="flex flex-wrap items-center gap-1 px-2 py-1.5 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 cursor-text"
        onClick={() => inputRef.current?.focus()}
      >
        {selectedIds.map((id) => {
          const user = users.find((u) => u.id === id);
          const label = user?.name ?? '(알 수 없음)';
          return (
            <span
              key={id}
              className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded bg-primary-100 text-primary-700 dark:bg-primary-900/30 dark:text-primary-300"
            >
              {label}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  removeId(id);
                }}
                className="hover:text-rose-600 dark:hover:text-rose-400"
                title="해제"
              >
                ×
              </button>
            </span>
          );
        })}
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onFocus={() => setOpen(true)}
          placeholder={
            selectedIds.length === 0 ? '이름·이메일로 검색 (쉼표로 추가)' : '쉼표로 추가'
          }
          className="flex-1 min-w-[120px] px-1 py-0.5 bg-transparent text-xs text-surface-900 dark:text-surface-100 outline-none"
        />
      </div>
      {showDropdown && (
        <div className="absolute z-10 left-0 right-0 mt-1 border border-surface-200 dark:border-surface-700 rounded bg-white dark:bg-surface-900 shadow-md max-h-40 overflow-y-auto">
          {suggestions.length === 0 ? (
            <p className="px-3 py-2 text-xs text-surface-500">
              {availableUsers.length === 0
                ? users.length === 0
                  ? '직원이 없습니다.'
                  : '추가할 직원이 없습니다.'
                : '검색 결과가 없습니다.'}
            </p>
          ) : (
            suggestions.map((u, idx) => (
              <button
                key={u.id}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  addUser(u);
                }}
                onMouseEnter={() => setActiveIndex(idx)}
                className={`w-full flex items-center gap-2 px-3 py-1.5 text-left border-b border-surface-100 dark:border-surface-700 last:border-0 ${
                  idx === activeIndex
                    ? 'bg-primary-50 dark:bg-primary-900/20'
                    : 'hover:bg-surface-50 dark:hover:bg-surface-800/50'
                }`}
              >
                <span className="text-xs text-surface-900 dark:text-surface-100 flex-1 truncate">
                  {u.name}
                </span>
                <span className="text-[10px] text-surface-500 truncate max-w-[140px]">
                  {u.email}
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

// 단계 이름 입력용 콤보: 기존 항목 드롭다운 선택 + "직접 입력" 모드 전환.
function ComboInput({
  value,
  onChange,
  options,
  placeholder,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  options: string[];
  placeholder?: string;
  autoFocus?: boolean;
}) {
  // 옵션이 비어 있거나, 현재 값이 옵션에 없는 자유 입력이면 input 모드로 시작
  const [mode, setMode] = useState<'select' | 'input'>(() => {
    if (options.length === 0) return 'input';
    if (value && !options.includes(value)) return 'input';
    return 'select';
  });

  if (mode === 'input' || options.length === 0) {
    return (
      <div className="flex gap-1">
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          maxLength={100}
          autoFocus={autoFocus}
          className="flex-1 px-2 py-1.5 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
        />
        {options.length > 0 && (
          <button
            type="button"
            onClick={() => { onChange(''); setMode('select'); }}
            className="text-xs px-2 py-1 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300 rounded border border-surface-300 dark:border-surface-600 flex-shrink-0"
            title="기존 목록에서 선택"
          >
            목록
          </button>
        )}
      </div>
    );
  }

  return (
    <select
      value={options.includes(value) ? value : ''}
      onChange={(e) => {
        if (e.target.value === '__new__') {
          onChange('');
          setMode('input');
        } else {
          onChange(e.target.value);
        }
      }}
      autoFocus={autoFocus}
      className="w-full px-2 py-1.5 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
    >
      <option value="">{placeholder ?? '선택'}</option>
      {options.map((o) => (
        <option key={o} value={o}>{o}</option>
      ))}
      <option value="__new__">+ 직접 입력</option>
    </select>
  );
}

function Modal({
  title,
  subtitle,
  children,
  onClose,
  maxWidth = 'max-w-md',
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  onClose: () => void;
  maxWidth?: string;
}) {
  return (
    <div
      className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className={`bg-white dark:bg-surface-900 rounded-lg shadow-xl w-full ${maxWidth} p-6 max-h-[90vh] overflow-y-auto`}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-lg font-semibold text-surface-900 dark:text-surface-100">{title}</h2>
        {subtitle && (
          <p className="text-xs text-surface-500 mt-1">{subtitle}</p>
        )}
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
}

function FullCreateForm({
  levelLabels,
  flatNodes,
  onSubmit,
  onCancel,
  submitting,
}: {
  levelLabels: string[];
  flatNodes: CategoryNode[];
  onSubmit: (payload: FullCreatePayload) => void;
  onCancel: () => void;
  submitting: boolean;
}) {
  const maxLevel = levelLabels.length;
  const [names, setNames] = useState<string[]>(() => Array.from({ length: maxLevel }, () => ''));
  const [isActive, setIsActive] = useState(true);
  const [isInternal, setIsInternal] = useState(false);
  const [isPaid, setIsPaid] = useState<'null' | 'true' | 'false'>('null');
  const [targetCount, setTargetCount] = useState('');
  const [targetUniquePeople, setTargetUniquePeople] = useState('');
  const [targetTotalPeople, setTargetTotalPeople] = useState('');

  const deepestLevel = (() => {
    for (let i = maxLevel - 1; i >= 0; i--) {
      if ((names[i] ?? '').trim()) return i + 1;
    }
    return 0;
  })();

  function updateName(idx: number, value: string) {
    setNames((prev) => prev.map((v, i) => (i === idx ? value : v)));
  }

  function labelOf(level: number): string {
    return levelLabels[level - 1] ?? `${level}단계`;
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({
          names,
          meta: { isActive, isInternal, isPaid, targetCount, targetUniquePeople, targetTotalPeople },
        });
      }}
      className="space-y-5"
    >
      <section>
        <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 mb-2">기본 정보</p>
        <div className="space-y-3">
          {Array.from({ length: maxLevel }, (_, i) => i + 1).map((level) => {
            const idx = level - 1;
            const required = level === 1;
            const isDeepest = level === deepestLevel;
            const options = suggestionsForLevel(flatNodes, names, level);
            return (
              <div key={level}>
                <label className="flex items-center gap-2 text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">
                  <span className={`px-1.5 py-0.5 rounded font-medium ${LEVEL_CHIP_STYLE[level] ?? 'bg-surface-200 text-surface-700'}`}>
                    {labelOf(level)}
                  </span>
                  {required && <span className="text-rose-500">*</span>}
                  {isDeepest && !required && (
                    <span className="text-[10px] text-primary-600 dark:text-primary-400 font-semibold">사업 단위(leaf)</span>
                  )}
                </label>
                <ComboInput
                  value={names[idx] ?? ''}
                  onChange={(v) => updateName(idx, sanitizeName(v))}
                  options={options}
                  placeholder={required ? '예) 교육사업' : '선택'}
                  autoFocus={level === 1}
                />
              </div>
            );
          })}

          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
            />
            <span className="text-surface-700 dark:text-surface-300">활성 상태</span>
            <span className="text-xs text-surface-500">— 비활성 시 실적 입력 시 노출에서 제외</span>
          </label>

          <p className="text-xs text-surface-500">
            비워둔 단계는 생성되지 않습니다. 위에서부터 순서대로 입력해주세요.
          </p>
        </div>
      </section>

      <section className="pt-1 border-t border-surface-200 dark:border-surface-700">
        <div className="flex items-center justify-between mb-2 mt-3">
          <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">사업 메타</p>
          <span className="text-xs text-surface-500">
            {deepestLevel ? `${labelOf(deepestLevel)}에 적용` : 'leaf 전용'}
          </span>
        </div>
        <div className="space-y-3">
          <label className="flex items-start gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={isInternal}
              onChange={(e) => setIsInternal(e.target.checked)}
              className="mt-0.5"
            />
            <span className="text-surface-700 dark:text-surface-300">
              직원 대상 사업
              <span className="block text-xs text-surface-500 mt-0.5">
                직원 실적(STAFF)을 이 사업에만 입력 가능.
              </span>
            </span>
          </label>

          <div>
            <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">유료/무료</label>
            <select
              value={isPaid}
              onChange={(e) => setIsPaid(e.target.value as 'null' | 'true' | 'false')}
              className="w-full px-2 py-1.5 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
            >
              <option value="null">무관</option>
              <option value="false">무료</option>
              <option value="true">유료</option>
            </select>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <NumberField label="목표 회수" value={targetCount} onChange={setTargetCount} />
            <NumberField label="목표 실인원" value={targetUniquePeople} onChange={setTargetUniquePeople} />
            <NumberField label="목표 연인원" value={targetTotalPeople} onChange={setTargetTotalPeople} />
          </div>
        </div>
      </section>

      <button
        type="submit"
        disabled={submitting}
        className="w-full px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-sm font-medium rounded"
      >
        {submitting ? '등록 중...' : '등록'}
      </button>

      <div className="pt-2 border-t border-surface-200 dark:border-surface-700">
        <button
          type="button"
          onClick={onCancel}
          disabled={submitting}
          className="w-full px-3 py-2 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-900 dark:text-surface-100 text-sm font-medium rounded disabled:opacity-50"
        >
          취소
        </button>
      </div>
    </form>
  );
}

function CreateForm({
  label,
  value,
  onChange,
  onSubmit,
  onCancel,
  submitting,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
  submitting: boolean;
}) {
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSubmit(); }} className="space-y-4">
      <div>
        <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">
          {label} *
        </label>
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(sanitizeName(e.target.value))}
          autoFocus
          maxLength={100}
          className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
        />
      </div>
      <div className="flex gap-2 justify-end pt-2">
        <button
          type="button"
          onClick={onCancel}
          disabled={submitting}
          className="px-4 py-2 bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 disabled:opacity-50 text-sm font-medium rounded"
        >
          취소
        </button>
        <button
          type="submit"
          disabled={submitting}
          className="px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-sm font-medium rounded"
        >
          {submitting ? '등록 중...' : '등록'}
        </button>
      </div>
    </form>
  );
}
