/**
 * StaffForm — 직원 대상(STAFF) 실적 입력 폼. 직원을 다중 선택해서 일괄 등록.
 * 유료/무료·활동은 개별 입력과 같은 항목이며, 이 등록 묶음에 공통으로 붙는다.
 * 교육 시간·구분(2026-12)도 같다 — 같은 교육이면 참석자 모두 시간이 같다. 사람마다 다르면 따로 입력한다.
 */
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { getUsers } from '../../lib/api/users';
import { createBulkRecords, getPerformanceRecords } from '../../lib/api/performance';
import { parseStaffEdu, readStaffEdu, STAFF_EDU_TOPIC_MAX } from '../../types/performance';
import { useUnsavedGuard } from '../../hooks/useUnsavedGuard';
import { EditField } from './RecordEntryFormHelpers';

export function StaffForm({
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
  const [users, setUsers] = useState<Array<{ id: string; name: string; email: string }>>([]);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [isPaid, setIsPaid] = useState<'null' | 'true' | 'false'>('null');
  const [note, setNote] = useState('');
  const [eduHours, setEduHours] = useState('');
  const [eduTopic, setEduTopic] = useState('');
  // 예전에 쓴 교육 구분 — 고를 수 있게 보여 줘서 "학습모임"·"학습 모임"처럼 표기가 흩어지지 않게 한다.
  const [topicOptions, setTopicOptions] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [keepOpen, setKeepOpen] = useState(false);

  // 체크한 직원·적어 둔 활동이 있으면 메뉴 이동 전에 묻는다.
  useUnsavedGuard(checked.size > 0 || note.trim() !== '' || eduHours !== '' || eduTopic.trim() !== '', '직원 실적 입력');

  useEffect(() => {
    let alive = true;
    getPerformanceRecords({ recordType: 'STAFF', limit: '500' })
      .then((rows) => {
        if (!alive) return;
        const seen = new Set<string>();
        for (const r of rows) {
          const { topic } = readStaffEdu(r.extraValues);
          if (topic) seen.add(topic);
        }
        setTopicOptions([...seen]);
      })
      // 고를 목록이 없어도 손으로 적을 수 있다 — 알리지 않는다.
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    getUsers()
      .then((rows) => setUsers(rows.filter((u) => u.organizationId)))
      .catch(() => toast.error('직원 목록을 불러오지 못했습니다.'));
    setChecked(new Set());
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
      toast.error('체크된 직원이 없습니다.');
      return;
    }
    const edu = parseStaffEdu(eduHours, eduTopic);
    if ('error' in edu) {
      toast.error(edu.error);
      return;
    }
    const hasEdu = Object.keys(edu.values).length > 0;
    setSaving(true);
    try {
      const result = await createBulkRecords({
        recordType: 'STAFF',
        categoryId,
        date,
        session,
        entries: Array.from(checked).map((participantUserId) => ({
          participantUserId,
          isPaid: isPaid === 'null' ? null : isPaid === 'true',
          note: note.trim() || null,
          ...(hasEdu && { extraValues: edu.values }),
        })),
      });
      toast.success(`${result.added}건 등록 (중복 ${result.requested - result.added}건 제외)`);
      setChecked(new Set());
      setNote('');
      setEduHours('');
      setEduTopic('');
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
        체크한 직원을 참여자로 일괄 등록합니다.
      </p>
      <div className="flex items-center justify-between">
        <p className="text-xs text-surface-600 dark:text-surface-400">
          직원 {users.length}명 · 체크 {checked.size}명
        </p>
        <div className="flex gap-1">
          <button
            onClick={() => setChecked(new Set(users.map((u) => u.id)))}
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
        {users.map((u) => (
          <label
            key={u.id}
            className="flex items-center gap-2 px-3 py-2 hover:bg-surface-50 dark:hover:bg-surface-800/50 cursor-pointer border-b border-surface-100 dark:border-surface-700 last:border-0"
          >
            <input
              type="checkbox"
              checked={checked.has(u.id)}
              onChange={() => toggle(u.id)}
            />
            <span className="text-sm text-surface-900 dark:text-surface-100 flex-1 truncate">
              {u.name}
            </span>
            <span className="text-xs text-surface-500 truncate max-w-[140px]">{u.email}</span>
          </label>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <EditField label="유료/무료">
          <select
            value={isPaid}
            onChange={(e) => setIsPaid(e.target.value as 'null' | 'true' | 'false')}
            aria-label="유료/무료"
            className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          >
            <option value="null">무관</option>
            <option value="false">무료</option>
            <option value="true">유료</option>
          </select>
        </EditField>
        <EditField label="교육 시간(시간)">
          <input
            type="number"
            inputMode="decimal"
            min={0.1}
            max={24}
            step={0.1}
            value={eduHours}
            onChange={(e) => setEduHours(e.target.value)}
            aria-label="교육 시간(시간)"
            placeholder="예: 1.5"
            className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          />
        </EditField>
        <EditField label="교육 구분">
          <input
            type="text"
            list="staff-edu-topics"
            maxLength={STAFF_EDU_TOPIC_MAX}
            value={eduTopic}
            onChange={(e) => setEduTopic(e.target.value)}
            aria-label="교육 구분"
            placeholder="예: 학습모임"
            className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          />
          <datalist id="staff-edu-topics">
            {topicOptions.map((t) => <option key={t} value={t} />)}
          </datalist>
        </EditField>
        <EditField label="활동" colSpan>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            aria-label="활동"
            maxLength={500}
            rows={2}
            className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          />
        </EditField>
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
        disabled={saving || checked.size === 0}
        className="w-full px-3 py-2 text-sm font-medium rounded bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white"
      >
        {saving ? '등록 중...' : `${checked.size}명 등록`}
      </button>
    </div>
  );
}
