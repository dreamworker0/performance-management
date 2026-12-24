/**
 * RecordBulkEditModal — 선택한 실적의 날짜·회차 등을 한 번에 고치는 모달
 *
 * 일괄 등록으로 50명을 넣은 뒤 회차나 날짜를 잘못 골랐다는 것을 알면, 단건 수정만 있는
 * 화면에서는 50번을 눌러야 했다(2026-09-11 현장 제보). 일괄 등록에 대응하는 일괄 수정이다.
 *
 * 체크한 항목만 바뀐다 — 빈 칸을 "바꾸지 않음"으로 쓰면 메모를 비우는 것과 구별되지 않는다.
 */
import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import Modal from '../common/Modal';
import type { PerformanceRecord } from '../../types/performance';
import { RECORD_TYPE_LABEL } from '../../types/performance';
import type { BulkUpdatePatch } from '../../lib/api/performance';
import { DATE_INPUT_MAX, isSupportedDateInput } from '../../lib/dateUtils';
import { datePasteHandler } from '../../lib/datePaste';

const INPUT_CLASS =
  'w-full px-2 py-1.5 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 disabled:bg-surface-100 dark:disabled:bg-surface-800/50 disabled:text-surface-400 dark:disabled:text-surface-500';

/** 유료/무료를 쓰는 유형. 집계·직원 실적에는 없는 개념이라 섞여 있으면 항목을 감춘다. */
function usesIsPaid(record: PerformanceRecord): boolean {
  return (
    record.recordType === 'INDIVIDUAL' ||
    record.recordType === 'ATTENDANCE' ||
    record.recordType === 'PARTNER'
  );
}

/** 선택한 실적들이 같은 값을 갖고 있으면 그 값, 섞여 있으면 null. */
function commonValue<T>(values: T[]): T | null {
  if (values.length === 0) return null;
  const first = values[0] as T;
  return values.every((v) => v === first) ? first : null;
}

type FieldKey = 'date' | 'session' | 'isPaid' | 'note';

export default function RecordBulkEditModal({
  open,
  records,
  submitting,
  onClose,
  onSubmit,
}: {
  open: boolean;
  /** 체크된 실적들. 현재 값 요약과 항목 노출 판단에 쓴다. */
  records: PerformanceRecord[];
  submitting: boolean;
  onClose: () => void;
  onSubmit: (patch: BulkUpdatePatch) => void;
}) {
  const [enabled, setEnabled] = useState<Record<FieldKey, boolean>>({
    date: false,
    session: false,
    isPaid: false,
    note: false,
  });
  const [date, setDate] = useState('');
  const [session, setSession] = useState('1');
  const [isPaid, setIsPaid] = useState<'null' | 'true' | 'false'>('null');
  const [note, setNote] = useState('');

  const showPaidField = records.length > 0 && records.every(usesIsPaid);

  const summary = useMemo(() => {
    const dates = records.map((r) => r.date.slice(0, 10));
    const sessions = records.map((r) => r.session);
    const types = [...new Set(records.map((r) => RECORD_TYPE_LABEL[r.recordType]))];
    return {
      date: commonValue(dates),
      dateKinds: new Set(dates).size,
      session: commonValue(sessions),
      sessionKinds: new Set(sessions).size,
      types,
    };
  }, [records]);

  // 열릴 때마다 선택 내용에 맞춰 초기화한다 — 지난번에 고른 값이 남아 있으면
  // "체크만 하고 저장"에서 엉뚱한 날짜가 들어간다.
  useEffect(() => {
    if (!open) return;
    setEnabled({ date: false, session: false, isPaid: false, note: false });
    setDate(summary.date ?? '');
    setSession(summary.session !== null ? String(summary.session) : '1');
    setIsPaid('null');
    setNote('');
    // 요약은 records에서 파생되므로 records가 바뀌면 함께 바뀐다.
  }, [open, summary.date, summary.session]);

  function toggle(key: FieldKey) {
    setEnabled((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function validate(): string | null {
    if (!enabled.date && !enabled.session && !enabled.isPaid && !enabled.note) {
      return '바꿀 항목을 하나 이상 선택해주세요.';
    }
    if (enabled.date && !isSupportedDateInput(date)) return '날짜를 확인해주세요.';
    if (enabled.session) {
      const n = Number(session);
      if (!Number.isInteger(n) || n < 1) return '회차는 1 이상의 숫자여야 합니다.';
    }
    if (enabled.note && note.length > 500) return '활동은 500자를 넘을 수 없습니다.';
    return null;
  }

  function handleSubmit() {
    const error = validate();
    if (error) {
      toast.error(error);
      return;
    }
    const patch: BulkUpdatePatch = {};
    if (enabled.date) patch.date = date;
    if (enabled.session) patch.session = Number(session);
    if (enabled.isPaid) patch.isPaid = isPaid === 'null' ? null : isPaid === 'true';
    if (enabled.note) patch.note = note.trim() === '' ? null : note.trim();
    onSubmit(patch);
  }

  const nothingChecked = !enabled.date && !enabled.session && !enabled.isPaid && !enabled.note;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="실적 일괄 수정"
      size="md"
      disableClose={submitting}
    >
      <div className="p-5 space-y-4 overflow-y-auto">
        <div>
          <p className="text-sm text-surface-700 dark:text-surface-300">
            선택한 <strong className="text-primary-600 dark:text-primary-400">{records.length}건</strong>에
            같은 값을 덮어씁니다. <strong>체크한 항목만</strong> 바뀝니다.
          </p>
          {/* 무엇을 고쳐 놓은 상태인지 먼저 확인해야 엉뚱한 묶음을 바꾸지 않는다. */}
          <p className="mt-2 text-xs text-surface-500 dark:text-surface-400">
            현재 · 날짜 {summary.date ?? `여러 값(${summary.dateKinds}종)`} · 회차{' '}
            {summary.session !== null ? `${summary.session}회차` : `여러 값(${summary.sessionKinds}종)`} ·
            유형 {summary.types.join(', ') || '-'}
          </p>
        </div>

        <div className="space-y-3">
          {/* 날짜 */}
          <div className="grid grid-cols-[7.5rem_1fr] items-center gap-2">
            <label className="flex items-center gap-2 text-sm text-surface-700 dark:text-surface-300 cursor-pointer">
              <input
                type="checkbox"
                checked={enabled.date}
                onChange={() => toggle('date')}
                disabled={submitting}
                className="w-4 h-4 accent-primary-600"
              />
              날짜
            </label>
            <input
              type="date"
              max={DATE_INPUT_MAX}
              value={date}
              onChange={(e) => {
                if (isSupportedDateInput(e.target.value) || e.target.value === '') setDate(e.target.value);
              }}
              onPaste={datePasteHandler(setDate)}
              disabled={!enabled.date || submitting}
              aria-label="바꿀 날짜"
              className={INPUT_CLASS}
            />
          </div>

          {/* 회차 */}
          <div className="grid grid-cols-[7.5rem_1fr] items-center gap-2">
            <label className="flex items-center gap-2 text-sm text-surface-700 dark:text-surface-300 cursor-pointer">
              <input
                type="checkbox"
                checked={enabled.session}
                onChange={() => toggle('session')}
                disabled={submitting}
                className="w-4 h-4 accent-primary-600"
              />
              회차
            </label>
            <input
              type="number"
              min={1}
              value={session}
              onChange={(e) => setSession(e.target.value)}
              disabled={!enabled.session || submitting}
              aria-label="바꿀 회차"
              className={INPUT_CLASS}
            />
          </div>

          {/* 유료/무료 — 개별·출석·단체 실적만 쓴다 */}
          {showPaidField && (
            <div className="grid grid-cols-[7.5rem_1fr] items-center gap-2">
              <label className="flex items-center gap-2 text-sm text-surface-700 dark:text-surface-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={enabled.isPaid}
                  onChange={() => toggle('isPaid')}
                  disabled={submitting}
                  className="w-4 h-4 accent-primary-600"
                />
                유료/무료
              </label>
              <select
                value={isPaid}
                onChange={(e) => setIsPaid(e.target.value as 'null' | 'true' | 'false')}
                disabled={!enabled.isPaid || submitting}
                aria-label="바꿀 유료/무료"
                className={INPUT_CLASS}
              >
                <option value="null">미지정</option>
                <option value="true">유료</option>
                <option value="false">무료</option>
              </select>
            </div>
          )}

          {/* 메모 */}
          <div className="grid grid-cols-[7.5rem_1fr] items-start gap-2">
            <label className="flex items-center gap-2 text-sm text-surface-700 dark:text-surface-300 cursor-pointer pt-1.5">
              <input
                type="checkbox"
                checked={enabled.note}
                onChange={() => toggle('note')}
                disabled={submitting}
                className="w-4 h-4 accent-primary-600"
              />
              활동
            </label>
            <div>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                disabled={!enabled.note || submitting}
                rows={2}
                maxLength={500}
                placeholder="비워 두면 활동이 지워집니다"
                aria-label="바꿀 활동"
                className={INPUT_CLASS}
              />
            </div>
          </div>
        </div>

        <p className="text-xs text-surface-500 dark:text-surface-400">
          사업과 대상(이용자·단체·직원)은 일괄로 바꿀 수 없습니다. 오른쪽 상세에서 한 건씩 옮겨 주세요.
        </p>

        <div className="flex gap-2 justify-end pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="px-4 py-2 bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 text-surface-900 dark:text-surface-100 disabled:opacity-50 text-sm font-medium rounded"
          >
            취소
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={submitting || nothingChecked || records.length === 0}
            className="px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-sm font-medium rounded"
          >
            {submitting ? '수정 중...' : `${records.length}건 수정`}
          </button>
        </div>
      </div>
    </Modal>
  );
}
