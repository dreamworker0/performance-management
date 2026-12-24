import { useMemo, useState } from 'react';
import { dateInFiscalYear } from '../../lib/dateUtils';
import { datePasteHandler } from '../../lib/datePaste';
import type { CategoryNode } from '../../types/category';
import type { ClientListItem } from '../../types/client';
import { Section, EditField, IndividualForm } from './RecordEntryForms';
import { capCategoryList, CategoryListMoreHint } from './RecordEntryFormHelpers';
import { NoAssignedCategoriesNotice } from './NoAssignedCategoriesNotice';
import { matchesSearch } from '../../lib/searchMatch';

// 이용자가 먼저 선택된 상태에서 사업을 고르는 단계.
// 직원 전용 사업은 INDIVIDUAL 대상이 아니므로 숨긴다.
export function ClientCategoryPickView({
  clients,
  categories,
  onPick,
}: {
  clients: ClientListItem[];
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
      <div className="px-3 py-2 rounded-lg bg-sky-50 dark:bg-sky-900/20 border border-sky-200 dark:border-sky-800">
        <p className="text-xs text-surface-500 mb-0.5">선택한 이용자 ({clients.length}명)</p>
        <p className="text-sm font-semibold text-sky-700 dark:text-sky-400 truncate" title={clients.map(c => c.name).join(', ')}>
          {clients.map((c) => c.name).join(', ')}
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

// 이용자+사업이 모두 선택된 상태의 INDIVIDUAL 전용 입력 패널.
// 유형 선택 단계는 생략 — 이용자 컨텍스트에선 INDIVIDUAL만 의미가 있다.
export function ClientIndividualPanel({
  clients,
  category,
  onSaved,
}: {
  clients: ClientListItem[];
  category: CategoryNode;
  onSaved: (shouldClose?: boolean) => void;
}) {
  const [date, setDate] = useState(() => dateInFiscalYear(category.fiscalYear));
  const [session, setSession] = useState(1);

  return (
    <div className="p-4 space-y-5">
      {/* 사업·이용자 헤더 */}
      <div className="grid grid-cols-2 gap-3">
        <div className="px-3 py-2 rounded-lg bg-primary-50 dark:bg-primary-900/20 border border-primary-200 dark:border-primary-800">
          <p className="text-xs text-surface-500 mb-0.5">사업</p>
          <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 truncate">
            {category.name}
          </p>
          <p className="text-[11px] text-surface-500 mt-0.5 truncate">{category.path}</p>
        </div>
        <div className="px-3 py-2 rounded-lg bg-sky-50 dark:bg-sky-900/20 border border-sky-200 dark:border-sky-800 max-h-20 overflow-y-auto">
          <p className="text-xs text-surface-500 mb-0.5">이용자 ({clients.length}명)</p>
          <p className="text-sm font-semibold text-sky-700 dark:text-sky-400 truncate" title={clients.map(c => c.name).join(', ')}>
            {clients.map((c) => c.name).join(', ')}
          </p>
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

      <Section title="개별 실적 입력">
        <IndividualForm
          categoryId={category.id}
          categoryIsPaid={category.isPaid}
          date={date}
          session={session}
          onSaved={onSaved}
          lockedClients={clients}
        />
      </Section>
    </div>
  );
}
