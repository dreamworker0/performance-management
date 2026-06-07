/**
 * ClientCreateModal — 이용자 신규 등록 모달
 * ClientManager에서 분리된 모달 컴포넌트
 */
import { useState } from 'react';
import toast from 'react-hot-toast';
import {
  createClient,
  checkDuplicateClient,
  updateClientProfile,
  addClientDisability,
} from '../../lib/api/clients';
import type { Gender, ProfileUpdateInput, ClientExtraFieldDef } from '../../types/client';
import type { IncomeBracket, DisabilityType } from '../../types/master';
import { lookupAdminDistrict } from '../../lib/api/addressLookup';
import { useConfirm } from '../../hooks/useConfirm';
import { formatPhoneNumber } from '../../hooks/useOrgApplication';

interface ClientCreateModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (id: string) => void;
  /** 이용자번호 정책 */
  policy: 'AUTO' | 'MANUAL' | 'HYBRID' | 'HIDDEN';
  /** 마스터 데이터 */
  incomes: IncomeBracket[];
  disabilityTypes: DisabilityType[];
  /** 기관별 이용자 추가 필드 정의 */
  extraFields: ClientExtraFieldDef[];
}

export default function ClientCreateModal({
  open,
  onClose,
  onCreated,
  policy,
  incomes,
  disabilityTypes,
  extraFields,
}: ClientCreateModalProps) {
  const { confirm } = useConfirm();
  const showClientNumber = policy !== 'HIDDEN';
  const requireClientNumber = policy === 'MANUAL';
  const allowClientNumberInput = policy === 'MANUAL' || policy === 'HYBRID';

  const [newName, setNewName] = useState('');
  const [newClientNumber, setNewClientNumber] = useState('');
  const [newProfile, setNewProfile] = useState<ProfileUpdateInput>({});
  const [newDisabilities, setNewDisabilities] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [newLookingUpDistrict, setNewLookingUpDistrict] = useState(false);

  function resetForm() {
    setNewName('');
    setNewClientNumber('');
    setNewProfile({});
    setNewDisabilities([]);
  }

  async function handleLookupDistrictForNew(silent = false) {
    const address = (newProfile.address ?? '').trim();
    if (!address) {
      if (!silent) toast.error('주소를 먼저 입력해주세요.');
      return;
    }
    setNewLookingUpDistrict(true);
    try {
      const result = await lookupAdminDistrict(address);
      if (!result.kakao) {
        if (!silent) toast.error('주소에서 행정동을 찾지 못했습니다.');
        return;
      }
      const name = result.kakao.adminDongName;
      setNewProfile((prev) => ({ ...prev, adminDistrictName: name }));
      if (!silent) toast.success(`행정동: ${name}`);
    } catch (err) {
      if (!silent) toast.error(err instanceof Error ? err.message : '행정동 조회에 실패했습니다.');
    } finally {
      setNewLookingUpDistrict(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      toast.error('이름을 입력해주세요.');
      return;
    }
    const trimmedNo = newClientNumber.trim();
    if (requireClientNumber && !trimmedNo) {
      toast.error('이용자번호를 입력해주세요.');
      return;
    }

    // 중복 체크
    const trimmedPhone = (newProfile.phone ?? '').trim();
    if (newProfile.birthDate && trimmedPhone) {
      try {
        const { duplicate } = await checkDuplicateClient({
          name: trimmed,
          birthDate: newProfile.birthDate,
          phone: trimmedPhone,
        });
        if (duplicate) {
          const ok = await confirm({
            title: '이미 등록된 이용자입니다',
            message: `${duplicate.name} (${duplicate.clientNumber}) — 같은 이름·생년월일·연락처로 ${duplicate.status === 'closed' ? '종결된' : '활성'} 이용자가 있습니다.\n\n그래도 별개로 등록하시겠습니까? (동명이인 등)`,
            confirmText: '그래도 등록',
            cancelText: '취소',
            confirmColor: 'warning',
          });
          if (ok !== true) return;
        }
      } catch {
        // 체크 실패는 등록 자체를 막진 않는다
      }
    }

    setCreating(true);
    try {
      const created = await createClient({
        name: trimmed,
        ...(allowClientNumberInput && trimmedNo ? { clientNumber: trimmedNo } : {}),
      });

      // 프로필 저장
      const profilePayload: ProfileUpdateInput = {};
      if (newProfile.birthDate) profilePayload.birthDate = newProfile.birthDate;
      if (newProfile.gender) profilePayload.gender = newProfile.gender;
      if (newProfile.phone) profilePayload.phone = newProfile.phone;
      if (newProfile.address) profilePayload.address = newProfile.address;
      if (newProfile.adminDistrictName) profilePayload.adminDistrictName = newProfile.adminDistrictName;
      if (newProfile.incomeBracketId) profilePayload.incomeBracketId = newProfile.incomeBracketId;
      if (newProfile.note) profilePayload.note = newProfile.note;
      if (newProfile.extraValues && Object.keys(newProfile.extraValues).length > 0) {
        profilePayload.extraValues = newProfile.extraValues;
      }
      if (Object.keys(profilePayload).length > 0) {
        try {
          await updateClientProfile(created.id, profilePayload);
        } catch (err) {
          toast.error(err instanceof Error ? err.message : '프로필 저장에 실패했습니다.');
        }
      }

      // 장애유형 등록
      for (const typeId of newDisabilities) {
        try {
          await addClientDisability(created.id, typeId);
        } catch (err) {
          toast.error(err instanceof Error ? err.message : '장애유형 등록에 실패했습니다.');
        }
      }

      toast.success(showClientNumber ? `등록 완료 (이용자번호: ${created.clientNumber})` : '등록되었습니다.');
      resetForm();
      onCreated(created.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '등록에 실패했습니다.');
    } finally {
      setCreating(false);
    }
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
      onClick={() => { if (!creating) { resetForm(); onClose(); } }}
    >
      <div
        className="bg-white dark:bg-surface-900 rounded-lg shadow-xl w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3 border-b border-surface-200 dark:border-surface-700">
          <h2 className="text-base font-semibold text-surface-900 dark:text-surface-100">
            신규 이용자 등록
          </h2>
          <button
            type="button"
            onClick={() => { if (!creating) { resetForm(); onClose(); } }}
            disabled={creating}
            className="text-surface-400 hover:text-surface-600 dark:hover:text-surface-200 disabled:opacity-50"
            aria-label="닫기"
          >
            ×
          </button>
        </div>

        <form onSubmit={handleCreate} className="flex flex-col overflow-hidden">
          <div className="overflow-y-auto p-5 space-y-5">
            {/* 기본 정보 */}
            <section className="space-y-3">
              <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">기본 정보</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">
                    이름 <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    autoFocus
                    maxLength={50}
                    className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100"
                  />
                </div>

                {allowClientNumberInput && (
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">
                      이용자번호 {requireClientNumber ? <span className="text-red-500">*</span> : <span className="text-surface-400">(선택)</span>}
                    </label>
                    <input
                      type="text"
                      value={newClientNumber}
                      onChange={(e) => setNewClientNumber(e.target.value)}
                      maxLength={20}
                      placeholder={requireClientNumber ? '예: 2026-001' : '비우면 자동 생성됩니다'}
                      className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100"
                    />
                  </div>
                )}
                {policy === 'AUTO' && (
                  <p className="sm:col-span-2 text-xs text-surface-500">
                    이용자번호는 시스템이 자동 생성합니다 (8자리 영숫자).
                  </p>
                )}
                {policy === 'HIDDEN' && (
                  <p className="sm:col-span-2 text-xs text-surface-500">
                    이 기관은 이용자번호를 사용하지 않도록 설정되어 있습니다.
                  </p>
                )}

                <div>
                  <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">생년월일</label>
                  <input
                    type="date"
                    value={newProfile.birthDate ?? ''}
                    onChange={(e) => setNewProfile({ ...newProfile, birthDate: e.target.value || null })}
                    className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">성별</label>
                  <select
                    value={newProfile.gender ?? ''}
                    onChange={(e) => setNewProfile({ ...newProfile, gender: (e.target.value || null) as Gender | null })}
                    className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100"
                  >
                    <option value="">선택 안 함</option>
                    <option value="male">남</option>
                    <option value="female">여</option>
                    <option value="other">기타</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">연락처</label>
                  <input
                    type="text"
                    value={newProfile.phone ?? ''}
                    onChange={(e) => setNewProfile({ ...newProfile, phone: formatPhoneNumber(e.target.value) || null })}
                    placeholder="010-0000-0000"
                    maxLength={20}
                    className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100"
                  />
                </div>
              </div>
            </section>

            {/* 추가 정보 (주소·행정동·소득구분 등) — 상세 패널과 동일하게 제목 없이 표시 */}
            <section className="space-y-3 border-t border-surface-200 dark:border-surface-700 pt-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">주소</label>
                  <input
                    type="text"
                    value={newProfile.address ?? ''}
                    onChange={(e) => setNewProfile({ ...newProfile, address: e.target.value || null })}
                    onBlur={() => handleLookupDistrictForNew(true)}
                    placeholder="예: 인천광역시 미추홀구 주안로 100"
                    maxLength={200}
                    className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">행정동</label>
                  <input
                    type="text"
                    value={newProfile.adminDistrictName ?? ''}
                    onChange={(e) => setNewProfile({ ...newProfile, adminDistrictName: e.target.value || null })}
                    placeholder={newLookingUpDistrict ? '찾는 중...' : '주소 입력 시 자동 추론'}
                    className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">소득구분</label>
                  <select
                    value={newProfile.incomeBracketId ?? ''}
                    onChange={(e) => setNewProfile({ ...newProfile, incomeBracketId: e.target.value || null })}
                    className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100"
                  >
                    <option value="">선택 안 함</option>
                    {incomes.map((i) => (
                      <option key={i.id} value={i.id}>{i.name}</option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">장애유형</label>
                  {disabilityTypes.length === 0 ? (
                    <p className="text-xs text-surface-400 py-1">마스터에 등록된 장애유형이 없습니다.</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {disabilityTypes.map((t) => {
                        const selected = newDisabilities.includes(t.id);
                        return (
                          <button
                            type="button"
                            key={t.id}
                            onClick={() =>
                              setNewDisabilities((prev) =>
                                selected ? prev.filter((id) => id !== t.id) : [...prev, t.id],
                              )
                            }
                            className={`text-xs px-2.5 py-1 rounded-full border transition-colors ${
                              selected
                                ? 'bg-primary-600 border-primary-600 text-white'
                                : 'bg-white dark:bg-surface-800 border-surface-300 dark:border-surface-600 text-surface-700 dark:text-surface-300 hover:border-primary-400'
                            }`}
                          >
                            {t.name}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">메모</label>
                  <textarea
                    value={newProfile.note ?? ''}
                    onChange={(e) => setNewProfile({ ...newProfile, note: e.target.value || null })}
                    rows={2}
                    maxLength={500}
                    className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100"
                  />
                </div>
              </div>
            </section>

            {/* 기관 추가 정보 (기관별 커스텀 필드) */}
            {extraFields.length > 0 && (
              <section className="space-y-3 border-t border-surface-200 dark:border-surface-700 pt-4">
                <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">추가 정보</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {extraFields.map((def) => {
                    const current = (newProfile.extraValues ?? {})[def.key];
                    const setValue = (v: string | number | null) => {
                      setNewProfile((prev) => {
                        const next = { ...(prev.extraValues ?? {}) };
                        if (v === null || v === '') delete next[def.key];
                        else next[def.key] = v;
                        return { ...prev, extraValues: Object.keys(next).length > 0 ? next : null };
                      });
                    };
                    const cls =
                      'w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100';
                    const colSpan = def.type === 'textarea' || def.type === 'text';
                    return (
                      <div key={def.key} className={colSpan ? 'sm:col-span-2' : ''}>
                        <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">
                          {def.label}
                          {def.required && <span className="text-red-500"> *</span>}
                        </label>
                        {def.type === 'textarea' ? (
                          <textarea
                            value={typeof current === 'string' ? current : ''}
                            onChange={(e) => setValue(e.target.value || null)}
                            rows={2}
                            maxLength={500}
                            className={cls}
                          />
                        ) : def.type === 'select' ? (
                          <select
                            value={typeof current === 'string' ? current : ''}
                            onChange={(e) => setValue(e.target.value || null)}
                            className={cls}
                          >
                            <option value="">선택 안 함</option>
                            {def.options?.map((opt) => (
                              <option key={opt} value={opt}>{opt}</option>
                            ))}
                          </select>
                        ) : def.type === 'number' ? (
                          <input
                            type="number"
                            value={current === undefined || current === null ? '' : String(current)}
                            onChange={(e) => setValue(e.target.value === '' ? null : Number(e.target.value))}
                            className={cls}
                          />
                        ) : def.type === 'date' ? (
                          <input
                            type="date"
                            value={typeof current === 'string' ? current : ''}
                            onChange={(e) => setValue(e.target.value || null)}
                            className={cls}
                          />
                        ) : (
                          <input
                            type="text"
                            value={typeof current === 'string' ? current : ''}
                            onChange={(e) => setValue(e.target.value || null)}
                            maxLength={500}
                            className={cls}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>

          <div className="flex gap-2 justify-end px-5 py-3 border-t border-surface-200 dark:border-surface-700">
            <button
              type="button"
              onClick={() => { if (!creating) { resetForm(); onClose(); } }}
              disabled={creating}
              className="px-4 py-2 bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 disabled:opacity-50 text-sm font-medium rounded"
            >
              취소
            </button>
            <button
              type="submit"
              disabled={creating}
              className="px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-sm font-medium rounded"
            >
              {creating ? '등록 중...' : '등록'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
