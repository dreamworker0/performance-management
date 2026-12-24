import React from 'react';
import EmptyDetailPanel from '../common/EmptyDetailPanel';
import { usePartnerManager } from '../../hooks/usePartnerManager';
import { useAuth } from '../../hooks/useAuth';
import { resolveEffectiveRole } from '../../lib/saTestMode';
import { Section, InfoRow, EditField } from './PartnerManagerHelpers';
import { PartnerCreateModal } from './PartnerCreateModal';
import { formatPhoneNumber } from '../../hooks/useOrgApplication';
import ListStateView from '../common/ListStateView';
import PhoneContact from '../common/PhoneContact';
import { PartnerTypePicker } from './PartnerTypePicker';
import { PartnerMergeModal } from './PartnerMergeModal';
import { partnerTypeNames } from '../../types/partner';

type ActiveFilter = 'all' | 'active' | 'inactive';

export default function PartnerManager() {
  const {
    partners,
    types,
    loading,
    error,
    retry,
    activeFilter,
    setActiveFilter,
    search,
    setSearch,
    showForm,
    form,
    setForm,
    selectedId,
    setSelectedId,
    editMode,
    setEditMode,
    editForm,
    setEditForm,
    saving,
    detail,
    load,
    openCreate,
    closeForm,
    handleCreateSubmit,
    enterEdit,
    cancelEdit,
    handleSaveEdit,
    handleDelete,
    showMerge,
    openMerge,
    closeMerge,
    handleMerged,
  } = usePartnerManager();

  // 서버와 같은 기준으로 버튼을 고른다 — 눌러도 403이 나는 버튼은 보여주지 않는다.
  // 등록·수정은 단체 관리 "쓰기" 권한, 합치기·삭제는 관리자만(api/src/routes/partners.ts).
  const { userData, isSuperAdmin, getPagePermission } = useAuth();
  const role = resolveEffectiveRole(userData?.role, isSuperAdmin);
  const isAdmin = role === 'admin' || role === 'superAdmin';
  const canWrite = isAdmin || role === 'teamLeader' || getPagePermission('partners') === 'write';

  return (
    <div className="p-4 space-y-4">
      {/* 상단 헤더 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 shrink-0 whitespace-nowrap">
          <h1 className="text-xl font-semibold text-surface-900 dark:text-surface-100">단체 관리</h1>
          <span className="badge-primary text-xs">
            전체: {partners.length}개
          </span>
        </div>
        {canWrite && (
          <button
            onClick={openCreate}
            disabled={types.length === 0}
            className="whitespace-nowrap px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium rounded"
            title={types.length === 0 ? '마스터 데이터에서 단체유형을 먼저 등록해주세요.' : ''}
          >
            + 신규 등록
          </button>
        )}
      </div>

      <p className="text-sm text-surface-600 dark:text-surface-400">
        협력 단체(교회·봉사단체·학교·기업 등)를 등록·관리합니다. 단체 실적(PARTNER 유형)에 사용됩니다.
      </p>

      {types.length === 0 && (
        <div className="p-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 text-sm text-amber-800 dark:text-amber-300 rounded">
          단체유형이 없습니다. <a href="/admin/master" className="underline">마스터 데이터</a>에서 먼저 등록해주세요.
        </div>
      )}

      {/* 필터 및 검색 바 */}
      <div className="flex flex-wrap gap-2 items-center">
        <div className="flex gap-1 bg-surface-100 dark:bg-surface-800 p-1 rounded">
          {(['active', 'inactive', 'all'] as ActiveFilter[]).map((s) => (
            <button
              key={s}
              onClick={() => setActiveFilter(s)}
              className={`px-3 py-1.5 text-xs font-medium rounded ${
                activeFilter === s
                  ? 'bg-white dark:bg-surface-700 text-surface-900 dark:text-surface-100 shadow-sm'
                  : 'text-surface-600 dark:text-surface-400 hover:text-surface-900 dark:hover:text-surface-200'
              }`}
            >
              {s === 'active' ? '활성' : s === 'inactive' ? '비활성' : '전체'}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => { e.preventDefault(); load(); }}
          className="flex gap-2 flex-1 min-w-[240px]"
        >
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onBlur={() => load()}
            placeholder="단체명으로 검색"
            className="flex-1 px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          />
          <button
            type="submit"
            className="px-3 py-2 bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 text-surface-900 dark:text-surface-100 text-sm font-medium rounded"
          >
            검색
          </button>
        </form>
      </div>

      {/* 좌우 분할 모던 레이아웃 */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_380px] gap-4">
        {/* 좌측: 카드형 리스트 */}
        <div className="space-y-2">
          <ListStateView
            loading={loading}
            error={error}
            isEmpty={partners.length === 0}
            emptyMessage="조회된 단체가 없습니다."
            onRetry={retry}
          >
            {partners.map((p) => {
              const isSelected = p.id === selectedId;
              return (
                <button
                  key={p.id}
                  onClick={() => { setSelectedId(p.id); setEditMode('none'); }}
                  className={`w-full text-left px-4 py-3 rounded-lg border transition-colors ${
                    isSelected
                      ? 'border-primary-500 bg-primary-50 dark:bg-primary-900/20'
                      : 'border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 hover:bg-surface-50 dark:hover:bg-surface-800/50'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-surface-200 dark:bg-surface-700 flex items-center justify-center text-base font-medium text-surface-700 dark:text-surface-200 shrink-0 select-none">
                      {p.name.slice(0, 1)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">{p.name}</p>
                        {p.partnerTypes.map((t) => (
                          <span key={t.id} className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-accent-50 text-accent-700 dark:bg-accent-950/40 dark:text-accent-300 border border-accent-100/50 dark:border-accent-900/30 select-none">
                            {t.name}
                          </span>
                        ))}
                      </div>
                      <p className="text-xs text-surface-500 mt-0.5 truncate">
                        {p.contactName ? `담당자: ${p.contactName}` : '담당자 없음'}
                        {p.phone && ` · ${p.phone}`}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 ${
                        p.isActive ? 'badge-success' : 'badge-neutral'
                      }`}
                    >
                      {p.isActive ? '활성' : '비활성'}
                    </span>
                  </div>
                </button>
              );
            })}
          </ListStateView>
        </div>

        {/* 우측: sticky 상세 정보 패널 */}
        <aside className="lg:sticky lg:top-4 lg:self-start">
          {!selectedId ? (
            <EmptyDetailPanel
              title="단체 정보"
              description={`왼쪽 목록에서 단체를 선택하면\n상세 정보가 표시됩니다`}
              type="partner"
            />
          ) : !detail ? (
            <div className="border border-surface-200 dark:border-surface-700 rounded-lg p-6 min-h-[400px] flex items-center justify-center">
              <p className="text-sm text-surface-500">불러오는 중...</p>
            </div>
          ) : (
            <form onSubmit={handleSaveEdit} className="border border-surface-200 dark:border-surface-700 rounded-lg bg-white dark:bg-surface-900 overflow-hidden">
              {/* 헤더 */}
              <div className="flex items-center justify-between px-4 py-3 border-b border-surface-200 dark:border-surface-700">
                <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">단체 정보</p>
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  className="text-surface-400 hover:text-surface-600 dark:hover:text-surface-200"
                  title="닫기"
                >
                  ×
                </button>
              </div>

              {/* 본문 */}
              <div className="p-4 space-y-5 max-h-[calc(100vh_-_180px)] overflow-y-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
                {/* 아바타 및 이름 */}
                <div className="flex flex-col items-center text-center">
                  <div className="w-20 h-20 rounded-full bg-surface-200 dark:bg-surface-700 flex items-center justify-center text-2xl font-medium text-surface-700 dark:text-surface-200">
                    {detail.name.slice(0, 1)}
                  </div>
                  <p className="text-base font-semibold text-surface-900 dark:text-surface-100 mt-2">
                    {detail.name}
                  </p>
                  <p className="font-mono text-xs text-surface-500 mt-0.5">{partnerTypeNames(detail) || '유형 없음'}</p>

                  {/* 통합 편집 버튼 */}
                  <div className="mt-3 w-full flex justify-end">
                    {editMode === 'edit' ? (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={cancelEdit}
                          disabled={saving}
                          className="text-xs px-3 py-1.5 bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 text-surface-900 dark:text-surface-100 rounded disabled:opacity-50 font-medium transition-colors"
                        >
                          취소
                        </button>
                        <button
                          type="submit"
                          disabled={saving}
                          className="text-xs px-3 py-1.5 bg-primary-600 hover:bg-primary-700 text-white rounded disabled:opacity-50 font-medium transition-colors"
                        >
                          {saving ? '저장 중...' : '저장'}
                        </button>
                      </div>
                    ) : canWrite && (
                      <button
                        type="button"
                        onClick={enterEdit}
                        className="text-xs px-3 py-1.5 bg-primary-600 hover:bg-primary-700 text-white rounded font-medium flex items-center gap-1.5 transition-colors"
                      >
                        ✎ 정보 수정
                      </button>
                    )}
                  </div>
                </div>

                {/* 기본 정보 */}
                <Section title="기본 정보">
                  {editMode === 'edit' ? (
                    <div className="grid grid-cols-2 gap-3">
                      <EditField label="단체명" colSpan>
                        <input
                          type="text"
                          value={editForm.name}
                          onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                          className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
                        />
                      </EditField>
                      <EditField label="단체유형 (여러 개 고를 수 있습니다)" colSpan>
                        <PartnerTypePicker
                          types={types}
                          value={editForm.partnerTypeIds}
                          onChange={(ids) => setEditForm({ ...editForm, partnerTypeIds: ids })}
                        />
                      </EditField>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-3">
                      <InfoRow label="단체명" value={detail.name} />
                      <InfoRow label="단체유형" value={partnerTypeNames(detail) || '-'} />
                    </div>
                  )}
                </Section>

                {/* 담당자 정보 */}
                <Section title="담당자 정보">
                  {editMode === 'edit' ? (
                    <div className="grid grid-cols-2 gap-3">
                      <EditField label="담당자명">
                        <input
                          type="text"
                          value={editForm.contactName ?? ''}
                          onChange={(e) => setEditForm({ ...editForm, contactName: e.target.value })}
                          className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
                        />
                      </EditField>
                      <EditField label="연락처">
                        <input
                          type="text"
                          value={editForm.phone ?? ''}
                          onChange={(e) => setEditForm({ ...editForm, phone: formatPhoneNumber(e.target.value) })}
                          className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
                        />
                      </EditField>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-3">
                      <InfoRow label="담당자명" value={detail.contactName ?? '-'} />
                      <InfoRow label="연락처" value={<PhoneContact phone={detail.phone} />} />
                    </div>
                  )}
                </Section>

                {/* 상태 */}
                <Section title="상태 및 설정">
                  {editMode === 'edit' ? (
                    <div className="grid grid-cols-2 gap-3">
                      <EditField label="활성 상태" colSpan>
                        <label className="flex items-center gap-2 text-sm select-none py-1">
                          <input
                            type="checkbox"
                            checked={editForm.isActive}
                            onChange={(e) => setEditForm({ ...editForm, isActive: e.target.checked })}
                          />
                          <span className="text-surface-700 dark:text-surface-300">활성 단체로 노출</span>
                        </label>
                      </EditField>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-3">
                      <InfoRow
                        label="활성 상태"
                        value={
                          <span className={`inline-flex items-center gap-1 text-xs ${detail.isActive ? 'text-green-700 dark:text-green-300' : 'text-surface-500'}`}>
                            <span className={`w-2 h-2 rounded-full ${detail.isActive ? 'bg-green-500' : 'bg-surface-400'}`} />
                            {detail.isActive ? '활성' : '비활성'}
                          </span>
                        }
                      />
                    </div>
                  )}
                </Section>

                {/* 같은 단체를 유형마다 따로 등록해 둔 것을 하나로 합친다 */}
                {isAdmin && editMode !== 'edit' && (
                  <button
                    type="button"
                    onClick={openMerge}
                    className="w-full mt-4 min-h-12 px-3 text-sm font-medium rounded border border-surface-300 dark:border-surface-600 text-surface-700 dark:text-surface-200 hover:bg-surface-50 dark:hover:bg-surface-800 transition-all"
                  >
                    다른 단체와 합치기
                  </button>
                )}

                {/* 위험 액션: 삭제 버튼 */}
                {isAdmin && editMode !== 'edit' && (
                  <button
                    type="button"
                    onClick={handleDelete}
                    className="w-full mt-4 px-3 py-2 text-sm font-medium rounded border border-red-300 dark:border-red-800/60 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-900/20 transition-all"
                  >
                    단체 삭제
                  </button>
                )}
              </div>
            </form>
          )}
        </aside>
      </div>

      {/* 신규 등록 모달 다이얼로그 */}
      {showForm && (
        <PartnerCreateModal
          form={form}
          setForm={setForm}
          types={types}
          onSubmit={handleCreateSubmit}
          onClose={closeForm}
        />
      )}

      {/* 다른 단체와 합치기 — 지금 보고 있는 단체가 남는다 */}
      {showMerge && detail && (
        <PartnerMergeModal keep={detail} onClose={closeMerge} onMerged={handleMerged} />
      )}
    </div>
  );
}
