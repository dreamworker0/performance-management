import { useState } from 'react';
import { useMyOrganization } from '../../hooks/useMyOrganization';
import { useAuth } from '../../hooks/useAuth';
import { useClientBulkUpload } from '../../hooks/useClientBulkUpload';
import ClientBulkRegisterModal from './ClientBulkRegisterModal';
import ClientDuplicateModal from './ClientDuplicateModal';
import ClientBulkUploadModal from './ClientBulkUploadModal';
import ClientCloseModal from './ClientCloseModal';
import ClientCreateModal from './ClientCreateModal';
import ClientFilterBar from './ClientFilterBar';
import ClientListView from './ClientListView';
import ClientDetailPanel from './ClientDetailPanel';
import { useClientManager } from './hooks/useClientManager';

export default function ClientManager() {
  const { organization } = useMyOrganization();
  const { userData } = useAuth();
  // 팀장은 담당 팀 사업의 이용자만 다룬다. 대량 일괄 등록·완전 삭제는 관리자 전용.
  const isTeamLeader = userData?.role === 'teamLeader';
  const policy = organization?.clientNumberPolicy ?? 'AUTO';
  const showClientNumber = policy !== 'HIDDEN';

  const {
    clients,
    loading,
    error,
    retry,
    search,
    setSearch,
    filters,
    applyFilter,
    clearFilters,
    selectedIds,
    toggleSelect,
    toggleSelectAll,
    clearSelection,
    allOnPageSelected,
    bulkProcessing,
    handleBulkClose,
    handleBulkDelete,
    currentPage,
    setCurrentPage,
    total,
    limit,
    load,
    handleSearchSubmit,
    selectedId,
    setSelectedId,
    detail,
    detailLoading,
    editMode,
    form,
    setForm,
    savingProfile,
    enterEdit,
    cancelEdit,
    handleProfileSave,
    nameDraft,
    setNameDraft,
    lookingUpDistrict,
    handleLookupDistrict,
    incomes,
    districts,
    ensureMastersLoaded,
    reactivate,
    handleCloseConfirm,
    handleDelete,
  } = useClientManager();

  // 신규 등록 모달
  const [showCreate, setShowCreate] = useState(false);
  async function openCreate() {
    await ensureMastersLoaded();
    setShowCreate(true);
  }

  // 종결 모달 (단건 / 일괄)
  const [showCloseModal, setShowCloseModal] = useState(false);
  const [showBulkCloseModal, setShowBulkCloseModal] = useState(false);

  // 일괄 등록 모달 — 표 입력 + 엑셀 붙여넣기 → 즉시 등록 (단일 화면)
  const [showBulkRegister, setShowBulkRegister] = useState(false);
  // 중복 이용자 정리 — 이름+생년월일이 같은 묶음을 합친다.
  const [showDuplicates, setShowDuplicates] = useState(false);

  // 일괄 업로드 (단계: 업로드 → 미리보기 → 확정 → 결과). 상태머신은 훅에 위임.
  const bulkUpload = useClientBulkUpload({ onSuccess: () => load(), extraFields: organization?.clientExtraFieldsDef ?? [] });
  const { setShowBulk, resetBulk } = bulkUpload;

  // 활성→종결은 모달을 띄우고, 종결→재활성화는 훅의 reactivate로 위임.
  function handleToggleStatus() {
    if (!detail) return;
    if (detail.status === 'active') {
      setShowCloseModal(true);
      return;
    }
    void reactivate();
  }

  async function onCloseConfirm(reason: string) {
    const ok = await handleCloseConfirm(reason);
    if (ok) setShowCloseModal(false);
  }

  async function onBulkCloseConfirm(reason: string) {
    const ok = await handleBulkClose(reason);
    if (ok) setShowBulkCloseModal(false);
  }

  return (
    <div className="p-4 space-y-4">
      {/* 휴대폰 폭에서는 단추 줄이 제목 아래로 내려가고 넘치면 다음 줄로 간다.
          예전에는 한 줄에 억지로 넣어 제목·단추 글자가 한 글자씩 세로로 쌓였다(2026-12 제보). */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 shrink-0 whitespace-nowrap">
          <h1 className="text-xl font-semibold text-surface-900 dark:text-surface-100">이용자 관리</h1>
          <span className="text-xs px-2 py-0.5 rounded-full bg-primary-100 text-primary-700 dark:bg-primary-900/30 dark:text-primary-300">
            {/* 페이지 길이가 아니라 조건에 맞는 전체 건수를 보여준다 */}
            {Object.keys(filters).length > 0 ? '조회' : '전체'}: {total}명
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* 대량 일괄 등록/업로드 — 기관 전역 작업이라 관리자 전용 */}
          {!isTeamLeader && (
            <>
              <button
                onClick={() => { resetBulk(); setShowBulk(true); }}
                className="inline-flex items-center gap-1.5 whitespace-nowrap px-4 py-2 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-900 dark:text-surface-100 text-sm font-medium rounded border border-surface-300 dark:border-surface-600"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5-5m0 0l5 5m-5-5v12" />
                </svg>
                일괄 업로드
              </button>
              <button
                onClick={async () => { await ensureMastersLoaded(); setShowBulkRegister(true); }}
                className="inline-flex items-center gap-1.5 whitespace-nowrap px-4 py-2 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-900 dark:text-surface-100 text-sm font-medium rounded border border-surface-300 dark:border-surface-600"
                title="표에 직접 입력하거나 엑셀에서 셀 단위로 붙여넣기"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                일괄 등록
              </button>
              {/* 중복 정리 — 기관 전체 이용자를 훑고 되돌리기 어려운 작업이라 관리자 전용 */}
              <button
                onClick={() => setShowDuplicates(true)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap px-4 py-2 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-900 dark:text-surface-100 text-sm font-medium rounded border border-surface-300 dark:border-surface-600"
                title="이름과 생년월일이 같은 이용자를 찾아 합칩니다"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7a4 4 0 118 0 4 4 0 01-8 0zM4 21v-2a4 4 0 014-4h8a4 4 0 014 4v2" />
                </svg>
                중복 정리
              </button>
            </>
          )}
          <button
            onClick={openCreate}
            className="whitespace-nowrap px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium rounded"
          >
            + 신규 등록
          </button>
        </div>
      </div>
      <p className="text-sm text-surface-600 dark:text-surface-400">
        등록된 이용자를 조회하고 새 이용자를 등록합니다.
      </p>

      <div className="space-y-2">
        <form onSubmit={handleSearchSubmit}>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onBlur={() => { setCurrentPage(1); load(1); }}
            placeholder={showClientNumber ? '이름, 이용자번호, 연락처(뒷자리 4개)로 검색' : '이름, 연락처(뒷자리 4개)로 검색'}
            className="w-full px-4 py-2.5 border border-surface-300 dark:border-surface-600 rounded-lg bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          />
        </form>

        <ClientFilterBar
          filters={filters}
          applyFilter={applyFilter}
          clearFilters={clearFilters}
          districts={districts}
          incomes={incomes}
        />
      </div>

      {/* 선택 시에만 뜨는 일괄 액션 바 */}
      {selectedIds.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-lg border border-primary-200 dark:border-primary-800 bg-primary-50 dark:bg-primary-900/20">
          <span className="text-sm font-medium text-primary-700 dark:text-primary-300">
            {selectedIds.size}명 선택됨
          </span>
          <div className="flex-1" />
          <button
            type="button"
            onClick={() => setShowBulkCloseModal(true)}
            disabled={bulkProcessing}
            className="px-3 py-2 min-h-[44px] bg-white dark:bg-surface-800 border border-surface-300 dark:border-surface-600 hover:bg-surface-50 dark:hover:bg-surface-700 disabled:opacity-50 text-sm font-medium rounded"
          >
            선택 종결
          </button>
          {/* 완전 삭제는 단건과 같이 관리자 전용 */}
          {!isTeamLeader && (
            <button
              type="button"
              onClick={() => void handleBulkDelete()}
              disabled={bulkProcessing}
              className="px-3 py-2 min-h-[44px] bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-sm font-medium rounded"
            >
              선택 삭제
            </button>
          )}
          <button
            type="button"
            onClick={clearSelection}
            disabled={bulkProcessing}
            className="px-3 py-2 min-h-[44px] text-sm text-surface-600 dark:text-surface-300 hover:text-surface-900 dark:hover:text-surface-100 disabled:opacity-50"
          >
            선택 해제
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_400px] gap-4">
        {/* 좌측: 카드 리스트 */}
        <ClientListView
          clients={clients}
          loading={loading}
          error={error}
          retry={retry}
          selectedId={selectedId}
          setSelectedId={setSelectedId}
          currentPage={currentPage}
          setCurrentPage={setCurrentPage}
          total={total}
          limit={limit}
          load={load}
          showClientNumber={showClientNumber}
          selectedIds={selectedIds}
          toggleSelect={toggleSelect}
          allOnPageSelected={allOnPageSelected}
          toggleSelectAll={toggleSelectAll}
        />

        {/* 우측: 상세 패널 */}
        <aside className="lg:sticky lg:top-4 lg:self-start lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto">
          <ClientDetailPanel
            selectedId={selectedId}
            setSelectedId={setSelectedId}
            detail={detail}
            detailLoading={detailLoading}
            showClientNumber={showClientNumber}
            isTeamLeader={isTeamLeader}
            extraFields={organization?.clientExtraFieldsDef ?? []}
            editMode={editMode}
            form={form}
            setForm={setForm}
            savingProfile={savingProfile}
            enterEdit={enterEdit}
            cancelEdit={cancelEdit}
            handleProfileSave={handleProfileSave}
            nameDraft={nameDraft}
            setNameDraft={setNameDraft}
            incomes={incomes}
            lookingUpDistrict={lookingUpDistrict}
            handleLookupDistrict={handleLookupDistrict}
            handleToggleStatus={handleToggleStatus}
            handleDelete={handleDelete}
          />
        </aside>
      </div>

      <ClientCreateModal
        open={showCreate}
        onClose={() => setShowCreate(false)}
        onCreated={(id) => { setShowCreate(false); void load(1); setSelectedId(id); }}
        policy={policy}
        incomes={incomes}
        extraFields={organization?.clientExtraFieldsDef ?? []}
      />

      <ClientCloseModal
        open={showCloseModal}
        onClose={() => setShowCloseModal(false)}
        onConfirm={onCloseConfirm}
      />

      <ClientCloseModal
        open={showBulkCloseModal}
        onClose={() => setShowBulkCloseModal(false)}
        onConfirm={onBulkCloseConfirm}
        title={`이용자 일괄 종결 (${selectedIds.size}명)`}
        description="선택한 이용자를 같은 사유로 종결합니다. 이미 종결됐거나 담당 사업 밖인 이용자는 건별로 사유가 표시됩니다."
      />

      {/* 일괄 등록 모달 — 표 입력 + 엑셀 셀 단위 붙여넣기 (단일 화면) */}
      <ClientBulkRegisterModal
        open={showBulkRegister}
        onClose={() => setShowBulkRegister(false)}
        incomes={incomes}
        onCreated={() => { void load(1); }}
      />

      <ClientDuplicateModal
        open={showDuplicates}
        onClose={() => setShowDuplicates(false)}
        onMerged={() => { void load(1); }}
      />


      <ClientBulkUploadModal
        bulkUpload={bulkUpload}
        policy={policy}
        extraFields={organization?.clientExtraFieldsDef ?? []}
      />
    </div>
  );
}
