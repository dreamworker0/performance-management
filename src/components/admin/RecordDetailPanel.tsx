import { useEffect, useMemo, useState } from 'react';
import { aggregateCounts } from '../../lib/aggregateCounts';
import toast from 'react-hot-toast';
import type { PerformanceRecord } from '../../types/performance';
import { RECORD_TYPE_LABEL, readStaffEdu, parseStaffEdu, STAFF_EDU_KEYS, STAFF_EDU_TOPIC_MAX } from '../../types/performance';
import { GENDER_LABEL, computeAge } from '../../types/client';
import type { CategoryNode } from '../../types/category';
import {
  updatePerformanceRecord,
  type UpdatePerformanceRecordInput,
} from '../../lib/api/performance';
import SearchableSelect from '../common/SearchableSelect';
import { DATE_INPUT_MAX, isSupportedDateInput } from '../../lib/dateUtils';
import { datePasteHandler } from '../../lib/datePaste';

const TYPE_EMOJI: Record<string, string> = {
  INDIVIDUAL: '👤',
  ATTENDANCE: '✅',
  AGGREGATE: '📊',
  PARTNER: '🏢',
  STAFF: '👥',
};

const TYPE_BG: Record<string, string> = {
  INDIVIDUAL: 'bg-sky-100 dark:bg-sky-900/30 text-sky-700 dark:text-sky-300',
  ATTENDANCE: 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300',
  AGGREGATE: 'bg-violet-100 dark:bg-violet-900/30 text-violet-700 dark:text-violet-300',
  PARTNER: 'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300',
  STAFF: 'bg-primary-100 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300',
};

const INPUT_CLASS =
  'w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100';

// 수정 폼이 들고 있는 값. 화면 입력이라 숫자도 문자열로 둔다(빈 칸 허용).
interface EditForm {
  categoryId: string;
  date: string;
  session: string;
  isPaid: 'null' | 'true' | 'false';
  note: string;
  headCount: string;
  freeMaleCount: string;
  freeFemaleCount: string;
  paidMaleCount: string;
  paidFemaleCount: string;
  freeUnknownCount: string;
  paidUnknownCount: string;
  /** 직원교육 시간·구분(STAFF만) */
  eduHours: string;
  eduTopic: string;
}

function toForm(record: PerformanceRecord): EditForm {
  return {
    categoryId: record.categoryId,
    date: record.date.slice(0, 10),
    session: String(record.session),
    isPaid: record.isPaid === null || record.isPaid === undefined ? 'null' : record.isPaid ? 'true' : 'false',
    note: record.note ?? '',
    headCount: String(record.headCount ?? ''),
    freeMaleCount: String(record.freeMaleCount ?? 0),
    freeFemaleCount: String(record.freeFemaleCount ?? 0),
    paidMaleCount: String(record.paidMaleCount ?? 0),
    paidFemaleCount: String(record.paidFemaleCount ?? 0),
    freeUnknownCount: String(record.freeUnknownCount ?? 0),
    paidUnknownCount: String(record.paidUnknownCount ?? 0),
    eduHours: String(readStaffEdu(record.extraValues).hours ?? ''),
    eduTopic: readStaffEdu(record.extraValues).topic ?? '',
  };
}

export default function RecordDetailPanel({
  record,
  categories,
  onClose,
  onDelete,
  onUpdated,
}: {
  record: PerformanceRecord;
  categories: CategoryNode[];
  onClose: () => void;
  onDelete: (id: string) => void;
  onUpdated: (updated: PerformanceRecord) => void;
}) {
  const [showCategoryPath, setShowCategoryPath] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<EditForm>(() => toForm(record));

  // 다른 실적을 고르면 편집 중이던 값이 따라오면 안 된다.
  useEffect(() => {
    setEditing(false);
    setForm(toForm(record));
  }, [record]);

  const subjectName =
    record.client?.name ?? record.partner?.name ?? record.participant?.name ?? null;
  const subjectSub =
    record.client?.clientNumber ?? (record.recordType === 'AGGREGATE' ? '집계 실적' : null);

  const gender = record.client?.profile?.gender ?? null;
  const age =
    record.client?.profile?.birthDate ? computeAge(record.client.profile.birthDate) : null;

  const aggregateTotal = aggregateCounts(record).total;

  const categoryOptions = useMemo(
    () =>
      categories
        .map((c) => ({ id: c.id, label: c.name, sublabel: c.path }))
        .sort((a, b) => a.label.localeCompare(b.label, 'ko')),
    [categories],
  );

  // 지금 보고 있는 실적의 사업이 목록에 없을 수도 있다(다른 담당자의 사업·비활성 사업).
  // 그대로 두면 선택 상자가 빈칸으로 보이므로 현재 값을 한 칸 얹어 준다.
  const categoryOptionsWithCurrent = useMemo(() => {
    if (categoryOptions.some((o) => o.id === record.categoryId)) return categoryOptions;
    return [
      {
        id: record.categoryId,
        label: record.category?.name ?? '현재 사업',
        sublabel: record.category?.path,
      },
      ...categoryOptions,
    ];
  }, [categoryOptions, record.categoryId, record.category]);

  const showPaidField =
    record.recordType === 'INDIVIDUAL' ||
    record.recordType === 'ATTENDANCE' ||
    record.recordType === 'PARTNER';

  function setField<K extends keyof EditForm>(key: K, value: EditForm[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  // 바뀐 값만 담는다 — 손대지 않은 필드까지 보내면 서버 검증을 헛돌게 하고
  // 날짜·회차 중복 검사(409)에 괜히 걸린다.
  function buildPayload(): UpdatePerformanceRecordInput | null {
    const payload: UpdatePerformanceRecordInput = {};
    const original = toForm(record);

    if (form.categoryId !== original.categoryId) payload.categoryId = form.categoryId;
    if (form.date !== original.date) payload.date = form.date;
    if (form.session !== original.session) payload.session = Number(form.session);
    if (form.note !== original.note) payload.note = form.note.trim() === '' ? null : form.note.trim();

    if (showPaidField && form.isPaid !== original.isPaid) {
      payload.isPaid = form.isPaid === 'null' ? null : form.isPaid === 'true';
    }
    if (record.recordType === 'PARTNER' && form.headCount !== original.headCount) {
      payload.headCount = Number(form.headCount);
    }
    if (record.recordType === 'AGGREGATE') {
      if (form.freeMaleCount !== original.freeMaleCount) payload.freeMaleCount = Number(form.freeMaleCount);
      if (form.freeFemaleCount !== original.freeFemaleCount) payload.freeFemaleCount = Number(form.freeFemaleCount);
      if (form.paidMaleCount !== original.paidMaleCount) payload.paidMaleCount = Number(form.paidMaleCount);
      if (form.paidFemaleCount !== original.paidFemaleCount) payload.paidFemaleCount = Number(form.paidFemaleCount);
      if (form.freeUnknownCount !== original.freeUnknownCount) payload.freeUnknownCount = Number(form.freeUnknownCount);
      if (form.paidUnknownCount !== original.paidUnknownCount) payload.paidUnknownCount = Number(form.paidUnknownCount);
    }
    // 직원교육 칸 — extraValues 는 서버가 통째로 바꾸므로 다른 키는 그대로 두고 합쳐 보낸다.
    if (record.recordType === 'STAFF' && (form.eduHours !== original.eduHours || form.eduTopic !== original.eduTopic)) {
      const edu = parseStaffEdu(form.eduHours, form.eduTopic);
      if ('values' in edu) {
        const next: Record<string, string | number> = { ...(record.extraValues ?? {}) };
        delete next[STAFF_EDU_KEYS.hours];
        delete next[STAFF_EDU_KEYS.topic];
        payload.extraValues = { ...next, ...edu.values };
      }
    }

    return Object.keys(payload).length === 0 ? null : payload;
  }

  function validate(): string | null {
    if (!form.categoryId) return '사업을 선택해주세요.';
    if (!isSupportedDateInput(form.date)) return '날짜를 확인해주세요.';
    const session = Number(form.session);
    if (!Number.isInteger(session) || session < 1) return '회차는 1 이상의 숫자여야 합니다.';
    if (record.recordType === 'PARTNER') {
      const head = Number(form.headCount);
      if (!Number.isInteger(head) || head < 1) return '참여 인원수는 1명 이상이어야 합니다.';
    }
    if (record.recordType === 'AGGREGATE') {
      const counts = [
        form.freeMaleCount, form.freeFemaleCount, form.freeUnknownCount,
        form.paidMaleCount, form.paidFemaleCount, form.paidUnknownCount,
      ];
      if (counts.some((c) => !Number.isInteger(Number(c)) || Number(c) < 0)) {
        return '인원수는 0 이상의 숫자여야 합니다.';
      }
    }
    if (form.note.length > 500) return '메모는 500자를 넘을 수 없습니다.';
    if (record.recordType === 'STAFF') {
      const edu = parseStaffEdu(form.eduHours, form.eduTopic);
      if ('error' in edu) return edu.error;
    }
    return null;
  }

  async function handleSave() {
    const error = validate();
    if (error) {
      toast.error(error);
      return;
    }

    const payload = buildPayload();
    if (!payload) {
      setEditing(false);
      return;
    }

    setSaving(true);
    try {
      const updated = await updatePerformanceRecord(record.id, payload);
      toast.success('실적을 수정했습니다.');
      setEditing(false);
      onUpdated(updated);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '실적을 수정하지 못했습니다.');
    } finally {
      setSaving(false);
    }
  }

  function cancelEdit() {
    setForm(toForm(record));
    setEditing(false);
  }

  return (
    <div className="border border-surface-200 dark:border-surface-700 rounded-lg bg-white dark:bg-surface-900 overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-surface-200 dark:border-surface-700">
        <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">
          {editing ? '실적 수정' : '실적 정보'}
        </p>
        <button
          onClick={onClose}
          className="text-surface-400 hover:text-surface-600 dark:hover:text-surface-200 text-xl leading-none"
          title="닫기"
        >
          ×
        </button>
      </div>

      <div className="p-4 space-y-5 max-h-[calc(100vh_-_180px)] overflow-y-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
        {/* 프로필 헤더 */}
        <div className="flex flex-col items-center text-center">
          <div className={`w-20 h-20 rounded-full flex items-center justify-center text-2xl ${TYPE_BG[record.recordType] ?? 'bg-surface-200 dark:bg-surface-700'}`}>
            {TYPE_EMOJI[record.recordType] ?? '📄'}
          </div>
          <p className="text-base font-semibold text-surface-900 dark:text-surface-100 mt-2">
            {subjectName ?? RECORD_TYPE_LABEL[record.recordType]}
          </p>
          {subjectSub && (
            <p className="font-mono text-xs text-surface-500 mt-0.5">{subjectSub}</p>
          )}
          <span className="mt-2 text-[11px] px-2 py-0.5 rounded-full bg-surface-100 dark:bg-surface-800 text-surface-700 dark:text-surface-300">
            {RECORD_TYPE_LABEL[record.recordType]}
          </span>

          <div className="mt-3 w-full flex justify-end">
            {editing ? (
              <div className="flex gap-2">
                <button
                  onClick={cancelEdit}
                  disabled={saving}
                  className="text-xs px-3 py-1.5 bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 text-surface-900 dark:text-surface-100 rounded disabled:opacity-50 font-medium transition-colors"
                >
                  취소
                </button>
                <button
                  onClick={() => { void handleSave(); }}
                  disabled={saving}
                  className="text-xs px-3 py-1.5 bg-primary-600 hover:bg-primary-700 text-white rounded disabled:opacity-50 font-medium transition-colors"
                >
                  {saving ? '저장 중...' : '저장'}
                </button>
              </div>
            ) : (
              <button
                onClick={() => setEditing(true)}
                className="text-xs px-3 py-1.5 bg-primary-600 hover:bg-primary-700 text-white rounded font-medium flex items-center gap-1.5 transition-colors"
              >
                ✎ 실적 수정
              </button>
            )}
          </div>
        </div>

        {/* 기본 정보 */}
        <Section title="기본 정보">
          {editing ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <EditField label="날짜">
                  <input
                    type="date"
                    aria-label="날짜"
                    max={DATE_INPUT_MAX}
                    value={form.date}
                    onChange={(e) => setField('date', e.target.value)}
                    onPaste={datePasteHandler((v) => setField('date', v))}
                    className={INPUT_CLASS}
                  />
                </EditField>
                <EditField label="회차">
                  <input
                    type="number"
                    aria-label="회차"
                    min={1}
                    value={form.session}
                    onChange={(e) => setField('session', e.target.value)}
                    className={INPUT_CLASS}
                  />
                </EditField>
              </div>
              <EditField label="사업">
                <SearchableSelect
                  value={form.categoryId}
                  onChange={(v) => setField('categoryId', v)}
                  options={categoryOptionsWithCurrent}
                  placeholder="사업명·팀으로 검색"
                  aria-label="사업 선택"
                />
                <p className="text-[11px] text-surface-500 mt-1">
                  사업과 날짜는 같은 회계연도끼리만 옮길 수 있습니다.
                </p>
              </EditField>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <InfoRow label="날짜" value={record.date.slice(0, 10)} />
              <InfoRow label="회차" value={`${record.session}회차`} />
              <InfoRow
                label="사업"
                value={
                  <div className="space-y-1">
                    <div>{record.category?.name ?? '-'}</div>
                    {record.category?.path && (
                      <>
                        <button
                          type="button"
                          onClick={() => setShowCategoryPath((v) => !v)}
                          className="text-[11px] text-surface-500 hover:text-surface-700 dark:hover:text-surface-300 inline-flex items-center gap-0.5"
                        >
                          <span>사업 경로 {showCategoryPath ? '숨기기' : '보기'}</span>
                          <svg
                            className={`w-3 h-3 transition-transform ${showCategoryPath ? 'rotate-180' : ''}`}
                            fill="none"
                            stroke="currentColor"
                            viewBox="0 0 24 24"
                          >
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                          </svg>
                        </button>
                        {showCategoryPath && (
                          <div className="text-xs text-surface-500 break-all">{record.category.path}</div>
                        )}
                      </>
                    )}
                  </div>
                }
                colSpan
              />
            </div>
          )}
        </Section>

        {/* 유형별 세부 */}
        {(record.recordType === 'INDIVIDUAL' || record.recordType === 'ATTENDANCE') && (
          <Section title="이용자 정보">
            <div className="grid grid-cols-2 gap-3">
              <InfoRow label="성별" value={gender ? GENDER_LABEL[gender as keyof typeof GENDER_LABEL] : '-'} />
              <InfoRow label="나이" value={age != null ? `${age}세` : '-'} />
              {editing ? (
                <EditField label="유료/무료" colSpan>
                  <PaidSelect value={form.isPaid} onChange={(v) => setField('isPaid', v)} />
                </EditField>
              ) : (
                <InfoRow label="유료/무료" value={paidLabel(record.isPaid)} />
              )}
            </div>
          </Section>
        )}

        {record.recordType === 'PARTNER' && (
          <Section title="단체 정보">
            <div className="grid grid-cols-2 gap-3">
              {editing ? (
                <>
                  <EditField label="참여 인원수">
                    <input
                      type="number"
                      aria-label="참여 인원수"
                      min={1}
                      value={form.headCount}
                      onChange={(e) => setField('headCount', e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </EditField>
                  <EditField label="유료/무료">
                    <PaidSelect value={form.isPaid} onChange={(v) => setField('isPaid', v)} />
                  </EditField>
                </>
              ) : (
                <>
                  <InfoRow label="참여 인원수" value={`${record.headCount ?? 0}명`} />
                  <InfoRow label="유료/무료" value={paidLabel(record.isPaid)} />
                </>
              )}
            </div>
          </Section>
        )}

        {record.recordType === 'AGGREGATE' && (
          <Section title="집계 인원">
            {editing ? (
              <div className="grid grid-cols-3 gap-3">
                <EditField label="무료(남)">
                  <CountInput label="무료(남)" value={form.freeMaleCount} onChange={(v) => setField('freeMaleCount', v)} />
                </EditField>
                <EditField label="무료(여)">
                  <CountInput label="무료(여)" value={form.freeFemaleCount} onChange={(v) => setField('freeFemaleCount', v)} />
                </EditField>
                <EditField label="무료(미상)">
                  <CountInput label="무료(미상)" value={form.freeUnknownCount} onChange={(v) => setField('freeUnknownCount', v)} />
                </EditField>
                <EditField label="유료(남)">
                  <CountInput label="유료(남)" value={form.paidMaleCount} onChange={(v) => setField('paidMaleCount', v)} />
                </EditField>
                <EditField label="유료(여)">
                  <CountInput label="유료(여)" value={form.paidFemaleCount} onChange={(v) => setField('paidFemaleCount', v)} />
                </EditField>
                <EditField label="유료(미상)">
                  <CountInput label="유료(미상)" value={form.paidUnknownCount} onChange={(v) => setField('paidUnknownCount', v)} />
                </EditField>
                <div className="col-span-3 text-sm text-surface-900 dark:text-surface-100">
                  합계{' '}
                  <span className="font-semibold">
                    {[form.freeMaleCount, form.freeFemaleCount, form.freeUnknownCount, form.paidMaleCount, form.paidFemaleCount, form.paidUnknownCount]
                      .reduce((sum, c) => sum + (Number(c) || 0), 0)}
                  </span>
                  명
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-3">
                <InfoRow label="무료(남)" value={`${record.freeMaleCount ?? 0}명`} />
                <InfoRow label="무료(여)" value={`${record.freeFemaleCount ?? 0}명`} />
                <InfoRow label="무료(미상)" value={`${record.freeUnknownCount ?? 0}명`} />
                <InfoRow label="유료(남)" value={`${record.paidMaleCount ?? 0}명`} />
                <InfoRow label="유료(여)" value={`${record.paidFemaleCount ?? 0}명`} />
                <InfoRow label="유료(미상)" value={`${record.paidUnknownCount ?? 0}명`} />
                <div className="col-span-3">
                  <InfoRow label="합계" value={<span className="font-semibold">{aggregateTotal}명</span>} />
                </div>
              </div>
            )}
          </Section>
        )}

        {record.recordType === 'STAFF' && (
          <Section title="직원 정보">
            <div className="grid grid-cols-2 gap-3">
              <InfoRow label="이름" value={record.participant?.name ?? '-'} colSpan />
              {editing ? (
                <>
                  <label className="block">
                    <span className="text-xs text-surface-500 dark:text-surface-400">교육 시간(시간)</span>
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0.1}
                      max={24}
                      step={0.1}
                      aria-label="교육 시간(시간)"
                      value={form.eduHours}
                      onChange={(e) => setField('eduHours', e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs text-surface-500 dark:text-surface-400">교육 구분</span>
                    <input
                      type="text"
                      aria-label="교육 구분"
                      maxLength={STAFF_EDU_TOPIC_MAX}
                      value={form.eduTopic}
                      onChange={(e) => setField('eduTopic', e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </label>
                </>
              ) : (
                <>
                  <InfoRow label="교육 시간" value={eduHoursLabel(readStaffEdu(record.extraValues).hours)} />
                  <InfoRow label="교육 구분" value={readStaffEdu(record.extraValues).topic ?? '-'} />
                </>
              )}
            </div>
          </Section>
        )}

        {(editing || record.note) && (
          <Section title="활동">
            {editing ? (
              <textarea
                aria-label="활동"
                value={form.note}
                onChange={(e) => setField('note', e.target.value)}
                rows={3}
                maxLength={500}
                placeholder="메모 (선택)"
                className={`${INPUT_CLASS} resize-y`}
              />
            ) : (
              <p className="text-sm text-surface-900 dark:text-surface-100 whitespace-pre-wrap">
                {record.note}
              </p>
            )}
          </Section>
        )}

        <Section title="등록 정보">
          <div className="grid grid-cols-2 gap-3">
            <InfoRow label="등록자" value={record.createdBy?.name ?? '-'} />
            <InfoRow
              label="등록 시각"
              value={
                <span className="text-xs text-surface-500">
                  {new Date(record.createdAt).toLocaleString('ko-KR')}
                </span>
              }
            />
          </div>
        </Section>

        {!editing && (
          <button
            onClick={() => onDelete(record.id)}
            className="w-full px-3 py-2 text-sm font-medium rounded border border-red-300 dark:border-red-800/60 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-900/20"
          >
            삭제
          </button>
        )}
      </div>
    </div>
  );
}

function eduHoursLabel(hours: number | null): string {
  return hours === null ? '-' : `${hours}시간`;
}

function paidLabel(isPaid: boolean | null): string {
  return isPaid === null ? '해당 없음' : isPaid ? '유료' : '무료';
}

function PaidSelect({
  value,
  onChange,
}: {
  value: 'null' | 'true' | 'false';
  onChange: (v: 'null' | 'true' | 'false') => void;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as 'null' | 'true' | 'false')}
      className={INPUT_CLASS}
      aria-label="유료/무료"
    >
      <option value="null">해당 없음</option>
      <option value="false">무료</option>
      <option value="true">유료</option>
    </select>
  );
}

function CountInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <input
      type="number"
      aria-label={label}
      min={0}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={INPUT_CLASS}
    />
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 mb-2">{title}</p>
      {children}
    </div>
  );
}

function EditField({
  label,
  children,
  colSpan,
}: {
  label: string;
  children: React.ReactNode;
  colSpan?: boolean;
}) {
  return (
    <div className={colSpan ? 'col-span-2' : ''}>
      <p className="text-xs text-surface-500 mb-0.5">{label}</p>
      {children}
    </div>
  );
}

function InfoRow({
  label,
  value,
  colSpan,
}: {
  label: string;
  value: React.ReactNode;
  colSpan?: boolean;
}) {
  return (
    <div className={colSpan ? 'col-span-2' : ''}>
      <p className="text-xs text-surface-500 mb-0.5">{label}</p>
      <div className="text-sm text-surface-900 dark:text-surface-100">{value}</div>
    </div>
  );
}
