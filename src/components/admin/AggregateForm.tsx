/**
 * AggregateForm — 집계 실적(AGGREGATE) 입력 폼. 캠페인·후원 등 개별 식별이 어려운 사업용.
 */
import { useState } from 'react';
import toast from 'react-hot-toast';
import { createPerformanceRecord } from '../../lib/api/performance';
import { EditField } from './RecordEntryFormHelpers';
import { useUnsavedGuard } from '../../hooks/useUnsavedGuard';

export function AggregateForm({
  categoryId,
  date,
  session,
  onSaved,
}: {
  categoryId: string;
  date: string;
  session: number;
  onSaved: (shouldClose?: boolean) => void;
}) {
  const [freeMale, setFreeMale] = useState(0);
  const [freeFemale, setFreeFemale] = useState(0);
  const [paidMale, setPaidMale] = useState(0);
  const [paidFemale, setPaidFemale] = useState(0);
  // 성별을 세지 못한 인원 — 남·여에 나눠 적지 않게 따로 받는다.
  const [freeUnknown, setFreeUnknown] = useState(0);
  const [paidUnknown, setPaidUnknown] = useState(0);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [keepOpen, setKeepOpen] = useState(false);

  const total = freeMale + freeFemale + freeUnknown + paidMale + paidFemale + paidUnknown;

  // 센 숫자나 적은 활동이 있으면 메뉴 이동 전에 묻는다.
  useUnsavedGuard(
    total > 0 || note.trim() !== '',
    '실적 입력',
  );


  async function submit() {
    setSaving(true);
    try {
      await createPerformanceRecord({
        recordType: 'AGGREGATE',
        categoryId,
        date,
        session,
        freeMaleCount: freeMale,
        freeFemaleCount: freeFemale,
        paidMaleCount: paidMale,
        paidFemaleCount: paidFemale,
        freeUnknownCount: freeUnknown,
        paidUnknownCount: paidUnknown,
        note: note || null,
      });
      toast.success(`등록되었습니다. (연인원 ${total}명)`);
      setFreeMale(0);
      setFreeFemale(0);
      setPaidMale(0);
      setPaidFemale(0);
      setFreeUnknown(0);
      setPaidUnknown(0);
      setNote('');
      onSaved(!keepOpen);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '등록에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-surface-500">
        캠페인·후원 등 개별 식별이 어려운 사업. 같은 (사업, 날짜)에 여러 행 입력 가능 — 행 수가 진행 회수입니다.
      </p>
      <div className="grid grid-cols-3 gap-3">
        <EditField label="무료 남">
          <input
            type="number"
            min={0}
            value={freeMale}
            onChange={(e) => setFreeMale(Math.max(0, Number(e.target.value)))}
            className="w-full min-h-12 px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          />
        </EditField>
        <EditField label="무료 여">
          <input
            type="number"
            min={0}
            value={freeFemale}
            onChange={(e) => setFreeFemale(Math.max(0, Number(e.target.value)))}
            className="w-full min-h-12 px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          />
        </EditField>
        <EditField label="무료 미상">
          <input
            type="number"
            min={0}
            value={freeUnknown}
            onChange={(e) => setFreeUnknown(Math.max(0, Number(e.target.value)))}
            className="w-full min-h-12 px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          />
        </EditField>
        <EditField label="유료 남">
          <input
            type="number"
            min={0}
            value={paidMale}
            onChange={(e) => setPaidMale(Math.max(0, Number(e.target.value)))}
            className="w-full min-h-12 px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          />
        </EditField>
        <EditField label="유료 여">
          <input
            type="number"
            min={0}
            value={paidFemale}
            onChange={(e) => setPaidFemale(Math.max(0, Number(e.target.value)))}
            className="w-full min-h-12 px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          />
        </EditField>
        <EditField label="유료 미상">
          <input
            type="number"
            min={0}
            value={paidUnknown}
            onChange={(e) => setPaidUnknown(Math.max(0, Number(e.target.value)))}
            className="w-full min-h-12 px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          />
        </EditField>
        <div className="col-span-3">
          <EditField label="활동">
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={500}
              rows={2}
              className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
            />
          </EditField>
        </div>
      </div>
      <div className="text-sm text-surface-700 dark:text-surface-300">
        합계: <strong>{total}명</strong>
      </div>
      <div className="flex items-center gap-2 pt-1 pb-1">
        <label className="flex items-center gap-1.5 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={keepOpen}
            onChange={(e) => setKeepOpen(e.target.checked)}
            className="rounded border-surface-300 dark:border-surface-600 text-primary-600 focus:ring-primary-500 w-3.5 h-3.5"
          />
          <span className="text-xs text-surface-600 dark:text-surface-400">계속해서 실적 입력</span>
        </label>
      </div>
      <button
        onClick={submit}
        disabled={saving}
        className="w-full px-3 py-2 text-sm font-medium rounded bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white"
      >
        {saving ? '등록 중...' : '등록'}
      </button>
    </div>
  );
}
