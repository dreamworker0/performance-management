/**
 * AttendanceForm — 출석부(ATTENDANCE) 일괄 등록 폼. 사업별 등록 명단 기반 체크박스.
 */
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { createBulkRecords, getEnrollments } from '../../lib/api/performance';
import type { Enrollment } from '../../types/performance';
import { EditField } from './RecordEntryFormHelpers';
import { useUnsavedGuard } from '../../hooks/useUnsavedGuard';

/** 명단에 적을 생년월일. 서버가 주는 ISO 문자열에서 날짜 부분만 쓴다. */
function birthDateOf(e: Enrollment): string {
  return e.client.profile?.birthDate?.slice(0, 10) ?? '';
}

export function AttendanceForm({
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
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [loading, setLoading] = useState(true);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [keepOpen, setKeepOpen] = useState(false);
  /**
   * 이번에 등록할 건들의 유료/무료.
   *
   * 기본값 'enrollment'는 예전 동작 그대로 — 명단에 적어 둔 각자의 기본값을 따른다.
   * 그 날만 무료로 연 수업처럼 다르게 넣어야 할 때 여기서 한 번에 덮어쓴다.
   */
  const [paidMode, setPaidMode] = useState<'enrollment' | 'true' | 'false'>('enrollment');

  // 명단을 체크해 둔 것은 다시 하려면 그만큼 다시 눌러야 한다.
  useUnsavedGuard(checked.size > 0, '출석부 입력');

  useEffect(() => {
    setLoading(true);
    setChecked(new Set());
    getEnrollments(categoryId)
      .then(setEnrollments)
      .catch(() => toast.error('명단을 불러오지 못했습니다.'))
      .finally(() => setLoading(false));
  }, [categoryId]);

  function toggle(id: string) {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function submit() {
    if (checked.size === 0) {
      toast.error('체크된 이용자가 없습니다.');
      return;
    }
    setSaving(true);
    try {
      const result = await createBulkRecords({
        recordType: 'ATTENDANCE',
        categoryId,
        date,
        session,
        entries: Array.from(checked).map((clientId) => ({
          clientId,
          isPaid: paidMode === 'enrollment'
            ? enrollments.find((e) => e.clientId === clientId)?.defaultIsPaid ?? null
            : paidMode === 'true',
        })),
      });
      toast.success(`${result.added}건 등록 (중복 ${result.requested - result.added}건 제외)`);
      setChecked(new Set());
      onSaved(!keepOpen);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '등록에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <p className="text-sm text-surface-500">불러오는 중...</p>;
  if (enrollments.length === 0) {
    return (
      <div className="text-center py-6">
        <p className="text-sm text-surface-600 dark:text-surface-400 mb-2">
          이 사업에 등록된 명단이 없습니다.
        </p>
        <a
          href={`/admin/enrollments?categoryId=${categoryId}`}
          className="text-sm text-primary-600 underline"
        >
          명단 관리에서 이용자를 먼저 등록하세요 →
        </a>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-xs text-surface-600 dark:text-surface-400">
          명단 {enrollments.length}명 · 체크 {checked.size}명
        </p>
        <div className="flex gap-1">
          <button
            onClick={() => setChecked(new Set(enrollments.map((e) => e.clientId)))}
            className="text-xs px-2 py-1 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300 rounded border border-surface-300 dark:border-surface-600"
          >
            전체 선택
          </button>
          <button
            onClick={() => setChecked(new Set())}
            className="text-xs px-2 py-1 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300 rounded border border-surface-300 dark:border-surface-600"
          >
            전체 해제
          </button>
        </div>
      </div>
      <div className="border border-surface-200 dark:border-surface-700 rounded max-h-72 overflow-y-auto">
        {enrollments.map((e) => (
          <label
            key={e.id}
            className="flex items-center gap-2 px-3 py-2 hover:bg-surface-50 dark:hover:bg-surface-800/50 cursor-pointer border-b border-surface-100 dark:border-surface-700 last:border-0"
          >
            <input
              type="checkbox"
              checked={checked.has(e.clientId)}
              onChange={() => toggle(e.clientId)}
            />
            <span className="flex-1 min-w-0">
              <span className="block text-sm text-surface-900 dark:text-surface-100 truncate">
                {e.client.name}
              </span>
              {/* 한 사업 안에 동명이인이 있으면 이름만으로는 누구를 체크하는지 알 수 없다.
                  이용자 코드로 대조하려면 이용자 관리 화면을 따로 열어야 했다 —
                  생년월일을 함께 적어 그 왕복을 없앤다. */}
              <span className="block text-xs text-surface-500 font-mono truncate">
                {[birthDateOf(e), e.client.clientNumber].filter(Boolean).join(' · ')}
              </span>
            </span>
            {e.defaultIsPaid !== null && (
              <span
                className={`text-xs px-1.5 py-0.5 rounded ${
                  e.defaultIsPaid
                    ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
                    : 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300'
                }`}
              >
                {e.defaultIsPaid ? '유료' : '무료'}
              </span>
            )}
          </label>
        ))}
      </div>
      <EditField label="유료/무료">
        <select
          value={paidMode}
          onChange={(ev) => setPaidMode(ev.target.value as 'enrollment' | 'true' | 'false')}
          aria-label="유료/무료"
          className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
        >
          <option value="enrollment">명단 기준</option>
          <option value="false">무료</option>
          <option value="true">유료</option>
        </select>
      </EditField>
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
        disabled={saving || checked.size === 0}
        className="w-full px-3 py-2 text-sm font-medium rounded bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white"
      >
        {saving ? '등록 중...' : `${checked.size}명 출석 일괄 등록`}
      </button>
    </div>
  );
}
