import { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { getCategories } from '../../lib/api/categories';
import { getEnrollments, getPerformanceRecords, createBulkRecords, deletePerformanceRecord } from '../../lib/api/performance';
import type { CategoryNode } from '../../types/category';
import type { Enrollment, PerformanceRecord } from '../../types/performance';
import { GENDER_LABEL, computeAge } from '../../types/client';

// ── 날짜 유틸 ────────────────────────────────────────────────────
function toDateStr(d: Date): string {
  // toISOString()은 UTC 기준 → 한국(UTC+9)에서 날짜가 하루 빠지는 버그 방지
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
function addDays(dateStr: string, delta: number): string {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + delta);
  return toDateStr(d);
}
function formatKorean(dateStr: string): string {
  const d = new Date(dateStr + 'T00:00:00');
  const days = ['일', '월', '화', '수', '목', '금', '토'];
  return `${d.getMonth() + 1}월 ${d.getDate()}일 (${days[d.getDay()]})`;
}
function isToday(dateStr: string): boolean {
  return dateStr === toDateStr(new Date());
}

// ── 메인 컴포넌트 ─────────────────────────────────────────────────
export default function InstructorAttendancePage() {
  const [categories, setCategories] = useState<CategoryNode[]>([]);
  const [categoryId, setCategoryId] = useState('');
  const [date, setDate] = useState(toDateStr(new Date()));
  const [catLoading, setCatLoading] = useState(true);

  useEffect(() => {
    setCatLoading(true);
    getCategories(undefined, true)
      .then((rows) => {
        const leafs = rows.filter((c) => c.isLeaf && c.isActive);
        leafs.sort((a, b) => a.path.localeCompare(b.path, 'ko'));
        setCategories(leafs);
        if (leafs.length > 0) setCategoryId(leafs[0].id);
      })
      .catch(() => toast.error('담당 수업을 불러오지 못했습니다.'))
      .finally(() => setCatLoading(false));
  }, []);

  if (catLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="w-8 h-8 spinner" />
      </div>
    );
  }

  if (categories.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center gap-3">
        <div className="w-16 h-16 rounded-full bg-surface-100 dark:bg-surface-800 flex items-center justify-center">
          <svg className="w-8 h-8 text-surface-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 6.042A8.967 8.967 0 006 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 016 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 016-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0018 18a8.967 8.967 0 00-6 2.292m0-14.25v14.25" />
          </svg>
        </div>
        <p className="text-sm font-medium text-surface-700 dark:text-surface-300">담당 수업이 없습니다</p>
        <p className="text-xs text-surface-500">관리자에게 수업 배정을 요청해주세요.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* 수업 선택 */}
      <div className="space-y-1">
        <p className="text-xs font-medium text-surface-500 dark:text-surface-400">수업 선택</p>
        {categories.length === 1 ? (
          <div className="px-3 py-2.5 rounded-xl bg-primary-50 dark:bg-primary-900/20 border border-primary-200 dark:border-primary-800">
            <p className="text-sm font-semibold text-primary-700 dark:text-primary-300">{categories[0].name}</p>
            <p className="text-xs text-primary-500 mt-0.5">{categories[0].path}</p>
          </div>
        ) : (
          <select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="w-full px-3 py-2.5 border border-surface-300 dark:border-surface-600 rounded-xl bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 font-medium"
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        )}
      </div>

      {/* 날짜 선택 */}
      <DateNavigator date={date} onDateChange={setDate} />

      {/* 출석 체크 패널 */}
      {categoryId && (
        <AttendanceCheckPanel
          key={`${categoryId}-${date}`}
          categoryId={categoryId}
          date={date}
          readOnly={!isToday(date)}
        />
      )}
    </div>
  );
}

// ── 날짜 네비게이터 ───────────────────────────────────────────────
function DateNavigator({ date, onDateChange }: { date: string; onDateChange: (d: string) => void }) {
  const today = toDateStr(new Date());
  const isAtToday = date === today;

  return (
    <div className="flex items-center justify-between bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-700 rounded-xl px-3 py-2">
      <button
        onClick={() => onDateChange(addDays(date, -1))}
        className="flex items-center justify-center w-10 h-10 rounded-lg text-surface-500 hover:text-surface-900 dark:hover:text-surface-100 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors"
        aria-label="이전 날짜"
      >
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
        </svg>
      </button>

      <div className="flex flex-col items-center gap-0.5">
        <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">
          {formatKorean(date)}
        </p>
        {isToday(date) && (
          <span className="text-[10px] font-medium bg-primary-100 dark:bg-primary-900/30 text-primary-600 dark:text-primary-400 px-1.5 py-0.5 rounded-full">
            오늘
          </span>
        )}
        {!isToday(date) && (
          <button
            onClick={() => onDateChange(today)}
            className="text-[10px] text-primary-500 hover:underline"
          >
            오늘로 이동
          </button>
        )}
      </div>

      <button
        onClick={() => onDateChange(addDays(date, 1))}
        disabled={isAtToday}
        className="flex items-center justify-center w-10 h-10 rounded-lg text-surface-500 hover:text-surface-900 dark:hover:text-surface-100 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
        aria-label="다음 날짜"
      >
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
        </svg>
      </button>
    </div>
  );
}

// ── 출석 체크 패널 ────────────────────────────────────────────────
function AttendanceCheckPanel({ categoryId, date, readOnly }: { categoryId: string; date: string; readOnly: boolean }) {
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [existingRecords, setExistingRecords] = useState<PerformanceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // 체크 상태: clientId → record.id (출석O) 또는 undefined (출석X)
  // 초기값은 기존 기록에서 채움
  const [checked, setChecked] = useState<Map<string, string | null>>(new Map());
  const [dirty, setDirty] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [enrList, recList] = await Promise.all([
        getEnrollments(categoryId),
        getPerformanceRecords({ categoryId, recordType: 'ATTENDANCE', from: date, to: date }),
      ]);
      setEnrollments(enrList);
      setExistingRecords(recList);

      // 기존 출석 기록으로 초기 체크 상태 구성
      const initMap = new Map<string, string | null>();
      enrList.forEach((e) => initMap.set(e.clientId, null));
      recList.forEach((r) => { if (r.clientId) initMap.set(r.clientId, r.id); });
      setChecked(initMap);
      setDirty(false);
    } catch {
      toast.error('출석 정보를 불러오지 못했습니다.');
    } finally {
      setLoading(false);
    }
  }, [categoryId, date]);

  useEffect(() => { load(); }, [load]);

  // 기존 출석된 clientId 집합 (초기값 기준)
  const initialCheckedIds = useMemo(
    () => new Set(existingRecords.map((r) => r.clientId).filter(Boolean) as string[]),
    [existingRecords],
  );

  function toggle(clientId: string) {
    setChecked((prev) => {
      const next = new Map(prev);
      if (next.get(clientId) !== null) {
        // 출석 → 미출석
        next.set(clientId, null);
      } else {
        // 미출석 → 출석 (새 항목이므로 임시로 'pending' 표시)
        next.set(clientId, 'pending');
      }
      return next;
    });
    setDirty(true);
  }

  async function handleSave() {
    if (!dirty) return;
    setSaving(true);
    try {
      // 추가할 항목: 현재 체크O, 기존 기록 없던 것
      const toAdd = enrollments
        .filter((e) => checked.get(e.clientId) !== null && !initialCheckedIds.has(e.clientId))
        .map((e) => ({ clientId: e.clientId }));

      // 삭제할 항목: 현재 체크X, 기존 기록 있던 것
      const toDelete = existingRecords.filter((r) => r.clientId && checked.get(r.clientId) === null);

      const tasks: Promise<unknown>[] = [];

      if (toAdd.length > 0) {
        tasks.push(createBulkRecords({ recordType: 'ATTENDANCE', categoryId, date, entries: toAdd }));
      }
      toDelete.forEach((r) => tasks.push(deletePerformanceRecord(r.id)));

      await Promise.all(tasks);

      const added = toAdd.length;
      const deleted = toDelete.length;
      if (added > 0 && deleted > 0) toast.success(`${added}명 추가, ${deleted}명 취소`);
      else if (added > 0) toast.success(`${added}명 출석 체크 완료`);
      else if (deleted > 0) toast.success(`${deleted}명 출석 취소`);
      else toast.success('저장 완료');

      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '저장에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  }

  const checkedCount = [...checked.values()].filter((v) => v !== null).length;
  const totalCount = enrollments.length;

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="w-6 h-6 spinner" />
      </div>
    );
  }

  if (enrollments.length === 0) {
    return (
      <div className="text-center py-10 bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-700 rounded-xl">
        <p className="text-sm text-surface-500">명단에 등록된 이용자가 없습니다.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* 이전 날짜 안내 */}
      {readOnly && (
        <div className="flex items-center gap-2 px-3 py-2.5 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-xl">
          <svg className="w-4 h-4 text-amber-500 flex-shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 1 0-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 0 0 2.25-2.25v-6.75a2.25 2.25 0 0 0-2.25-2.25H6.75a2.25 2.25 0 0 0-2.25 2.25v6.75a2.25 2.25 0 0 0 2.25 2.25Z" />
          </svg>
          <p className="text-xs text-amber-700 dark:text-amber-400">이전 날짜는 조회만 가능합니다.</p>
        </div>
      )}
      {/* 통계 바 */}
      <div className="flex items-center justify-between bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-700 rounded-xl px-4 py-3">
        <div className="flex items-center gap-3">
          <div>
            <p className="text-xs text-surface-500">출석</p>
            <p className="text-xl font-bold text-primary-600 dark:text-primary-400">{checkedCount}</p>
          </div>
          <div className="w-px h-8 bg-surface-200 dark:bg-surface-700" />
          <div>
            <p className="text-xs text-surface-500">전체</p>
            <p className="text-xl font-bold text-surface-700 dark:text-surface-300">{totalCount}</p>
          </div>
          <div className="w-px h-8 bg-surface-200 dark:bg-surface-700" />
          <div>
            <p className="text-xs text-surface-500">출석률</p>
            <p className="text-xl font-bold text-surface-700 dark:text-surface-300">
              {totalCount > 0 ? Math.round((checkedCount / totalCount) * 100) : 0}%
            </p>
          </div>
        </div>
        {!readOnly && (
          <button
            onClick={handleSave}
            disabled={!dirty || saving}
            className="px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-semibold rounded-xl transition-colors min-h-[44px]"
          >
            {saving ? '저장 중...' : '저장'}
          </button>
        )}
      </div>

      {/* 이용자 목록 */}
      <div className="bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-700 rounded-xl overflow-hidden">
        <ul className="divide-y divide-surface-100 dark:divide-surface-800">
          {enrollments.map((e) => {
            const isChecked = checked.get(e.clientId) !== null;
            const gender = e.client.profile?.gender
              ? GENDER_LABEL[e.client.profile.gender as keyof typeof GENDER_LABEL]
              : null;
            const age = e.client.profile?.birthDate
              ? `${computeAge(e.client.profile.birthDate)}세`
              : null;
            const initial = e.client.name?.slice(0, 1) ?? '?';

            return (
              <li key={e.clientId}>
                <button
                  type="button"
                  onClick={() => { if (!readOnly) toggle(e.clientId); }}
                  className={`w-full flex items-center gap-3 px-4 py-3 text-left transition-colors min-h-[60px] ${readOnly ? 'cursor-default' : ''} ${
                    isChecked
                      ? 'bg-primary-50 dark:bg-primary-900/20'
                      : readOnly ? '' : 'hover:bg-surface-50 dark:hover:bg-surface-800/50'
                  }`}
                >
                  {/* 아바타 */}
                  <div className={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-semibold flex-shrink-0 transition-colors ${
                    isChecked
                      ? 'bg-primary-500 text-white'
                      : 'bg-surface-200 dark:bg-surface-700 text-surface-600 dark:text-surface-300'
                  }`}>
                    {isChecked ? (
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={3} stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
                      </svg>
                    ) : initial}
                  </div>

                  {/* 이름 & 정보 */}
                  <div className="flex-1 min-w-0">
                    <p className={`text-sm font-semibold truncate ${isChecked ? 'text-primary-700 dark:text-primary-300' : 'text-surface-900 dark:text-surface-100'}`}>
                      {e.client.name}
                    </p>
                    <p className="text-xs text-surface-500 mt-0.5">
                      {[gender, age].filter(Boolean).join(' · ') || e.client.clientNumber}
                    </p>
                  </div>

                  {/* 출석 배지 */}
                  <div className={`px-2.5 py-1 rounded-full text-xs font-semibold flex-shrink-0 ${
                    isChecked
                      ? 'bg-primary-100 dark:bg-primary-900/40 text-primary-700 dark:text-primary-300'
                      : 'bg-surface-100 dark:bg-surface-800 text-surface-400'
                  }`}>
                    {isChecked ? '출석' : '미출석'}
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {/* 전체 선택 / 해제 (오늘만 표시) */}
      {!readOnly && (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              setChecked((prev) => {
                const next = new Map(prev);
                enrollments.forEach((e) => { if (next.get(e.clientId) === null) next.set(e.clientId, 'pending'); });
                return next;
              });
              setDirty(true);
            }}
            className="flex-1 py-2.5 text-sm font-medium rounded-xl border border-primary-300 dark:border-primary-700 text-primary-600 dark:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/20 transition-colors"
          >
            전원 출석
          </button>
          <button
            type="button"
            onClick={() => {
              setChecked((prev) => {
                const next = new Map(prev);
                enrollments.forEach((e) => next.set(e.clientId, null));
                return next;
              });
              setDirty(true);
            }}
            className="flex-1 py-2.5 text-sm font-medium rounded-xl border border-surface-300 dark:border-surface-600 text-surface-600 dark:text-surface-400 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors"
          >
            전원 해제
          </button>
        </div>
      )}

      {dirty && (
        <p className="text-center text-xs text-amber-600 dark:text-amber-400">
          변경사항이 있습니다. 저장 버튼을 눌러주세요.
        </p>
      )}
    </div>
  );
}
