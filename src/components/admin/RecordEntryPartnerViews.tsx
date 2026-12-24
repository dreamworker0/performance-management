import { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { createPerformanceRecord } from '../../lib/api/performance';
import { dateInFiscalYear } from '../../lib/dateUtils';
import { paidSelectValue } from '../../lib/paidDefault';
import { datePasteHandler } from '../../lib/datePaste';
import type { CategoryNode } from '../../types/category';
import { partnerTypeNames, type Partner } from '../../types/partner';
import { Section, EditField } from './RecordEntryForms';
import { capCategoryList, CategoryListMoreHint } from './RecordEntryFormHelpers';
import { NoAssignedCategoriesNotice } from './NoAssignedCategoriesNotice';
import { matchesSearch } from '../../lib/searchMatch';

// 단체가 먼저 선택된 상태에서 사업을 고르는 단계
export function PartnerCategoryPickView({
  partner,
  categories,
  onPick,
}: {
  partner: Partner;
  categories: CategoryNode[];
  onPick: (id: string) => void;
}) {
  const [search, setSearch] = useState('');
  const filtered = useMemo(() => {
    const list = categories;
    if (!search.trim()) return list;
    return list.filter((c) => matchesSearch(search, c.path, c.name));
  }, [categories, search]);

  return (
    <div className="p-4 space-y-3">
      <div className="px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800">
        <p className="text-xs text-surface-500 mb-0.5">선택한 단체</p>
        <p className="text-sm font-semibold text-amber-700 dark:text-amber-400 truncate">
          {partner.name}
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

// 단체가 고정(Lock)된 상태의 전용 실적 입력 패널
export function PartnerRecordPanel({
  partner,
  category,
  onSaved,
}: {
  partner: Partner;
  category: CategoryNode;
  onSaved: (shouldClose?: boolean) => void;
}) {
  const [date, setDate] = useState(() => dateInFiscalYear(category.fiscalYear));
  const [session, setSession] = useState(1);
  const [headCount, setHeadCount] = useState(1);
  // 사업 관리에서 정한 유료/무료로 시작한다. 정해 두지 않은 사업이면 지금처럼 비워 둔다.
  const [isPaid, setIsPaid] = useState(() => paidSelectValue(category.isPaid));
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit() {
    if (headCount < 1) {
      toast.error('인원수는 1 이상이어야 합니다.');
      return;
    }
    setSaving(true);
    try {
      await createPerformanceRecord({
        recordType: 'PARTNER',
        categoryId: category.id,
        date,
        session,
        partnerId: partner.id,
        headCount,
        isPaid: isPaid === 'null' ? null : isPaid === 'true',
        note: note || null,
      });
      toast.success(`등록되었습니다. (${headCount}명)`);
      onSaved();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '등록에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="p-4 space-y-5">
      {/* 사업·단체 헤더 */}
      <div className="grid grid-cols-2 gap-3">
        <div className="px-3 py-2 rounded-lg bg-primary-50 dark:bg-primary-900/20 border border-primary-200 dark:border-primary-800">
          <p className="text-xs text-surface-500 mb-0.5">사업</p>
          <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 truncate">
            {category.name}
          </p>
          <p className="text-[11px] text-surface-500 mt-0.5 truncate">{category.path}</p>
        </div>
        <div className="px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800">
          <p className="text-xs text-surface-500 mb-0.5">선택한 단체</p>
          <p className="text-sm font-semibold text-amber-700 dark:text-amber-400 truncate">
            {partner.name}
          </p>
          <p className="text-[11px] text-surface-500 mt-0.5 truncate">{partnerTypeNames(partner)}</p>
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

      <Section title="단체 실적 세부사항">
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <EditField label="참여 인원수">
              <input
                type="number"
                min={1}
                value={headCount}
                onChange={(e) => setHeadCount(Math.max(1, Number(e.target.value)))}
                className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
              />
            </EditField>
            <EditField label="유료/무료">
              <select
                value={isPaid}
                onChange={(e) => setIsPaid(e.target.value as 'null' | 'true' | 'false')}
                className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
              >
                <option value="null">해당 없음</option>
                <option value="true">유료</option>
                <option value="false">무료</option>
              </select>
            </EditField>
          </div>
          <EditField label="비고">
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="특이사항 입력"
              className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
            />
          </EditField>
        </div>
      </Section>

      <div className="flex justify-end gap-2 pt-2">
        <button
          onClick={submit}
          disabled={saving}
          className="px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-sm font-semibold rounded shadow active:scale-95 transition-all"
        >
          {saving ? '등록 중...' : '단체 실적 등록'}
        </button>
      </div>
    </div>
  );
}
