import type { Dispatch, SetStateAction, ReactNode } from 'react';
import type { Gender, ClientDetail, ProfileUpdateInput, ClientExtraFieldDef } from '../../types/client';
import { GENDER_LABEL, computeAge } from '../../types/client';
import { formatPhoneNumber } from '../../hooks/useOrgApplication';
import type { IncomeBracket, DisabilityType } from '../../types/master';
import { Section, InfoRow, EditField, StatusHistory } from './ClientDetailHelpers';
import EmptyDetailPanel from '../common/EmptyDetailPanel';
import type { EditMode } from './hooks/useClientManager';

interface ClientDetailPanelProps {
  selectedId: string | null;
  setSelectedId: (id: string | null) => void;
  detail: ClientDetail | null;
  detailLoading: boolean;
  showClientNumber: boolean;
  isTeamLeader: boolean;
  extraFields: ClientExtraFieldDef[];
  // 인라인 편집
  editMode: EditMode;
  form: ProfileUpdateInput;
  setForm: Dispatch<SetStateAction<ProfileUpdateInput>>;
  savingProfile: boolean;
  enterEdit: () => void;
  cancelEdit: () => void;
  handleProfileSave: () => void;
  // 장애유형
  pendingDisability: string;
  setPendingDisability: (id: string) => void;
  handleAddDisability: () => void;
  handleRemoveDisability: (id: string) => void;
  disabilityTypes: DisabilityType[];
  incomes: IncomeBracket[];
  // 행정동 조회
  lookingUpDistrict: boolean;
  handleLookupDistrict: (silent?: boolean) => void;
  // 도메인 액션
  handleToggleStatus: () => void;
  handleDelete: () => void;
}

export default function ClientDetailPanel({
  selectedId,
  setSelectedId,
  detail,
  detailLoading,
  showClientNumber,
  isTeamLeader,
  extraFields,
  editMode,
  form,
  setForm,
  savingProfile,
  enterEdit,
  cancelEdit,
  handleProfileSave,
  pendingDisability,
  setPendingDisability,
  handleAddDisability,
  handleRemoveDisability,
  disabilityTypes,
  incomes,
  lookingUpDistrict,
  handleLookupDistrict,
  handleToggleStatus,
  handleDelete,
}: ClientDetailPanelProps) {
  if (!selectedId) {
    return (
      <EmptyDetailPanel
        title="이용자 정보"
        description={`왼쪽 목록에서 이용자를 선택하면\n상세 정보가 표시됩니다`}
        type="client"
      />
    );
  }

  if (detailLoading || !detail) {
    return (
      <div className="border border-surface-200 dark:border-surface-700 rounded-lg p-6 min-h-[400px] flex items-center justify-center">
        <p className="text-sm text-surface-500">불러오는 중...</p>
      </div>
    );
  }

  return (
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
        {extraFields.length > 0 && (
          <Section title="추가 정보">
            {editMode === 'edit' ? (
              <div className="grid grid-cols-2 gap-3">
                {extraFields.map((def) => {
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
                {extraFields.map((def) => {
                  const v = detail.profile?.extraValues?.[def.key];
                  const display: ReactNode =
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
  );
}
