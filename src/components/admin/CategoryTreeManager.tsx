import { useMemo, useState } from 'react';
import { useCategoryTree } from '../../hooks/useCategoryTree';
import { useAuth } from '../../hooks/useAuth';
import { useConfirm } from '../../hooks/useConfirm';
import type { CategoryNode } from '../../types/category';
import CategoryBulkRegisterModal from './CategoryBulkRegisterModal';
import CategoryBulkAssignSection from './CategoryBulkAssignSection';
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

  const {
    showBulkUpload,
    setShowBulkUpload,
    bulkUploading,
    bulkResult,
    fileInputRef,
    resetBulkUpload,
    handleBulkUploadFile,
    overwriteExisting,
    setOverwriteExisting,
  } = bulkUpload;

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
      {/* 헤더 */}
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-semibold text-surface-900 dark:text-surface-100">사업 관리</h1>
          <span className="text-xs px-2 py-0.5 rounded-full bg-primary-100 text-primary-700 dark:bg-primary-900/30 dark:text-primary-300">
            {scopeBadge.label}: {scopeBadge.count}개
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
          {isAdmin && (
            <>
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
            </>
          )}
        </div>
      </div>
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
        <div className="flex items-center justify-between gap-3 flex-wrap px-4 py-2.5 rounded-lg border border-primary-200 dark:border-primary-800 bg-primary-50 dark:bg-primary-900/20">
          <span className="text-sm font-medium text-primary-700 dark:text-primary-300">
            {selectedForDelete.size}개 사업 선택됨
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={clearDeleteSelection}
              disabled={bulkDeleting || bulkUpdating}
              className="px-3 py-1.5 text-sm font-medium rounded border border-surface-300 dark:border-surface-600 text-surface-700 dark:text-surface-200 hover:bg-surface-100 dark:hover:bg-surface-800 disabled:opacity-50"
            >
              선택 해제
            </button>
            <button
              onClick={() => setShowBulkEdit(true)}
              disabled={bulkDeleting || bulkUpdating}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-sm font-medium rounded border border-primary-300 dark:border-primary-700 text-primary-700 dark:text-primary-300 bg-white dark:bg-surface-900 hover:bg-primary-50 dark:hover:bg-primary-900/20 disabled:opacity-50"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
              </svg>
              선택 수정
            </button>
            <button
              onClick={() => { void handleBulkDelete(); }}
              disabled={bulkDeleting || bulkUpdating}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-sm font-medium rounded bg-red-600 hover:bg-red-700 text-white disabled:opacity-50"
            >
              {bulkDeleting ? (
                <>
                  <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
                  </svg>
                  삭제 중...
                </>
              ) : (
                <>
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                  </svg>
                  선택 삭제
                </>
              )}
            </button>
          </div>
        </div>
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

      {bulkDeleteResult && bulkDeleteResult.skippedCount > 0 && (
        <Modal
          title="일괄 삭제 결과"
          subtitle={`${bulkDeleteResult.deletedCount}건 삭제 · ${bulkDeleteResult.skippedCount}건 건너뜀`}
          maxWidth="max-w-lg"
          onClose={resetBulkDeleteResult}
        >
          <div className="space-y-3">
            <p className="text-sm text-surface-600 dark:text-surface-400">
              아래 사업은 삭제되지 않았습니다. 실적·출석부 등록 명단·하위 항목이 있는 사업은 자료 보호를 위해 삭제할 수 없습니다.
            </p>
            <ul className="text-xs space-y-1.5 max-h-72 overflow-y-auto border border-surface-200 dark:border-surface-700 rounded-md p-2.5">
              {bulkDeleteResult.skipped.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3">
                  <span className="font-medium text-surface-800 dark:text-surface-200 truncate">{s.name}</span>
                  <span className="text-surface-500 dark:text-surface-400 shrink-0">{s.reason}</span>
                </li>
              ))}
            </ul>
            <div className="flex justify-end pt-1">
              <button
                onClick={resetBulkDeleteResult}
                className="px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium rounded"
              >
                확인
              </button>
            </div>
          </div>
        </Modal>
      )}

      {showBulkUpload && (
        <div
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
          onClick={() => { if (!bulkUploading) { setShowBulkUpload(false); resetBulkUpload(); bulkAssign.reset(); } }}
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
                onClick={() => { if (!bulkUploading) { setShowBulkUpload(false); resetBulkUpload(); bulkAssign.reset(); } }}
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
                  <span className="shrink-0 w-6 h-6 rounded-full bg-primary-600 text-white text-xs font-semibold flex items-center justify-center">1</span>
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
                  <span className="shrink-0 w-6 h-6 rounded-full bg-primary-600 text-white text-xs font-semibold flex items-center justify-center">2</span>
                  <div className="flex-1 space-y-2">
                    <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">엑셀에 사업 정보 추가</p>
                    <p className="text-xs text-surface-500">
                      <strong className="text-surface-900 dark:text-surface-100">{labelOf(1)}은(는) 필수</strong>입니다. 같은 경로의 사업이 이미 있으면 건너뜁니다(아래 3단계에서 <strong>덮어쓰기</strong>를 켜면 기존 값 수정).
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
                            <th className="px-2 py-1.5 text-left font-medium">무료/유료</th>
                            <th className="px-2 py-1.5 text-left font-medium">목표 회수</th>
                            <th className="px-2 py-1.5 text-left font-medium">목표 실인원</th>
                            <th className="px-2 py-1.5 text-left font-medium">목표 연인원</th>
                            <th className="px-2 py-1.5 text-left font-medium">상태</th>
                          </tr>
                        </thead>
                        <tbody className="text-surface-700 dark:text-surface-300">
                          <tr>
                            {['교육사업', '평생교육', '어학교실', '한글교실', '기초반'].slice(0, maxLevel).map((v, i) => (
                              <td key={i} className="px-2 py-1.5">{v}</td>
                            ))}
                            <td className="px-2 py-1.5">무료</td>
                            <td className="px-2 py-1.5">50</td>
                            <td className="px-2 py-1.5">20</td>
                            <td className="px-2 py-1.5">600</td>
                            <td className="px-2 py-1.5">활성</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                    <p className="text-xs text-surface-500">
                      목표 회수·실인원·연인원 열은 숫자만 입력하세요 (비워두면 미설정).
                    </p>
                    <p className="text-xs text-surface-500">
                      무료/유료 열에는 <strong>무료</strong> 또는 <strong>유료</strong>를 입력하세요 (비워두면 무관).
                    </p>
                    <p className="text-xs text-surface-500">
                      상태 열에는 <strong>활성</strong> 또는 <strong>비활성</strong>을 입력하세요 (비워두면 활성).
                    </p>
                  </div>
                </div>

                <div className="border-t border-surface-200 dark:border-surface-700" />

                <div className="flex gap-3">
                  <span className="shrink-0 w-6 h-6 rounded-full bg-primary-600 text-white text-xs font-semibold flex items-center justify-center">3</span>
                  <div className="flex-1 space-y-2">
                    <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">엑셀 파일 업로드</p>

                    {/* 담당 지정 — 등록하면서 담당팀·담당자를 같이 넣는다 */}
                    <CategoryBulkAssignSection
                      assign={bulkAssign}
                      levelLabel={labelOf(1)}
                      disabled={bulkUploading}
                    />

                    {/* 추경 등 기존 사업 값 수정용 — upsert 모드 토글 */}
                    <label className="flex items-start gap-2.5 p-3 rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/20 cursor-pointer">
                      <input
                        type="checkbox"
                        className="mt-0.5 w-4 h-4 rounded border-surface-300 dark:border-surface-600 text-primary-600 focus:ring-primary-500"
                        checked={overwriteExisting}
                        disabled={bulkUploading}
                        onChange={(e) => setOverwriteExisting(e.target.checked)}
                      />
                      <span className="text-xs text-surface-700 dark:text-surface-300">
                        <strong className="text-surface-900 dark:text-surface-100">기존 사업 값도 함께 수정(덮어쓰기)</strong>
                        <br />
                        추경처럼 이미 등록된 사업의 목표치·무료유료·상태를 바꿀 때 체크하세요. 체크하면 같은 경로의 기존 사업은 건너뛰지 않고 <strong>값이 채워진 칸으로 덮어씁니다</strong> (빈 칸은 그대로 유지). 이름(단계) 열은 사업을 찾는 기준이라 바뀌지 않습니다.
                      </span>
                    </label>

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
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="rounded-lg border border-surface-200 dark:border-surface-700 p-3 text-center">
                    <p className="text-xs text-surface-500">신규 등록</p>
                    <p className="text-2xl font-semibold text-primary-600 dark:text-primary-400">
                      {bulkResult.success.filter((s) => s.action === 'create').length}
                    </p>
                  </div>
                  <div className="rounded-lg border border-surface-200 dark:border-surface-700 p-3 text-center">
                    <p className="text-xs text-surface-500">수정</p>
                    <p className={`text-2xl font-semibold ${bulkResult.updatedCount > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-surface-400'}`}>
                      {bulkResult.updatedCount}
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
                    onClick={() => { setShowBulkUpload(false); resetBulkUpload(); bulkAssign.reset(); }}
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
