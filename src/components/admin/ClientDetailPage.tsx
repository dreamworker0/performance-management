import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  getClient,
  updateClientProfile,
  closeClient,
  reactivateClient,
  addClientDisability,
  removeClientDisability,
} from '../../lib/api/clients';
import { getMasterItems } from '../../lib/api/master';
import type { ClientDetail, Gender, ProfileUpdateInput } from '../../types/client';
import { GENDER_LABEL, computeAge } from '../../types/client';
import type { AdminDistrict, IncomeBracket, DisabilityType } from '../../types/master';
import { useMyOrganization } from '../../hooks/useMyOrganization';
import { useConfirm } from '../../hooks/useConfirm';
import { formatPhoneNumber } from '../../hooks/useOrgApplication';


export default function ClientDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { organization } = useMyOrganization();
  const showClientNumber = (organization?.clientNumberPolicy ?? 'AUTO') !== 'HIDDEN';
  const [client, setClient] = useState<ClientDetail | null>(null);
  const { confirm } = useConfirm();

  const [loading, setLoading] = useState(true);
  const [districts, setDistricts] = useState<AdminDistrict[]>([]);
  const [incomes, setIncomes] = useState<IncomeBracket[]>([]);
  const [disabilityTypes, setDisabilityTypes] = useState<DisabilityType[]>([]);
  const [editing, setEditing] = useState(false);

  const [form, setForm] = useState<ProfileUpdateInput>({});
  const [pendingDisability, setPendingDisability] = useState('');
  const [showCloseModal, setShowCloseModal] = useState(false);
  const [closureReason, setClosureReason] = useState('');

  async function load() {
    if (!id) return;
    setLoading(true);
    try {
      const [c, d, i, dt] = await Promise.all([
        getClient(id),
        getMasterItems<AdminDistrict>('districts'),
        getMasterItems<IncomeBracket>('income-brackets'),
        getMasterItems<DisabilityType>('disability-types'),
      ]);
      setClient(c);
      setDistricts(d);
      setIncomes(i);
      setDisabilityTypes(dt);
      // 폼 초기값
      setForm({
        gender: c.profile?.gender ?? null,
        birthDate: c.profile?.birthDate ? c.profile.birthDate.slice(0, 10) : null,
        phone: c.profile?.phone ?? null,
        address: c.profile?.address ?? null,
        adminDistrictId: c.profile?.adminDistrictId ?? null,
        incomeBracketId: c.profile?.incomeBracketId ?? null,
        note: c.profile?.note ?? null,
      });
    } catch {
      toast.error('이용자 정보를 불러오지 못했습니다.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function handleProfileSave() {
    if (!id) return;
    try {
      await updateClientProfile(id, form);
      toast.success('저장되었습니다.');
      setEditing(false);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '저장에 실패했습니다.');
    }
  }

  async function handleAddDisability() {
    if (!id || !pendingDisability) return;
    try {
      await addClientDisability(id, pendingDisability);
      toast.success('장애유형이 추가되었습니다.');
      setPendingDisability('');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '추가에 실패했습니다.');
    }
  }

  async function handleRemoveDisability(typeId: string) {
    if (!id) return;
    try {
      await removeClientDisability(id, typeId);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '제거에 실패했습니다.');
    }
  }

  async function handleClose() {
    if (!id) return;
    const reason = closureReason.trim();
    if (!reason) {
      toast.error('종결 사유를 입력해주세요.');
      return;
    }
    try {
      await closeClient(id, reason);
      toast.success('종결 처리되었습니다.');
      setShowCloseModal(false);
      setClosureReason('');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '종결 처리에 실패했습니다.');
    }
  }

  async function handleReactivate() {
    if (!id) return;
    const ok = await confirm({
      message: '재활성화 하시겠습니까?',
    });
    if (!ok) return;
    try {
      await reactivateClient(id);
      toast.success('재활성화 되었습니다.');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '재활성화에 실패했습니다.');
    }
  }


  if (loading || !client) {
    return <div className="p-4 text-sm text-surface-500">불러오는 중...</div>;
  }

  const age = computeAge(client.profile?.birthDate);
  const registeredDisabilityIds = new Set(client.disabilities.map((d) => d.disabilityTypeId));
  const availableDisabilities = disabilityTypes.filter((t) => !registeredDisabilityIds.has(t.id));

  return (
    <div className="p-4 space-y-4 max-w-3xl">
      <button
        onClick={() => navigate('/admin/clients')}
        className="text-sm text-surface-500 hover:text-surface-700 dark:hover:text-surface-300"
      >
        ← 이용자 목록
      </button>

      <div className="bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-700 rounded-lg p-6 space-y-4">
        <div className="flex items-start justify-between">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-semibold text-surface-900 dark:text-surface-100">
                {client.name}
              </h1>
              {showClientNumber && (
                <span className="font-mono text-xs text-surface-500">{client.clientNumber}</span>
              )}
              <span
                className={`text-xs px-2 py-0.5 rounded-full ${
                  client.status === 'active'
                    ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300'
                    : 'bg-surface-200 text-surface-600 dark:bg-surface-700 dark:text-surface-300'
                }`}
              >
                {client.status === 'active' ? '활성' : '종결'}
              </span>
            </div>
            {client.status === 'closed' && client.closureReason && (
              <p className="text-xs text-surface-500 mt-1">종결 사유: {client.closureReason}</p>
            )}
          </div>
          <div className="flex gap-2">
            {!editing && (
              <button
                onClick={() => setEditing(true)}
                className="text-sm px-3 py-1.5 bg-primary-600 hover:bg-primary-700 text-white rounded"
              >
                수정
              </button>
            )}
            {client.status === 'active' ? (
              <button
                onClick={() => setShowCloseModal(true)}
                className="text-sm px-3 py-1.5 bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 rounded"
              >
                종결
              </button>
            ) : (
              <button
                onClick={handleReactivate}
                className="text-sm px-3 py-1.5 bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 rounded"
              >
                재활성화
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 pt-2">
          <Field label="성별">
            {editing ? (
              <select
                value={form.gender ?? ''}
                onChange={(e) => setForm({ ...form, gender: (e.target.value || null) as Gender | null })}
                className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm"
              >
                <option value="">선택 안 함</option>
                <option value="male">남</option>
                <option value="female">여</option>
                <option value="other">기타</option>
              </select>
            ) : (
              <Value>{client.profile?.gender ? GENDER_LABEL[client.profile.gender] : '-'}</Value>
            )}
          </Field>

          <Field label="생년월일">
            {editing ? (
              <input
                type="date"
                value={form.birthDate ?? ''}
                onChange={(e) => setForm({ ...form, birthDate: e.target.value || null })}
                className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm"
              />
            ) : (
              <Value>
                {client.profile?.birthDate
                  ? `${client.profile.birthDate.slice(0, 10)} (만 ${age}세)`
                  : '-'}
              </Value>
            )}
          </Field>

          <Field label="연락처">
            {editing ? (
              <input
                type="text"
                value={form.phone ?? ''}
                onChange={(e) => setForm({ ...form, phone: formatPhoneNumber(e.target.value) || null })}
                placeholder="010-0000-0000"
                className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm"
              />
            ) : (
              <Value>{client.profile?.phone ?? '-'}</Value>
            )}
          </Field>

          <Field label="행정동">
            {editing ? (
              <select
                value={form.adminDistrictId ?? ''}
                onChange={(e) => setForm({ ...form, adminDistrictId: e.target.value || null })}
                className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm"
              >
                <option value="">선택 안 함</option>
                {districts.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            ) : (
              <Value>{client.profile?.adminDistrict?.name ?? '-'}</Value>
            )}
          </Field>

          <Field label="소득구분">
            {editing ? (
              <select
                value={form.incomeBracketId ?? ''}
                onChange={(e) => setForm({ ...form, incomeBracketId: e.target.value || null })}
                className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm"
              >
                <option value="">선택 안 함</option>
                {incomes.map((i) => (
                  <option key={i.id} value={i.id}>{i.name}</option>
                ))}
              </select>
            ) : (
              <Value>{client.profile?.incomeBracket?.name ?? '-'}</Value>
            )}
          </Field>

          <Field label="등록일">
            <Value>{new Date(client.createdAt).toLocaleDateString('ko-KR')}</Value>
          </Field>

          <Field label="주소" colSpan>
            {editing ? (
              <input
                type="text"
                value={form.address ?? ''}
                onChange={(e) => setForm({ ...form, address: e.target.value || null })}
                className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm"
              />
            ) : (
              <Value>{client.profile?.address ?? '-'}</Value>
            )}
          </Field>

          <Field label="메모" colSpan>
            {editing ? (
              <textarea
                value={form.note ?? ''}
                onChange={(e) => setForm({ ...form, note: e.target.value || null })}
                rows={2}
                className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm"
              />
            ) : (
              <Value>{client.profile?.note ?? '-'}</Value>
            )}
          </Field>
        </div>

        {editing && (
          <div className="flex gap-2 justify-end pt-2">
            <button
              onClick={() => { setEditing(false); load(); }}
              className="px-4 py-2 bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 text-sm font-medium rounded"
            >
              취소
            </button>
            <button
              onClick={handleProfileSave}
              className="px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium rounded"
            >
              저장
            </button>
          </div>
        )}

        {/* 다중 장애 칩 */}
        <div className="pt-4 border-t border-surface-200 dark:border-surface-700">
          <p className="text-xs font-medium text-surface-600 dark:text-surface-400 mb-2">장애유형</p>
          <div className="flex flex-wrap gap-1.5 items-center">
            {client.disabilities.length === 0 && (
              <span className="text-sm text-surface-500">등록된 장애유형 없음</span>
            )}
            {client.disabilities.map((d) => (
              <span
                key={d.disabilityTypeId}
                className="inline-flex items-center gap-1 px-2 py-1 bg-primary-100 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300 text-xs rounded-full"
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
            ))}
          </div>
          {availableDisabilities.length > 0 && (
            <div className="flex gap-2 mt-2">
              <select
                value={pendingDisability}
                onChange={(e) => setPendingDisability(e.target.value)}
                className="flex-1 px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm"
              >
                <option value="">장애유형 선택...</option>
                {availableDisabilities.map((t) => (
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
          )}
        </div>
      </div>

      {/* 종결 및 재활성화 이력 타임라인 */}
      {client.statusChanges && client.statusChanges.length > 0 && (
        <div className="bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-700 rounded-lg p-6 space-y-4">
          <h2 className="text-sm font-semibold text-surface-900 dark:text-surface-100 flex items-center gap-1.5 border-b border-surface-200 dark:border-surface-700 pb-2">
            <svg className="w-4 h-4 text-primary-500" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
            </svg>
            상태 변경 이력
          </h2>
          <div className="flow-root">
            <ul className="-mb-8">
              {client.statusChanges.map((change, changeIdx) => (
                <li key={change.id}>
                  <div className="relative pb-8">
                    {changeIdx !== client.statusChanges.length - 1 ? (
                      <span className="absolute top-4 left-4 -ml-px h-full w-0.5 bg-surface-200 dark:bg-surface-700" aria-hidden="true" />
                    ) : null}
                    <div className="relative flex space-x-3">
                      <div>
                        <span className={`h-8 w-8 rounded-full flex items-center justify-center ring-8 ring-white dark:ring-surface-900 ${
                          change.action === 'close'
                            ? 'bg-red-50 text-red-600 dark:bg-red-950/30 dark:text-red-400'
                            : 'bg-green-50 text-green-600 dark:bg-green-950/30 dark:text-green-400'
                        }`}>
                          {change.action === 'close' ? (
                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M18.364 18.364A9 9 0 0 0 5.636 5.636m12.728 12.728A9 9 0 0 1 5.636 5.636m12.728 12.728L5.636 5.636" />
                            </svg>
                          ) : (
                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
                            </svg>
                          )}
                        </span>
                      </div>
                      <div className="flex-1 min-w-0 pt-1.5 flex justify-between space-x-4">
                        <div>
                          <p className="text-sm text-surface-600 dark:text-surface-300">
                            <span className="font-semibold text-surface-900 dark:text-surface-100">
                              {change.user?.name || '시스템'}
                            </span>
                            님이 이용자를{' '}
                            <span className={`font-semibold ${change.action === 'close' ? 'text-red-600 dark:text-red-400' : 'text-green-600 dark:text-green-400'}`}>
                              {change.action === 'close' ? '종결 처리' : '재활성화'}
                            </span>
                            했습니다.
                          </p>
                          {change.reason && (
                            <p className="text-xs text-surface-500 dark:text-surface-400 mt-1 bg-surface-50 dark:bg-surface-800/50 p-2 rounded border border-surface-200/50 dark:border-surface-700/50">
                              사유: {change.reason}
                            </p>
                          )}
                        </div>
                        <div className="text-right text-xs whitespace-nowrap text-surface-500">
                          <time dateTime={change.createdAt}>
                            {new Date(change.createdAt).toLocaleString('ko-KR', {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </time>
                        </div>
                      </div>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* 사업 참여 누적·이력은 M2 이후 활성화 */}
      <div className="bg-surface-50 dark:bg-surface-800/40 border border-dashed border-surface-300 dark:border-surface-700 rounded-lg p-6 text-center">
        <p className="text-sm text-surface-500">
          사업별 참여 누적 · 참여 이력은 M2(실적 입력)에서 활성화됩니다.
        </p>
      </div>

      {showCloseModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setShowCloseModal(false)}>
          <div className="bg-white dark:bg-surface-900 rounded-lg shadow-xl w-full max-w-md p-6" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-lg font-semibold text-surface-900 dark:text-surface-100 mb-4">
              이용자 종결
            </h2>
            <p className="text-sm text-surface-600 dark:text-surface-400 mb-4">
              종결된 이용자는 새 출석부에 노출되지 않지만, 과거 실적은 그대로 보존됩니다.
            </p>
            <div>
              <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">
                종결 사유 *
              </label>
              <textarea
                value={closureReason}
                onChange={(e) => setClosureReason(e.target.value)}
                rows={3}
                autoFocus
                maxLength={200}
                placeholder="예: 타지역 전출, 사망, 본인 요청 등"
                className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100"
              />
            </div>
            <div className="flex gap-2 justify-end pt-4">
              <button
                onClick={() => { setShowCloseModal(false); setClosureReason(''); }}
                className="px-4 py-2 bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 text-sm font-medium rounded"
              >
                취소
              </button>
              <button
                onClick={handleClose}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-sm font-medium rounded"
              >
                종결 처리
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Field({ label, children, colSpan }: { label: string; children: React.ReactNode; colSpan?: boolean }) {
  return (
    <div className={colSpan ? 'col-span-2' : ''}>
      <p className="text-xs font-medium text-surface-500 mb-1">{label}</p>
      {children}
    </div>
  );
}

function Value({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-surface-900 dark:text-surface-100">{children}</p>;
}
