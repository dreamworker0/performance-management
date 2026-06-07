import { useState } from 'react';
import type { Gender } from '../../types/client';
import { GENDER_LABEL, computeAge } from '../../types/client';
import { useMyOrganization } from '../../hooks/useMyOrganization';
import { useAuth } from '../../hooks/useAuth';
import { formatPhoneNumber } from '../../hooks/useOrgApplication';
import { useClientBulkUpload } from '../../hooks/useClientBulkUpload';
import ClientBulkRegisterModal from './ClientBulkRegisterModal';
import ClientBulkUploadModal from './ClientBulkUploadModal';
import ClientCloseModal from './ClientCloseModal';
import ClientCreateModal from './ClientCreateModal';
import { Section, InfoRow, EditField, StatusHistory } from './ClientDetailHelpers';
import EmptyDetailPanel from '../common/EmptyDetailPanel';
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
    search,
    setSearch,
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
    pendingDisability,
    setPendingDisability,
    enterEdit,
    cancelEdit,
    handleProfileSave,
    handleAddDisability,
    handleRemoveDisability,
    lookingUpDistrict,
    handleLookupDistrict,
    incomes,
    disabilityTypes,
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

  // 종결 모달
  const [showCloseModal, setShowCloseModal] = useState(false);

  // 일괄 등록 모달 — 표 입력 + 엑셀 붙여넣기 → 즉시 등록 (단일 화면)
  const [showBulkRegister, setShowBulkRegister] = useState(false);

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

  return (
    <div className="p-4 space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-semibold text-surface-900 dark:text-surface-100">이용자 관리</h1>
          <span className="text-xs px-2 py-0.5 rounded-full bg-primary-100 text-primary-700 dark:bg-primary-900/30 dark:text-primary-300">
            전체: {clients.length}명
          </span>
        </div>
        <div className="flex items-center gap-2">
          {/* 대량 일괄 등록/업로드 — 기관 전역 작업이라 관리자 전용 */}
          {!isTeamLeader && (
            <>
              <button
                onClick={() => { resetBulk(); setShowBulk(true); }}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-900 dark:text-surface-100 text-sm font-medium rounded border border-surface-300 dark:border-surface-600"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5-5m0 0l5 5m-5-5v12" />
                </svg>
                일괄 업로드
              </button>
              <button
                onClick={async () => { await ensureMastersLoaded(); setShowBulkRegister(true); }}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-900 dark:text-surface-100 text-sm font-medium rounded border border-surface-300 dark:border-surface-600"
                title="표에 직접 입력하거나 엑셀에서 셀 단위로 붙여넣기"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                일괄 등록
              </button>
            </>
          )}
          <button
            onClick={openCreate}
            className="px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium rounded"
          >
            + 신규 등록
          </button>
        </div>
      </div>
      <p className="text-sm text-surface-600 dark:text-surface-400">
        등록된 이용자를 조회하고 새 이용자를 등록합니다.
      </p>

      <form onSubmit={handleSearchSubmit}>
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onBlur={() => { setCurrentPage(1); load(1); }}
          placeholder={showClientNumber ? '이름 또는 이용자번호로 검색' : '이름으로 검색'}
          className="w-full px-4 py-2.5 border border-surface-300 dark:border-surface-600 rounded-lg bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
        />
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_400px] gap-4">
        {/* 좌측: 카드 리스트 */}
        <div className="space-y-2">
          {loading ? (
            <p className="text-sm text-surface-500">불러오는 중...</p>
          ) : clients.length === 0 ? (
            <p className="text-sm text-surface-500">조회된 이용자가 없습니다.</p>
          ) : (
            clients.map((c, idx) => {
              const age = computeAge(c.profile?.birthDate);
              const isSelected = c.id === selectedId;
              const rowNumber = (currentPage - 1) * limit + idx + 1;
              return (
                <button
                  key={c.id}
                  onClick={() => setSelectedId(c.id)}
                  className={`w-full text-left px-4 py-3 rounded-lg border transition-colors ${
                    isSelected
                      ? 'border-primary-500 bg-primary-50 dark:bg-primary-900/20'
                      : 'border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 hover:bg-surface-50 dark:hover:bg-surface-800/50'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-medium text-surface-400 dark:text-surface-500 tabular-nums w-6 text-right flex-shrink-0">
                      {rowNumber}
                    </span>
                    <div className="w-10 h-10 rounded-full bg-surface-200 dark:bg-surface-700 flex items-center justify-center text-base font-medium text-surface-700 dark:text-surface-200 flex-shrink-0">
                      {c.name.slice(0, 1)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">{c.name}</p>
                      <p className="text-xs text-surface-500 mt-0.5 truncate">
                        {showClientNumber && <span className="font-mono">{c.clientNumber}</span>}
                        {c.profile?.birthDate && (
                          <>{showClientNumber && ' · '}{c.profile.birthDate.slice(0, 10)}{age !== null ? ` (만 ${age}세)` : ''}</>
                        )}
                        {c.profile?.gender && <> · {GENDER_LABEL[c.profile.gender]}</>}
                        {c.profile?.phone && <> · {c.profile.phone}</>}
                        {c.profile?.adminDistrict?.name && <> · {c.profile.adminDistrict.name}</>}
                        {c.profile?.incomeBracket?.name && <> · {c.profile.incomeBracket.name}</>}
                        <> · 등록: {new Date(c.createdAt).toLocaleDateString('ko-KR')}</>
                      </p>
                    </div>
                    <span
                      className={`text-xs px-2 py-0.5 rounded-full flex-shrink-0 ${
                        c.status === 'active'
                          ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300'
                          : 'bg-surface-200 text-surface-600 dark:bg-surface-700 dark:text-surface-300'
                      }`}
                    >
                      {c.status === 'active' ? '활성' : '종결'}
                    </span>
                  </div>
                </button>
              );
            })
          )}
          
          {/* 모던 프리미엄 페이지네이션 컨트롤 */}
          {total > limit && (
            <div className="flex items-center justify-between pt-4 border-t border-surface-200/50 dark:border-surface-800/50 mt-4 select-none animate-fade-in">
              <span className="text-xs font-medium text-surface-500 dark:text-surface-400">
                전체 {total}명 중 {(currentPage - 1) * limit + 1}-{Math.min(currentPage * limit, total)}명
              </span>
              <div className="flex items-center gap-1.5">
                {/* 이전 페이지 버튼 */}
                <button
                  type="button"
                  disabled={currentPage === 1}
                  onClick={() => {
                    const prev = Math.max(1, currentPage - 1);
                    setCurrentPage(prev);
                    load(prev);
                  }}
                  className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 text-surface-600 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-700 disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-200"
                  aria-label="이전 페이지"
                  style={{ minHeight: '44px', minWidth: '44px' }}
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
                  </svg>
                </button>

                {/* 페이지 번호 동적 생성 및 매핑 */}
                {(() => {
                  const totalPages = Math.ceil(total / limit);
                  const pages: (number | string)[] = [];
                  const range = 2; // 현재 페이지 앞뒤로 보여줄 범위

                  for (let i = 1; i <= totalPages; i++) {
                    if (
                      i === 1 ||
                      i === totalPages ||
                      (i >= currentPage - range && i <= currentPage + range)
                    ) {
                      pages.push(i);
                    } else if (
                      pages[pages.length - 1] !== '...'
                    ) {
                      pages.push('...');
                    }
                  }

                  return pages.map((p, idx) => {
                    if (p === '...') {
                      return (
                        <span
                          key={`ellipsis-${idx}`}
                          className="w-9 h-9 flex items-center justify-center text-xs font-semibold text-surface-400"
                        >
                          •••
                        </span>
                      );
                    }
                    const isPageSelected = p === currentPage;
                    return (
                      <button
                        key={`page-${p}`}
                        type="button"
                        onClick={() => {
                          setCurrentPage(p as number);
                          load(p as number);
                        }}
                        className={`w-9 h-9 flex items-center justify-center text-xs font-semibold rounded-lg transition-all duration-200 ${
                          isPageSelected
                            ? 'bg-primary-600 text-white shadow-md shadow-primary-500/20'
                            : 'border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 text-surface-600 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-700'
                        }`}
                        style={{ minHeight: '44px', minWidth: '44px' }} // 모바일 터치 타겟 최소 규격 확보
                      >
                        {p}
                      </button>
                    );
                  });
                })()}

                {/* 다음 페이지 버튼 */}
                <button
                  type="button"
                  disabled={currentPage >= Math.ceil(total / limit)}
                  onClick={() => {
                    const totalPages = Math.ceil(total / limit);
                    const next = Math.min(totalPages, currentPage + 1);
                    setCurrentPage(next);
                    load(next);
                  }}
                  className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 text-surface-600 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-700 disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-200"
                  aria-label="다음 페이지"
                  style={{ minHeight: '44px', minWidth: '44px' }}
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
                  </svg>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* 우측: 상세 패널 */}
        <aside className="lg:sticky lg:top-4 lg:self-start">
          {!selectedId ? (
            <EmptyDetailPanel
              title="이용자 정보"
              description={`왼쪽 목록에서 이용자를 선택하면\n상세 정보가 표시됩니다`}
              type="client"
            />
          ) : detailLoading || !detail ? (
            <div className="border border-surface-200 dark:border-surface-700 rounded-lg p-6 min-h-[400px] flex items-center justify-center">
              <p className="text-sm text-surface-500">불러오는 중...</p>
            </div>
          ) : (
            <div className="border border-surface-200 dark:border-surface-700 rounded-lg bg-white dark:bg-surface-900 overflow-hidden">
              {/* 헤더 */}
              <div className="flex items-center justify-between px-4 py-3 border-b border-surface-200 dark:border-surface-700">
                <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">이용자 정보</p>
                <button
                  onClick={() => setSelectedId(null)}
                  className="text-surface-400 hover:text-surface-600 dark:hover:text-surface-200"
                  title="닫기"
                >
                  ×
                </button>
              </div>

              <div className="p-4 space-y-5 max-h-[calc(100vh-180px)] overflow-y-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
                {/* 아바타 + 이름 */}
                <div className="flex flex-col items-center text-center">
                  <div className="w-20 h-20 rounded-full bg-surface-200 dark:bg-surface-700 flex items-center justify-center text-2xl font-medium text-surface-700 dark:text-surface-200">
                    {detail.name.slice(0, 1)}
                  </div>
                  <p className="text-base font-semibold text-surface-900 dark:text-surface-100 mt-2">
                    {detail.name}
                  </p>
                  {showClientNumber && (
                    <p className="font-mono text-xs text-surface-500 mt-0.5">{detail.clientNumber}</p>
                  )}
                  
                  {/* 통합 편집 버튼 */}
                  <div className="mt-3 w-full flex justify-end">
                    {editMode === 'edit' ? (
                      <div className="flex gap-2">
                        <button
                          onClick={cancelEdit}
                          disabled={savingProfile}
                          className="text-xs px-3 py-1.5 bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 text-surface-900 dark:text-surface-100 rounded disabled:opacity-50 font-medium transition-colors"
                        >
                          취소
                        </button>
                        <button
                          onClick={handleProfileSave}
                          disabled={savingProfile}
                          className="text-xs px-3 py-1.5 bg-primary-600 hover:bg-primary-700 text-white rounded disabled:opacity-50 font-medium transition-colors"
                        >
                          {savingProfile ? '저장 중...' : '저장'}
                        </button>
                      </div>
                    ) : (
                      <button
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
                      <EditField label="생년월일">
                        <input
                          type="date"
                          value={form.birthDate ?? ''}
                          onChange={(e) => setForm({ ...form, birthDate: e.target.value || null })}
                          className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
                        />
                      </EditField>
                      <EditField label="성별">
                        <select
                          value={form.gender ?? ''}
                          onChange={(e) => setForm({ ...form, gender: (e.target.value || null) as Gender | null })}
                          className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
                        >
                          <option value="">선택 안 함</option>
                          <option value="male">남</option>
                          <option value="female">여</option>
                          <option value="other">기타</option>
                        </select>
                      </EditField>
                      <EditField label="연락처" colSpan>
                        <input
                          type="text"
                          value={form.phone ?? ''}
                          onChange={(e) => setForm({ ...form, phone: formatPhoneNumber(e.target.value) || null })}
                          placeholder="010-0000-0000"
                          className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
                        />
                      </EditField>
                      <div className="col-span-2">
                        <p className="text-xs text-surface-500 mb-1">장애유형</p>
                        <div className="flex flex-wrap gap-1 mb-2">
                          {detail.disabilities.length === 0 ? (
                            <span className="text-xs text-surface-400">등록된 장애유형 없음</span>
                          ) : (
                            detail.disabilities.map((d) => (
                              <span
                                key={d.disabilityTypeId}
                                className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-primary-100 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300"
                              >
                                {d.disabilityType.name}
                                <button
                                  onClick={() => handleRemoveDisability(d.disabilityTypeId)}
                                  className="hover:bg-primary-200 dark:hover:bg-primary-800/50 rounded-full w-4 h-4 flex items-center justify-center"
                                  title="제거"
                                >
                                  ×
                                </button>
                              </span>
                            ))
                          )}
                        </div>
                        {(() => {
                          const registered = new Set(detail.disabilities.map((d) => d.disabilityTypeId));
                          const available = disabilityTypes.filter((t) => !registered.has(t.id));
                          if (available.length === 0) return null;
                          return (
                            <div className="flex gap-2">
                              <select
                                value={pendingDisability}
                                onChange={(e) => setPendingDisability(e.target.value)}
                                className="flex-1 px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
                              >
                                <option value="">장애유형 선택...</option>
                                {available.map((t) => (
                                  <option key={t.id} value={t.id}>{t.name}</option>
                                ))}
                              </select>
                              <button
                                onClick={handleAddDisability}
                                disabled={!pendingDisability}
                                className="px-3 py-1 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-xs font-medium rounded"
                              >
                                추가
                              </button>
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-3">
                      <InfoRow label="생년월일" value={detail.profile?.birthDate ? detail.profile.birthDate.slice(0, 10) : '-'} />
                      <InfoRow label="성별" value={detail.profile?.gender ? GENDER_LABEL[detail.profile.gender] : '-'} />
                      <InfoRow label="만 나이" value={computeAge(detail.profile?.birthDate) ?? '-'} />
                      <InfoRow label="연락처" value={detail.profile?.phone ?? '-'} />
                      <div className="col-span-2">
                        <p className="text-xs text-surface-500 mb-0.5">장애유형</p>
                        <div className="flex flex-wrap gap-1">
                          {detail.disabilities.length === 0 ? (
                            <span className="text-sm text-surface-400">-</span>
                          ) : (
                            detail.disabilities.map((d) => (
                              <span
                                key={d.disabilityTypeId}
                                className="text-xs px-2 py-0.5 rounded-full bg-primary-100 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300"
                              >
                                {d.disabilityType.name}
                              </span>
                            ))
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </Section>

                {/* 추가 정보 */}
                <Section title="">
                  {editMode === 'edit' ? (
                    <div className="grid grid-cols-2 gap-3">
                      <EditField label="주소" colSpan>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={form.address ?? ''}
                            onChange={(e) => setForm({ ...form, address: e.target.value || null })}
                            onBlur={() => handleLookupDistrict(true)}
                            placeholder="예: 인천광역시 미추홀구 주안로 100"
                            className="flex-1 px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
                          />
                          <button
                            type="button"
                            onClick={() => handleLookupDistrict(false)}
                            disabled={lookingUpDistrict || !(form.address ?? '').trim()}
                            className="flex-shrink-0 px-3 py-1 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300 text-xs font-medium rounded border border-surface-300 dark:border-surface-600 disabled:opacity-50"
                            title="주소로 행정동 다시 찾기"
                          >
                            {lookingUpDistrict ? '찾는 중...' : '다시 찾기'}
                          </button>
                        </div>
                      </EditField>
                      <EditField label="행정동">
                        {/* 주소 blur 시 Kakao로 자동 채움. 결과가 잘못되면 직접 수정 가능. */}
                        <input
                          type="text"
                          value={form.adminDistrictName ?? ''}
                          onChange={(e) =>
                            setForm({ ...form, adminDistrictName: e.target.value || null })
                          }
                          placeholder={lookingUpDistrict ? '찾는 중...' : '주소 입력 시 자동 추론'}
                          className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
                        />
                      </EditField>
                      <EditField label="소득구분">
                        <select
                          value={form.incomeBracketId ?? ''}
                          onChange={(e) => setForm({ ...form, incomeBracketId: e.target.value || null })}
                          className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
                        >
                          <option value="">선택 안 함</option>
                          {incomes.map((i) => (
                            <option key={i.id} value={i.id}>{i.name}</option>
                          ))}
                        </select>
                      </EditField>
                      <EditField label="메모" colSpan>
                        <textarea
                          value={form.note ?? ''}
                          onChange={(e) => setForm({ ...form, note: e.target.value || null })}
                          rows={2}
                          className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
                        />
                      </EditField>
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-2 gap-3">
                        <div className="col-span-2">
                          <InfoRow label="주소" value={detail.profile?.address ?? '-'} />
                        </div>
                        <InfoRow label="행정동" value={detail.profile?.adminDistrict?.name ?? '-'} />
                        <InfoRow label="소득구분" value={detail.profile?.incomeBracket?.name ?? '-'} />
                        <InfoRow
                          label="상태"
                          value={
                            <span
                              className={`inline-flex items-center gap-1 text-xs ${
                                detail.status === 'active'
                                  ? 'text-green-700 dark:text-green-300'
                                  : 'text-surface-500'
                              }`}
                            >
                              <span className={`w-2 h-2 rounded-full ${detail.status === 'active' ? 'bg-green-500' : 'bg-surface-400'}`} />
                              {detail.status === 'active' ? '활성' : '종결'}
                            </span>
                          }
                        />
                        <InfoRow label="등록일자" value={new Date(detail.createdAt).toLocaleDateString('ko-KR')} />
                      </div>
                      <StatusHistory detail={detail} />
                    </>
                  )}
                </Section>

                {/* 기관 커스텀 필드 — 설정 > 이용자 추가 필드에서 정의 */}
                {organization?.clientExtraFieldsDef && organization.clientExtraFieldsDef.length > 0 && (
                  <Section title="추가 정보">
                    {editMode === 'edit' ? (
                      <div className="grid grid-cols-2 gap-3">
                        {organization.clientExtraFieldsDef.map((def) => {
                          const current = (form.extraValues ?? {})[def.key];
                          const setValue = (v: string | number | null) => {
                            const next = { ...(form.extraValues ?? {}) };
                            if (v === null || v === '') delete next[def.key];
                            else next[def.key] = v;
                            setForm({ ...form, extraValues: next });
                          };
                          const inputCls =
                            'w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100';
                          const colSpan = def.type === 'textarea' || def.type === 'text';
                          return (
                            <EditField
                              key={def.key}
                              label={`${def.label}${def.required ? ' *' : ''}`}
                              colSpan={colSpan}
                            >
                              {def.type === 'textarea' ? (
                                <textarea
                                  value={typeof current === 'string' ? current : ''}
                                  onChange={(e) => setValue(e.target.value || null)}
                                  rows={2}
                                  className={inputCls}
                                  maxLength={500}
                                />
                              ) : def.type === 'select' ? (
                                <select
                                  value={typeof current === 'string' ? current : ''}
                                  onChange={(e) => setValue(e.target.value || null)}
                                  className={inputCls}
                                >
                                  <option value="">선택 안 함</option>
                                  {def.options?.map((opt) => (
                                    <option key={opt} value={opt}>
                                      {opt}
                                    </option>
                                  ))}
                                </select>
                              ) : def.type === 'number' ? (
                                <input
                                  type="number"
                                  value={current === undefined || current === null ? '' : String(current)}
                                  onChange={(e) =>
                                    setValue(e.target.value === '' ? null : Number(e.target.value))
                                  }
                                  className={inputCls}
                                />
                              ) : def.type === 'date' ? (
                                <input
                                  type="date"
                                  value={typeof current === 'string' ? current : ''}
                                  onChange={(e) => setValue(e.target.value || null)}
                                  className={inputCls}
                                />
                              ) : (
                                <input
                                  type="text"
                                  value={typeof current === 'string' ? current : ''}
                                  onChange={(e) => setValue(e.target.value || null)}
                                  className={inputCls}
                                  maxLength={500}
                                />
                              )}
                            </EditField>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-3">
                        {organization.clientExtraFieldsDef.map((def) => {
                          const v = detail.profile?.extraValues?.[def.key];
                          const display: React.ReactNode =
                            v === undefined || v === null || v === ''
                              ? '-'
                              : String(v);
                          const colSpan = def.type === 'textarea' || def.type === 'text';
                          return (
                            <div key={def.key} className={colSpan ? 'col-span-2' : ''}>
                              <InfoRow label={def.label} value={display} />
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </Section>
                )}

                {/* 상태 전환 */}
                <button
                  onClick={handleToggleStatus}
                  className={`w-full px-3 py-2 text-sm font-medium rounded ${
                    detail.status === 'active'
                      ? 'bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 text-surface-900 dark:text-surface-100'
                      : 'bg-green-600 hover:bg-green-700 text-white'
                  }`}
                >
                  {detail.status === 'active' ? '종결 처리' : '재활성화'}
                </button>

                {/* 영구 삭제 — 실적·상담 기록 없을 때만 가능. 종결과 별개. 관리자 전용. */}
                {!isTeamLeader && (
                  <>
                    <button
                      onClick={handleDelete}
                      className="w-full px-3 py-2 text-sm font-medium rounded border border-red-300 dark:border-red-800/60 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-900/20"
                    >
                      이용자 삭제
                    </button>
                    <p className="text-xs text-surface-500 -mt-2">
                      실적·상담 기록이 1건이라도 있으면 삭제되지 않습니다. 종결과 달리 되돌릴 수 없습니다.
                    </p>
                  </>
                )}
              </div>
            </div>
          )}
        </aside>
      </div>

      <ClientCreateModal
        open={showCreate}
        onClose={() => setShowCreate(false)}
        onCreated={(id) => { setShowCreate(false); void load(1); setSelectedId(id); }}
        policy={policy}
        incomes={incomes}
        disabilityTypes={disabilityTypes}
        extraFields={organization?.clientExtraFieldsDef ?? []}
      />

      <ClientCloseModal
        open={showCloseModal}
        onClose={() => setShowCloseModal(false)}
        onConfirm={onCloseConfirm}
      />

      {/* 일괄 등록 모달 — 표 입력 + 엑셀 셀 단위 붙여넣기 (단일 화면) */}
      <ClientBulkRegisterModal
        open={showBulkRegister}
        onClose={() => setShowBulkRegister(false)}
        incomes={incomes}
        onCreated={() => { void load(1); }}
      />


      <ClientBulkUploadModal
        bulkUpload={bulkUpload}
        policy={policy}
        extraFields={organization?.clientExtraFieldsDef ?? []}
      />
    </div>
  );
}
