/**
 * AttendanceForm — 출석부(ATTENDANCE) 일괄 등록 폼. 사업별 등록 명단 기반 체크박스.
 */
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { createBulkRecords, getEnrollments } from '../../lib/api/performance';
import type { Enrollment } from '../../types/performance';
import { useConfirm } from '../../hooks/useConfirm';
import { EditField } from './RecordEntryFormHelpers';
import { useUnsavedGuard } from '../../hooks/useUnsavedGuard';

/** 명단에 적을 생년월일. 서버가 주는 ISO 문자열에서 날짜 부분만 쓴다. */
function birthDateOf(e: Enrollment): string {
  return e.client.profile?.birthDate?.slice(0, 10) ?? '';
}

/** 이름이 같은 사람이 있으면 생년월일을 붙여 가린다. */
function nameOf(e: Enrollment, all: Enrollment[]): string {
  const birth = birthDateOf(e);
  const sameName = all.filter((x) => x.client.name === e.client.name).length > 1;
  return sameName && birth ? `${e.client.name}(${birth})` : e.client.name;
}

/** 확인창에 이름을 다 적으면 버튼이 화면 밖으로 밀린다. */
const MAX_LISTED = 10;

export function AttendanceForm({
  categoryId,
  categoryIsPaid,
  date,
  session,
  onSaved,
}: {
  categoryId: string;
  /** 사업에 정해 둔 유료/무료 — 명단에 개인별 값이 비어 있을 때 쓴다. */
  categoryIsPaid?: boolean | null;
  date: string;
  session: number;
  onSaved: (shouldClose?: boolean) => void;
}) {
  const { confirm } = useConfirm();
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [loading, setLoading] = useState(true);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [keepOpen, setKeepOpen] = useState(false);
  /**
   * 이번에 등록할 건들의 유료/무료.
   *
   * 기본값 'enrollment'는 명단에 적어 둔 각자의 값을 따르고, 비어 있으면 사업에 정한 값을 쓴다.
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

  function toEntry(clientId: string) {
    return {
      clientId,
      isPaid: paidMode === 'enrollment'
        ? enrollments.find((e) => e.clientId === clientId)?.defaultIsPaid ?? categoryIsPaid ?? null
        : paidMode === 'true',
    };
  }

  /**
   * 이미 실적이 있어 빠진 사람을 이름으로 보여 주고, 다음 회차로 넣을지 묻는다.
   * 새로 넣은 건수와 넣지 못한 사람의 id를 돌려준다.
   */
  async function offerNextSession(duplicates: Array<{ clientId: string; nextSession: number }>): Promise<{ added: number; failed: string[] }> {
    const lines = duplicates.slice(0, MAX_LISTED).map((d) => {
      const e = enrollments.find((x) => x.clientId === d.clientId);
      return `· ${e ? nameOf(e, enrollments) : '이용자'} → ${d.nextSession}회차`;
    });
    if (duplicates.length > MAX_LISTED) lines.push(`· 외 ${duplicates.length - MAX_LISTED}명`);

    const ok = await confirm({
      title: '이미 등록된 이용자가 있습니다',
      message: `${duplicates.length}명은 이 날짜 ${session}회차에 이미 실적이 있어 등록하지 않았습니다.\n\n${lines.join('\n')}\n\n하루에 두 번 이상 참여했다면 다음 회차로 등록할 수 있습니다.`,
      confirmText: '다음 회차로 등록',
      cancelText: '빼고 마치기',
    });
    if (ok !== true) return { added: 0, failed: [] };

    // 사람마다 비어 있는 회차가 다를 수 있어 회차별로 나눠 보낸다.
    const bySession = new Map<number, string[]>();
    for (const d of duplicates) bySession.set(d.nextSession, [...(bySession.get(d.nextSession) ?? []), d.clientId]);

    let added = 0;
    const failed: string[] = [];
    for (const [nextSession, clientIds] of bySession) {
      try {
        const r = await createBulkRecords({
          recordType: 'ATTENDANCE', categoryId, date, session: nextSession, entries: clientIds.map(toEntry),
        });
        added += r.added;
        if (r.duplicates) failed.push(...r.duplicates.map((d) => d.clientId));
      } catch {
        failed.push(...clientIds);
      }
    }
    if (added > 0) toast.success(`${added}건을 다음 회차로 등록했습니다.`);
    if (failed.length > 0) toast.error(`${failed.length}명은 다음 회차로 등록하지 못했습니다. 체크된 이용자를 확인한 뒤 다시 등록해 주세요.`);
    return { added, failed };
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
        entries: Array.from(checked).map(toEntry),
      });
      if (result.duplicates && result.duplicates.length > 0) {
        if (result.added > 0) toast.success(`${result.added}건 등록`);
        const { added, failed } = await offerNextSession(result.duplicates);
        setChecked(new Set(failed));
        // 한 건도 저장되지 않았으면 부모에게 "저장됨"을 알리지 않는다 — 직원 화면이 저장 완료를 띄운다.
        if (result.added + added === 0) {
          if (failed.length === 0) toast('새로 등록한 실적이 없습니다.', { icon: 'ℹ️' });
          return;
        }
        // 못 넣은 사람이 남았으면 목록만 새로 읽고 창은 열어 둔다.
        onSaved(failed.length === 0 && !keepOpen);
        return;
      }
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
          <option value="enrollment">
            {categoryIsPaid == null ? '명단 기준' : `명단 기준 (비어 있으면 ${categoryIsPaid ? '유료' : '무료'})`}
          </option>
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
