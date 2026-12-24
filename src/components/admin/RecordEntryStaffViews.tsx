import { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { createPerformanceRecord } from '../../lib/api/performance';
import { orgMemberRoleLabel, type OrgMember } from '../../lib/api/users';
import { dateInFiscalYear } from '../../lib/dateUtils';
import { datePasteHandler } from '../../lib/datePaste';
import type { CategoryNode } from '../../types/category';
import { Section, EditField } from './RecordEntryForms';
import { capCategoryList, CategoryListMoreHint } from './RecordEntryFormHelpers';
import { NoAssignedCategoriesNotice } from './NoAssignedCategoriesNotice';
import { matchesSearch } from '../../lib/searchMatch';

// 직원이 먼저 선택된 상태에서 사업을 고르는 단계.
export function StaffCategoryPickView({
  staff,
  categories,
  onPick,
}: {
  staff: OrgMember;
  categories: CategoryNode[];
  onPick: (id: string) => void;
}) {
  const [search, setSearch] = useState('');
  const filtered = useMemo(() => {
    if (!search.trim()) return categories;
    return categories.filter((c) => matchesSearch(search, c.path, c.name));
  }, [categories, search]);

  return (
    <div className="p-4 space-y-3">
      <div className="px-3 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800">
        <p className="text-xs text-surface-500 mb-0.5">선택한 직원</p>
        <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-400 truncate">
          {staff.name}
        </p>
      </div>
      <input
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="사업 이름·경로로 검색"
        autoFocus
        className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded-lg bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden"
      />
      <div className="space-y-2">
        {filtered.length === 0 ? (
          categories.length === 0 ? (
            <NoAssignedCategoriesNotice />
          ) : (
            <p className="text-sm text-surface-500 py-4 text-center">
              검색 결과가 없습니다.
            </p>
          )
        ) : (
          capCategoryList(filtered).shown.map((c) => (
            <button
              key={c.id}
              onClick={() => onPick(c.id)}
              className="w-full text-left px-3 py-2 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 hover:bg-surface-50 dark:hover:bg-surface-800/50"
            >
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-primary-100 dark:bg-primary-900/30 flex items-center justify-center text-sm text-primary-700 dark:text-primary-300 shrink-0">
                  📋
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 truncate">
                    {c.name}
                  </p>
                  <p className="text-xs text-surface-500 mt-0.5 truncate">{c.path}</p>
                </div>
              </div>
            </button>
          ))
        )}
        <CategoryListMoreHint hidden={capCategoryList(filtered).hidden} />
      </div>
    </div>
  );
}

// 직원+사업이 모두 선택된 상태의 STAFF 단일 등록 패널.
export function StaffSingleRecordPanel({
  staff,
  category,
  onSaved,
}: {
  staff: OrgMember;
  category: CategoryNode;
  onSaved: (shouldClose?: boolean) => void;
}) {
  const [date, setDate] = useState(() => dateInFiscalYear(category.fiscalYear));
  const [session, setSession] = useState(1);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit() {
    setSaving(true);
    try {
      await createPerformanceRecord({
        recordType: 'STAFF',
        categoryId: category.id,
        date,
        session,
        participantUserId: staff.id,
        note: note || null,
      });
      toast.success('등록되었습니다.');
      onSaved();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '등록에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="p-4 space-y-5">
      <div className="grid grid-cols-2 gap-3">
        <div className="px-3 py-2 rounded-lg bg-primary-50 dark:bg-primary-900/20 border border-primary-200 dark:border-primary-800">
          <p className="text-xs text-surface-500 mb-0.5">사업</p>
          <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 truncate">
            {category.name}
          </p>
          <p className="text-[11px] text-surface-500 mt-0.5 truncate">{category.path}</p>
        </div>
        <div className="px-3 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800">
          <p className="text-xs text-surface-500 mb-0.5">선택한 직원</p>
          <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-400 truncate">
            {staff.name}
          </p>
          <p className="text-[11px] text-surface-500 mt-0.5 truncate">{orgMemberRoleLabel(staff.role)}</p>
        </div>
      </div>

      <Section title="입력 옵션">
        <div className="grid grid-cols-2 gap-3">
          <EditField label="날짜">
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              onPaste={datePasteHandler(setDate)}
              className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
            />
          </EditField>
          <EditField label="회차">
            <input
              type="number"
              min={1}
              value={session}
              onChange={(e) => setSession(Math.max(1, Number(e.target.value)))}
              className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
            />
          </EditField>
        </div>
      </Section>

      <Section title="직원 실적 세부사항">
        <EditField label="비고">
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="특이사항 입력"
            className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          />
        </EditField>
      </Section>

      <div className="flex justify-end gap-2 pt-2">
        <button
          onClick={submit}
          disabled={saving}
          className="px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-sm font-semibold rounded shadow active:scale-95 transition-all"
        >
          {saving ? '등록 중...' : '직원 실적 등록'}
        </button>
      </div>
    </div>
  );
}
