import { useMemo, useState } from 'react';
import { useCategoryTree } from '../../hooks/useCategoryTree';
import { useAuth } from '../../hooks/useAuth';
import { useConfirm } from '../../hooks/useConfirm';
import type { CategoryNode } from '../../types/category';
import CategoryBulkRegisterModal from './CategoryBulkRegisterModal';
import {
  FlatRow,
  Modal,
  FullCreateForm,
  CreateForm,
  categoryRowGridTemplate,
} from './CategoryTreeHelpers';
import EmptyDetailPanel from '../common/EmptyDetailPanel';
import NodeEditor from './NodeEditor';
import CategoryBulkEditModal from './CategoryBulkEditModal';
import CategoryMoveDialog from './CategoryMoveDialog';
import CategoryBulkUploadModal from './CategoryBulkUploadModal';
import CategoryBulkDeleteResultModal from './CategoryBulkDeleteResultModal';
import CategorySelectionBar from './CategorySelectionBar';
import CategoryTreeHeader from './CategoryTreeHeader';
import ListStateView from '../common/ListStateView';

export default function CategoryTreeManager() {
  // 팀장은 자기 팀 사업의 메타데이터만 수정 가능. 트리 골격(생성·삭제·일괄등록)은 관리자 전용.
  const { userData } = useAuth();
  const isAdmin = userData?.role === 'admin' || userData?.role === 'superAdmin';
  const myUid = userData?.id;
  const myTeamId = userData?.teamId ?? null;

  // 탭: 전체 사업 ↔ 내 담당·우리 팀 ↔ 담당 없음
  const [viewScope, setViewScope] = useState<'all' | 'mine' | 'unassigned'>('all');

  const {
    year,
    setYear,
    error,
    retry,
    availableYears,
    levelLabels,
    maxLevel,
    labelOf,
    flatNodes,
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
    bulkAssign,
  } = useCategoryTree();

  const { confirm } = useConfirm();
  const [showBulkEdit, setShowBulkEdit] = useState(false);
  // 분류 옮기기 대화상자의 대상. null 이면 닫혀 있다.
  const [moveNode, setMoveNode] = useState<CategoryNode | null>(null);

  // 업로드 창의 내부 상태는 CategoryBulkUploadModal이 bulkUpload에서 직접 꺼내 쓴다.
  // 여기서는 창을 여는 데 필요한 둘만 본다.
  const { setShowBulkUpload, resetBulkUpload } = bulkUpload;

  // "내 담당·우리 팀" 판정 — 명시 배정만(개인 담당 / 우리 팀 담당 / 내 담당 강사). 담당 없는 사업은 제외.
  const isMine = (n: CategoryNode) =>
    (!!myUid && n.assignedUserIds.includes(myUid)) ||
    (!!myUid && n.instructorUserIds.includes(myUid)) ||
    (!!myTeamId && n.assignedTeamIds.includes(myTeamId));

  // 검색 적용본(filteredLeafs) 위에 탭 필터를 한 겹 더 얹는다.
  const displayedLeafs = useMemo(
    () => {
      if (viewScope === 'mine') return filteredLeafs.filter(isMine);
      if (viewScope === 'unassigned') return filteredLeafs.filter((n) => assigneeOf(n).unassigned);
      return filteredLeafs;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [viewScope, filteredLeafs, myUid, myTeamId, assigneeOf],
  );

  // 헤더 뱃지용 — 검색과 무관한 "내 담당" leaf 총개수
  const myLeafCount = useMemo(
    () => flatNodes.filter((n) => n.isLeaf && isMine(n)).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [flatNodes, myUid, myTeamId],
  );

  // 담당이 아무도 지정되지 않은 사업 수 — 탭 라벨에 띄워 "지정할 게 남았다"를 보이게 한다
  const unassignedLeafCount = useMemo(
    () => flatNodes.filter((n) => n.isLeaf && assigneeOf(n).unassigned).length,
    [flatNodes, assigneeOf],
  );

  const scopeBadge =
    viewScope === 'mine'
      ? { label: '내 담당', count: myLeafCount }
      : viewScope === 'unassigned'
        ? { label: '담당 없음', count: unassignedLeafCount }
        : { label: '사업 단위', count: leafCount };

  // ── 일괄 삭제 선택 (관리자 전용) ──────────────────────────────
  // 현재 화면에 보이는(검색·탭 필터 적용된) 항목 기준으로 전체 선택을 판정한다.
  const visibleIds = useMemo(() => displayedLeafs.map((n) => n.id), [displayedLeafs]);
  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedForDelete.has(id));

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      // 현재 보이는 항목만 선택 해제 (다른 검색어에서 고른 선택은 유지)
      const visible = new Set(visibleIds);
      setDeleteSelection([...selectedForDelete].filter((id) => !visible.has(id)));
    } else {
      setDeleteSelection([...new Set([...selectedForDelete, ...visibleIds])]);
    }
  };

  const handleBulkDelete = async () => {
    const ids = [...selectedForDelete];
    if (ids.length === 0) return;
    const ok = await confirm({
      message: `선택한 ${ids.length}개 사업을 삭제하시겠습니까?\n실적·출석부 명단·하위 항목이 있는 사업은 자동으로 건너뜁니다.`,
      confirmColor: 'danger',
      confirmText: '삭제',
    });
    if (!ok) return;
    await submitBulkDelete(ids);
  };

  return (
    <div className="p-4 space-y-4">
      <CategoryTreeHeader
        badgeLabel={scopeBadge.label}
        badgeCount={scopeBadge.count}
        year={year}
        availableYears={availableYears}
        onYearChange={setYear}
        isAdmin={isAdmin}
        onOpenBulkUpload={() => { resetBulkUpload(); setShowBulkUpload(true); }}
        onOpenBulkRegister={() => setShowBulkRegister(true)}
        onOpenCreate={() => { setNewName(''); setShowCreateRoot(true); }}
      />
      <p className="text-sm text-surface-600 dark:text-surface-400">{pathDescription}</p>

      <nav className="flex gap-1 border-b border-surface-200 dark:border-surface-700">
        {([
          { key: 'all', label: '전체 사업' },
          { key: 'mine', label: '내 담당 · 우리 팀' },
          {
            key: 'unassigned',
            label: unassignedLeafCount > 0 ? `담당 없음 ${unassignedLeafCount}` : '담당 없음',
          },
        ] as const).map((t) => (
          <button
            key={t.key}
            onClick={() => setViewScope(t.key)}
            className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors
              ${viewScope === t.key
                ? 'border-primary-500 text-primary-600 dark:text-primary-400'
                : 'border-transparent text-surface-500 dark:text-surface-400 hover:text-surface-700 dark:hover:text-surface-200'}`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {/* 담당 없음 탭 — 담당이 없어도 '전원 입력 가능'이라 잘못된 상태는 아니다.
          고쳐야 할 것처럼 몰지 않고, 좁히고 싶을 때 어디를 누르면 되는지만 알려준다. */}
      {viewScope === 'unassigned' && (
        <div className="p-3 rounded-lg bg-surface-50 dark:bg-surface-800/50 border border-surface-200 dark:border-surface-700 text-xs text-surface-600 dark:text-surface-400 leading-relaxed">
          담당이 지정되지 않은 사업입니다. 담당이 없으면 <strong>모든 강사가 입력 가능</strong>하므로 그대로 두어도
          됩니다. 특정 직원·팀만 입력하게 하려면 사업을 클릭해 우측 패널에서 담당자 또는 담당 팀을 지정하세요.
        </div>
      )}

      <input
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="사업명으로 검색"
        className="w-full px-4 py-2.5 border border-surface-300 dark:border-surface-600 rounded-lg bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
      />

      {isAdmin && selectedForDelete.size > 0 && (
        <CategorySelectionBar
          count={selectedForDelete.size}
          deleting={bulkDeleting}
          busy={bulkDeleting || bulkUpdating}
          onClear={clearDeleteSelection}
          onEdit={() => setShowBulkEdit(true)}
          onDelete={() => { void handleBulkDelete(); }}
        />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_400px] gap-4">
        <div className="border border-surface-200 dark:border-surface-700 rounded-lg bg-white dark:bg-surface-900 overflow-hidden">
          {/* 컬럼 헤더 — 단계별 컬럼 + 이름(leaf) */}
          <div
            className="grid gap-2 items-center px-3 py-2.5 bg-surface-50 dark:bg-surface-800/60 text-xs font-medium text-surface-600 dark:text-surface-400 border-b border-surface-200 dark:border-surface-700"
            style={{ gridTemplateColumns: categoryRowGridTemplate(maxLevel, isAdmin) }}
          >
            {isAdmin && (
              <div className="flex items-center justify-center">
                <input
                  type="checkbox"
                  className="w-4 h-4 rounded border-surface-300 dark:border-surface-600 text-primary-600 focus:ring-primary-500 cursor-pointer disabled:opacity-40"
                  checked={allVisibleSelected}
                  disabled={visibleIds.length === 0}
                  onChange={toggleSelectAllVisible}
                  aria-label="현재 목록 전체 선택"
                />
              </div>
            )}
            {levelLabels.map((label, i) => <div key={i}>{label}</div>)}
            <div>이름(leaf)</div>
            <div>담당</div>
            <div className="text-center">상태</div>
          </div>

          <ListStateView
            loading={loading}
            error={error}
            isEmpty={displayedLeafs.length === 0}
            emptyMessage={
              search.trim()
                ? '검색 결과가 없습니다.'
                : viewScope === 'mine'
                  ? '담당으로 지정된 사업이 없습니다.'
                  : viewScope === 'unassigned'
                    ? '모든 사업에 담당이 지정되어 있습니다.'
                    : `${year}년도에 등록된 사업이 없습니다. ${labelOf(1)}을(를) 먼저 추가하거나, 마스터 데이터에서 직전 년도 트리를 복제하세요.`
            }
            onRetry={retry}
          >
            <ul className="divide-y divide-surface-100 dark:divide-surface-700">
              {displayedLeafs.map((node) => (
                <FlatRow
                  key={node.id}
                  node={node}
                  selectedId={selectedId}
                  onSelect={setSelectedId}
                  maxLevel={maxLevel}
                  selectable={isAdmin}
                  checked={selectedForDelete.has(node.id)}
                  onToggleCheck={toggleDeleteSelect}
                  assignee={assigneeOf(node)}
                />
              ))}
            </ul>
          </ListStateView>
        </div>

        <aside className="lg:sticky lg:top-4 lg:self-start lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto">
          {!selectedNode ? (
            <EmptyDetailPanel
              title="사업 정보"
              description={`왼쪽 목록에서 항목을 선택하면\n상세 정보와 편집 화면이 표시됩니다`}
              type="category"
            />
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
              onDelete={() => { void handleDelete(selectedNode); }}
              onMove={() => setMoveNode(selectedNode)}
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
            onSubmit={(payload) => { void submitFullCreate(payload); }}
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
            onSubmit={() => { void submitCreate(addChildTarget.id); }}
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

      <CategoryBulkEditModal
        open={showBulkEdit}
        count={selectedForDelete.size}
        submitting={bulkUpdating}
        onClose={() => setShowBulkEdit(false)}
        onSubmit={(patch) => {
          void submitBulkUpdate([...selectedForDelete], patch).then((ok) => {
            if (ok) setShowBulkEdit(false);
          });
        }}
      />

      <CategoryMoveDialog
        node={moveNode}
        flatNodes={flatNodes}
        maxLevel={maxLevel}
        labelOf={labelOf}
        onClose={() => setMoveNode(null)}
        onMoved={async (movedId) => {
          await load();
          setSelectedId(movedId);
        }}
      />

      {bulkDeleteResult && bulkDeleteResult.skippedCount > 0 && (
        <CategoryBulkDeleteResultModal result={bulkDeleteResult} onClose={resetBulkDeleteResult} />
      )}

      <CategoryBulkUploadModal
        year={year}
        levelLabels={levelLabels}
        maxLevel={maxLevel}
        labelOf={labelOf}
        bulkUpload={bulkUpload}
        bulkAssign={bulkAssign}
        onDownloadTemplate={handleDownloadTemplate}
      />
    </div>
  );
}
