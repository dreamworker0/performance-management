import { useEffect, useState, useId } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  getClient,
  updateClient,
  updateClientProfile,
  closeClient,
  reactivateClient,
} from '../../lib/api/clients';
import { getMasterItems } from '../../lib/api/master';
import type { ClientDetail, Gender, ProfileUpdateInput } from '../../types/client';
import { GENDER_LABEL, computeAge, formatBirthDate, birthDateError } from '../../types/client';
import type { AdminDistrict, IncomeBracket } from '../../types/master';
import { useMyOrganization } from '../../hooks/useMyOrganization';
import { useConfirm } from '../../hooks/useConfirm';
import { formatPhoneNumber } from '../../hooks/useOrgApplication';
import { useDialog } from '../../hooks/useDialog';
import PhoneContact from '../common/PhoneContact';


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
  const [editing, setEditing] = useState(false);

  const [form, setForm] = useState<ProfileUpdateInput>({});
  // 이름은 Client 본체에 있어 프로필과 저장 경로가 따로다(PATCH /clients/:id).
  const [nameDraft, setNameDraft] = useState('');
  const [showCloseModal, setShowCloseModal] = useState(false);
  const [closureReason, setClosureReason] = useState('');

  // 종결 확인 모달의 접근성 동작(Escape·포커스 트랩·포커스 복원·스크롤 잠금).
  // 아래 `if (loading || !client)` early return 보다 위에 있어야 한다.
  const closeDialog = useDialog({
    open: showCloseModal,
    onClose: () => setShowCloseModal(false),
  });

  async function load() {
    if (!id) return;
    setLoading(true);
    try {
      const [c, d, i] = await Promise.all([
        getClient(id),
        getMasterItems<AdminDistrict>('districts'),
        getMasterItems<IncomeBracket>('income-brackets'),
      ]);
      setClient(c);
      setDistricts(d);
      setIncomes(i);
      setNameDraft(c.name);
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

    const name = nameDraft.trim();
    if (!name) {
      toast.error('이름을 입력해주세요.');
      return;
    }

    // 상세 패널(useClientManager.handleProfileSave)과 같은 규칙 — 있던 생년월일은 지울 수 없다.
    const birthError = birthDateError(form.birthDate, {
      previous: client?.profile?.birthDate?.slice(0, 10) ?? null,
    });
    if (birthError) {
      toast.error(birthError);
      return;
    }

    try {
      await updateClientProfile(id, form);
      if (client && name !== client.name) await updateClient(id, { name });
      toast.success('저장되었습니다.');
      setEditing(false);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '저장에 실패했습니다.');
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
              {editing ? (
                <input
                  type="text"
                  aria-label="이름"
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  maxLength={50}
                  className="w-40 px-2 py-1 text-xl font-semibold border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100"
                />
              ) : (
                <h1 className="text-2xl font-semibold text-surface-900 dark:text-surface-100">
                  {client.name}
                </h1>
              )}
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
          <Field label="성별" editing={editing}>
            {(id) => editing ? (
              <select
                id={id}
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

          {/* 값이 있던 이용자는 비울 수 없다 — handleProfileSave가 막는다. */}
          <Field label="생년월일" editing={editing} required={!!client.profile?.birthDate}>
            {(id) => editing ? (
              <input
                id={id}
                type="text"
                inputMode="numeric"
                value={form.birthDate ?? ''}
                onChange={(e) => setForm({ ...form, birthDate: formatBirthDate(e.target.value) || null })}
                placeholder="예: 19620921"
                maxLength={10}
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

          <Field label="연락처" editing={editing}>
            {(id) => editing ? (
              <input
                id={id}
                type="text"
                value={form.phone ?? ''}
                onChange={(e) => setForm({ ...form, phone: formatPhoneNumber(e.target.value) || null })}
                placeholder="010-0000-0000"
                className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm"
              />
            ) : (
              // Value는 <p>라 버튼 묶음(div)을 담을 수 없어 같은 글자 스타일의 div로 감싼다
              <div className="text-sm text-surface-900 dark:text-surface-100"><PhoneContact phone={client.profile?.phone} /></div>
            )}
          </Field>

          <Field label="행정동" editing={editing}>
            {(id) => editing ? (
              <select
                id={id}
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

          <Field label="소득구분" editing={editing}>
            {(id) => editing ? (
              <select
                id={id}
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
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" role="presentation" onClick={() => setShowCloseModal(false)}>
          <div {...closeDialog.dialogProps} className="bg-white dark:bg-surface-900 rounded-lg shadow-xl w-full max-w-md p-6" onClick={(e) => e.stopPropagation()}>
            <h2 id={closeDialog.titleId} className="text-lg font-semibold text-surface-900 dark:text-surface-100 mb-4">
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

/**
 * 읽기/편집 겸용 필드.
 *
 * 편집 중일 때만 <label htmlFor>로 입력과 잇는다 — 읽기 모드에는 가리킬 폼 컨트롤이
 * 없어 label이 헛돈다. 그때는 지금까지처럼 <p>로 둔다.
 * children이 함수면 id를 받아 입력을 만드는 쪽으로 본다.
 */
function Field({ label, children, colSpan, editing, required }: {
  label: string;
  children: React.ReactNode | ((id: string) => React.ReactNode);
  colSpan?: boolean;
  editing?: boolean;
  /** 편집 중일 때만 필수 표시(*)를 붙인다. 별표는 label 텍스트 밖에 둔다. */
  required?: boolean;
}) {
  const id = useId();
  const isRenderProp = typeof children === 'function';
  const body = isRenderProp ? (children as (id: string) => React.ReactNode)(id) : children;
  const labelClass = 'text-xs font-medium text-surface-500 mb-1';
  const mark = required && editing
    ? <span aria-hidden="true" title="필수 항목" className="text-danger-500"> *</span>
    : null;

  return (
    <div className={colSpan ? 'col-span-2' : ''}>
      {/* 별표는 label 바깥에 둔다 — 안에 넣으면 접근 이름이 "생년월일 *"이 되어
          getByLabelText('생년월일')으로 찾을 수 없다(common/Field.tsx와 같은 이유). */}
      {isRenderProp && editing
        ? (
          <div className="flex items-center">
            <label htmlFor={id} className={`block ${labelClass}`}>{label}</label>
            {mark}
          </div>
        )
        : <p className={labelClass}>{label}{mark}</p>}
      {body}
    </div>
  );
}

function Value({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-surface-900 dark:text-surface-100">{children}</p>;
}
