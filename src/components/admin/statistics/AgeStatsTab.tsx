import { useExportScopeReport, type ExportScope } from './shared/useExportScopeReport';
import { useMemo } from 'react';
import toast from 'react-hot-toast';
import { CategoryTreeView } from './shared/CategoryTreeView';
import { getGroupKey } from './shared/categoryTreeUtils';
import { useCategorySelection } from './shared/useCategorySelection';
import type { CategoryTreeItem } from '../../../types/category';
import { getAgeStats, type AgeStatRow } from '../../../lib/api/statistics';
import { useAuth } from '../../../hooks/useAuth';
import { useMyOrganization } from '../../../hooks/useMyOrganization';
import type { AgeTableEntry, AgeTableGroupedRow } from '../../../lib/excelExport';
import { useStatsTab } from './shared/useStatsTab';
import { hasUnset, sumUnset } from '../../../lib/paidUnset';

interface Props {
  tree: CategoryTreeItem[];
  startDate: string;
  endDate: string;
  expanded: Set<string>;
  onToggle: (id: string) => void;
  /** 회계연도 분류 단계명 (집계 기준·열 머리글에 사용) */
  levelLabels: string[];
  /** 고른 사업을 위쪽 "실적 엑셀 내보내기"에 알린다 */
  onExportScopeChange?: (scope: ExportScope | null) => void;
}

export default function AgeStatsTab({ tree, startDate, endDate, expanded, onToggle, levelLabels, onExportScopeChange }: Props) {
  const { user } = useAuth();
  // "기관별" 행의 기관 칸에 적을 이름. 아직 못 받았거나 실패하면 서버가 붙인 '기관 전체'를 그대로 쓴다.
  const { organization } = useMyOrganization();
  const orgName = organization?.name?.trim() || null;
  const {
    checkedIds, onlyMine, setOnlyMine, groupDepth, setGroupDepth,
    isLeafLevel, headerCols, myLeafIds, checkedIdsKey, requestCategoryIds,
    handleCheck, handleCheckSubtree, handleClearAll, handleSelectAll,
  } = useCategorySelection({ tree, levelLabels, userId: user?.uid });
  useExportScopeReport(tree, requestCategoryIds, onExportScopeChange);
  const { rows, groupsByDepth, loading, exporting, runExport, isSidebarOpen, setIsSidebarOpen } =
    useStatsTab<AgeStatRow>({
      from: startDate,
      to: endDate,
      categoryIds: requestCategoryIds,
      selectionKey: checkedIdsKey,
      fetcher: getAgeStats,
      errorMessage: '나이대별 통계를 불러오지 못했습니다.',
      // 못 불러왔을 때만 말하면, 화면이 비어 보일 때 실패인지 자료가 없는 건지 알 수 없다.
      // 화면에 처음 들어왔을 때 한 번만 알린다(탭을 옮겨도 다시 알리지 않는다).
      noticeKey: 'statistics',
      loadedMessage: '실적 통계를 불러왔습니다.',
    });

  // 엑셀 집계표 다운로드 — 상태·에러 처리는 useStatsTab이 맡는다.
  function handleExportStatsExcel() {
    return runExport(async () => {
      const { downloadAgeStatsExcel } = await import('../../../lib/excelExport');
      const showGroups = isLeafLevel && checkedIds.size > 1;
      const entries = buildAgeGroupedEntries(processedRows, showGroups, groupDepth, isLeafLevel);
      const levelLabel = groupDepth <= 0 ? '기관별' : `${levelLabels[groupDepth - 1] ?? `${groupDepth}단계`}별`;

      return downloadAgeStatsExcel(
        entries,
        headerCols,
        isLeafLevel,
        `나이대별_실적집계표_${levelLabel}_${startDate}_${endDate}`,
        { onError: (msg) => toast.error(msg) }
      );
    }, '엑셀 나이대별 집계 보고서가 다운로드되었습니다.');
  }

  // groupDepth에 따른 로우 선택.
  //
  // 예전에는 여기서 리프 행의 실인원을 **합산**했다. 사업 분류별 탭과 같은 버그로,
  // 한 사람이 같은 소분류 아래 두 프로그램에 나오면 두 명으로 세졌다
  // (2026-09-06 장안종합사회복지관 제보). 실인원은 합이 아니라 합집합이라
  // 서버가 단계별로 접어 준 행을 그대로 쓴다.
  //
  // 나이대 행 순서(BAND_ORDER)는 서버가 AGE_BAND_ORDER 순으로 만들어 주므로
  // 여기서 다시 정렬하지 않는다.
  const processedRows = useMemo(() => {
    const withNames = (list: AgeStatRow[]) =>
      (list as Array<AgeStatRow & { name: string; path: string }>).map((r) => ({
        ...r,
        categoryName: r.name,
        categoryPath: r.path,
      }));

    if (isLeafLevel) return withNames(rows as AgeStatRow[]);

    const fromServer = groupsByDepth[groupDepth];
    // 서버가 그 단계를 주지 않았다면 접지 않고 리프를 그대로 보여준다 —
    // 합산해서 그럴듯한 틀린 수를 만드는 것보다 낫다.
    const picked = withNames((fromServer ?? rows) as AgeStatRow[]);
    // "기관별"(0단계) 행의 경로는 서버가 처음 만난 세부사업 것을 그대로 둔다 —
    // 그 첫 단계(부서명)가 '기관' 칸에 찍혔다. 기관 칸에는 행 이름('기관 전체')을 쓴다.
    // 기관 이름을 알면 그것으로 바꾼다 — 보고서에는 "기관 전체"보다 기관 이름이 맞다(2026-10-10 현장 요청).
    if (groupDepth <= 0 && fromServer) {
      return picked.map((r) => {
        const label = orgName ?? r.categoryName;
        return { ...r, categoryName: label, categoryPath: `/${label}` };
      });
    }
    return picked;
  }, [rows, groupsByDepth, groupDepth, isLeafLevel, orgName]);


  const showGroups = useMemo(() => isLeafLevel && checkedIds.size > 1, [isLeafLevel, checkedIds]);
  const tableEntries = useMemo(() => buildAgeGroupedEntries(processedRows, showGroups, groupDepth, isLeafLevel), [processedRows, showGroups, groupDepth, isLeafLevel]);

  return (
    <div className="flex flex-1 overflow-hidden">
      <aside className={`border-r border-gray-200 dark:border-gray-700 overflow-y-auto bg-gray-50 dark:bg-gray-900 transition-all duration-300 shrink-0 relative ${
        isSidebarOpen ? 'w-72 p-3' : 'w-0 p-0 border-r-0 overflow-hidden'
      }`}>
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-sm font-semibold text-gray-700 dark:text-gray-300">사업 선택</h2>
          <div className="flex items-center gap-2 shrink-0">
            {checkedIds.size > 0 ? (
              <button
                type="button"
                className="text-xs text-primary-600 dark:text-primary-400 hover:underline font-semibold"
                onClick={handleClearAll}
              >
                전체 해제
              </button>
            ) : (
              <button
                type="button"
                className="text-xs text-primary-600 dark:text-primary-400 hover:underline font-semibold"
                onClick={handleSelectAll}
              >
                전체 선택
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsSidebarOpen(false)}
              className="p-1 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-800 text-surface-400 dark:text-surface-500 hover:text-gray-600 transition-colors flex items-center justify-center shrink-0"
              title="사업 선택 접기"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="m18.75 5.25-7.5 7.5 7.5 7.5m-6-15L5.25 12l7.5 7.5" />
              </svg>
            </button>
          </div>
        </div>

        {/* 내 담당 사업 토글 */}
        {myLeafIds.size > 0 && (
          <label className="flex items-center gap-2 mb-3 px-2 py-1.5 rounded-lg bg-primary-50 dark:bg-primary-900/20 border border-primary-200 dark:border-primary-800 cursor-pointer select-none whitespace-nowrap overflow-hidden">
            <input
              type="checkbox"
              checked={onlyMine}
              onChange={(e) => setOnlyMine(e.target.checked)}
              className="w-3.5 h-3.5 rounded border-primary-400 text-primary-600 focus:ring-primary-500 accent-primary-600"
            />
            <span className="text-xs font-medium text-primary-700 dark:text-primary-300">
              내 담당 사업만
            </span>
            <span className="text-[10px] text-primary-500 dark:text-primary-400 ml-auto">
              {myLeafIds.size}개
            </span>
          </label>
        )}

        <div className="overflow-x-hidden">
          {tree.length === 0 ? (
            <p className="text-sm text-surface-500 dark:text-surface-400">등록된 사업이 없습니다.</p>
          ) : (
            <CategoryTreeView
              nodes={tree}
              expanded={expanded}
              onToggle={onToggle}
              multiSelect
              checkedIds={checkedIds}
              onCheck={handleCheck}
              onCheckSubtree={handleCheckSubtree}
            />
          )}
        </div>
      </aside>

      <main className="flex-1 overflow-hidden p-4 flex flex-col bg-white dark:bg-gray-950">
        {rows.length > 0 && (
          <div className="flex items-center gap-2 mb-4 bg-gray-50 dark:bg-gray-900 p-3 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-sm shrink-0 flex-wrap">
            {!isSidebarOpen && (
              <button
                type="button"
                onClick={() => setIsSidebarOpen(true)}
                className="mr-2 px-3 py-1.5 rounded-xl bg-primary-50 dark:bg-primary-950 text-primary-600 dark:text-primary-400 border border-primary-200 dark:border-primary-800 hover:bg-primary-100 dark:hover:bg-primary-900/40 transition-all shadow-sm flex items-center justify-center gap-1.5 font-semibold text-xs animate-fade-in"
                title="사업 선택 펼치기"
              >
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="m5.25 4.5 7.5 7.5-7.5 7.5m6-15 7.5 7.5-7.5 7.5" />
                </svg>
                사업 선택
              </button>
            )}
            <span className="text-xs font-semibold text-surface-500 dark:text-surface-400 dark:text-gray-400 flex items-center gap-1">
              📊 집계 기준:
            </span>
            <div className="flex bg-gray-200/60 dark:bg-gray-950 p-0.5 rounded-xl border border-gray-300/40 dark:border-gray-850">
              {/* 사업을 나누지 않은 기관 전체 나이 통계. */}
              <GroupLevelButton active={groupDepth === 0} onClick={() => setGroupDepth(0)}>
                기관별
              </GroupLevelButton>
              {levelLabels.map((label, i) => (
                <GroupLevelButton
                  key={i}
                  active={groupDepth === i + 1}
                  onClick={() => setGroupDepth(i + 1)}
                >
                  {label}별
                </GroupLevelButton>
              ))}
            </div>

            <button
              type="button"
              onClick={handleExportStatsExcel}
              disabled={exporting}
              className="ml-auto btn-secondary btn-sm flex items-center gap-1.5 border-surface-300 dark:border-surface-700 hover:border-primary-500 text-surface-700 dark:text-surface-300 rounded-lg text-xs px-3 py-1.5 shadow-sm transition-all"
            >
              {exporting ? (
                <span className="w-3.5 h-3.5 border-2 border-surface-500/30 border-t-surface-500 rounded-full animate-spin" />
              ) : (
                <svg className="w-4 h-4 text-green-600 dark:text-green-400" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m6.75 12-3-3m0 0-3 3m3-3v6m-1.5-15H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z" />
                </svg>
              )}
              엑셀 집계표 내보내기
            </button>
          </div>
        )}

        <div className="flex-1 overflow-auto">
          {loading ? (
            <div className="text-surface-500 dark:text-surface-400 py-4">불러오는 중...</div>
          ) : rows.length === 0 ? (
            <div className="text-surface-500 dark:text-surface-400 py-4">데이터가 없습니다.</div>
          ) : (
            <GroupedAgeStatsTable
              entries={tableEntries}
              // 머리글 칸 수와 맞춘다 — "기관별"(0단계)도 '기관' 칸이 하나 있다.
              hierarchyColsCount={headerCols.length}
              isLeafLevel={isLeafLevel}
              headerCols={headerCols}
            />
          )}
        </div>
      </main>
    </div>
  );
}

function GroupLevelButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
        active
          ? 'bg-white dark:bg-gray-800 text-primary-600 dark:text-primary-400 shadow-sm'
          : 'text-surface-500 dark:text-surface-400 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
      }`}
    >
      {children}
    </button>
  );
}

function buildAgeGroupedEntries(
  rows: Array<AgeStatRow & { categoryName: string; categoryPath: string }>,
  showGroups: boolean,
  groupDepth: number,
  isLeafLevel: boolean,
): AgeTableEntry[] {
  if (!showGroups) {
    return rows.map((r) => ({ type: 'row' as const, row: r }));
  }

  const groups = new Map<string, Array<AgeStatRow & { categoryName: string; categoryPath: string }>>();
  for (const r of rows) {
    const gKey = getGroupKey(r.categoryPath, groupDepth, isLeafLevel);
    if (!groups.has(gKey)) groups.set(gKey, []);
    groups.get(gKey)!.push(r);
  }

  const entries: AgeTableEntry[] = [];
  for (const [label, items] of groups) {
    for (const r of items) entries.push({ type: 'row', row: r });

    entries.push({
      type: 'subtotal',
      label: `${label} 소계`,
      uniquePaidMale: items.reduce((s, r) => s + r.uniquePaidMale, 0),
      uniquePaidFemale: items.reduce((s, r) => s + r.uniquePaidFemale, 0),
      uniqueFreeMale: items.reduce((s, r) => s + r.uniqueFreeMale, 0),
      uniqueFreeFemale: items.reduce((s, r) => s + r.uniqueFreeFemale, 0),
      uniqueClientTotal: items.reduce((s, r) => s + r.uniqueTotal, 0),
      totalPaidMale: items.reduce((s, r) => s + r.totalPaidMale, 0),
      totalPaidFemale: items.reduce((s, r) => s + r.totalPaidFemale, 0),
      totalFreeMale: items.reduce((s, r) => s + r.totalFreeMale, 0),
      totalFreeFemale: items.reduce((s, r) => s + r.totalFreeFemale, 0),
      ...sumUnset(items),
      totalUnknown: 0,
      total: items.reduce((s, r) => s + r.total, 0),
    });
  }
  return entries;
}

function GroupedAgeStatsTable({ entries, hierarchyColsCount, isLeafLevel, headerCols }: { entries: AgeTableEntry[]; hierarchyColsCount: number; isLeafLevel: boolean; headerCols: string[] }) {
  const grandTotals = useMemo(() => {
    const rowsOnly = entries.filter((e) => e.type === 'row') as AgeTableGroupedRow[];
    const unset = sumUnset(rowsOnly.map((e) => e.row));
    const sums = rowsOnly.reduce(
      (acc, r) => ({
        uniquePaidMale: acc.uniquePaidMale + r.row.uniquePaidMale,
        uniquePaidFemale: acc.uniquePaidFemale + r.row.uniquePaidFemale,
        uniqueFreeMale: acc.uniqueFreeMale + r.row.uniqueFreeMale,
        uniqueFreeFemale: acc.uniqueFreeFemale + r.row.uniqueFreeFemale,
        uniqueTotal: acc.uniqueTotal + r.row.uniqueTotal,
        totalPaidMale: acc.totalPaidMale + r.row.totalPaidMale,
        totalPaidFemale: acc.totalPaidFemale + r.row.totalPaidFemale,
        totalFreeMale: acc.totalFreeMale + r.row.totalFreeMale,
        totalFreeFemale: acc.totalFreeFemale + r.row.totalFreeFemale,
        total: acc.total + r.row.total,
      }),
      { uniquePaidMale: 0, uniquePaidFemale: 0, uniqueFreeMale: 0, uniqueFreeFemale: 0, uniqueTotal: 0, totalPaidMale: 0, totalPaidFemale: 0, totalFreeMale: 0, totalFreeFemale: 0, total: 0 }
    );
    return { ...sums, ...unset };
  }, [entries]);
  const showUnset = hasUnset([grandTotals]);

  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-xs border-collapse">
        <thead className="bg-gray-100 dark:bg-gray-800 sticky top-0 z-10">
          <tr className="text-gray-700 dark:text-gray-300">
            {headerCols.map((col) => (
              <th key={col} rowSpan={2} className="border border-gray-200 dark:border-gray-700 px-2 py-2 text-left">{col}</th>
            ))}
            <th rowSpan={2} className="border border-gray-200 dark:border-gray-700 px-2 py-2 text-center">나이대</th>
            <th colSpan={showUnset ? 7 : 5} className="border border-gray-200 dark:border-gray-700 px-2 py-2 text-center bg-rose-50 dark:bg-rose-900/20">유/무료 실인원</th>
            <th colSpan={showUnset ? 7 : 5} className="border border-gray-200 dark:border-gray-700 px-2 py-2 text-center bg-sky-50 dark:bg-sky-900/20">유/무료 연인원</th>
          </tr>
          <tr className="text-gray-600 dark:text-gray-400">
            <th className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right">유료남</th>
            <th className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right">유료여</th>
            <th className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right">무료남</th>
            <th className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right">무료여</th>
            {showUnset && <th className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right">미지정남</th>}
            {showUnset && <th className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right">미지정여</th>}
            <th className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right font-semibold">계</th>
            <th className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right">유료남</th>
            <th className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right">유료여</th>
            <th className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right">무료남</th>
            <th className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right">무료여</th>
            {showUnset && <th className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right">미지정남</th>}
            {showUnset && <th className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right">미지정여</th>}
            <th className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right font-semibold">계</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry, idx) => {
            if (entry.type === 'subtotal') {
              const s = entry;
              return (
                <tr key={`subtotal-${idx}`} className="bg-gray-100 dark:bg-gray-800/70 font-semibold border-t-2 border-gray-300 dark:border-gray-600">
                  <td colSpan={hierarchyColsCount + 1} className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-gray-800 dark:text-gray-200">{s.label}</td>
                  <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">{s.uniquePaidMale}</td>
                  <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">{s.uniquePaidFemale}</td>
                  <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">{s.uniqueFreeMale}</td>
                  <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">{s.uniqueFreeFemale}</td>
                  {showUnset && <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">{s.uniqueUnsetMale ?? 0}</td>}
                  {showUnset && <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">{s.uniqueUnsetFemale ?? 0}</td>}
                  <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">{s.uniqueClientTotal}</td>
                  <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">{s.totalPaidMale}</td>
                  <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">{s.totalPaidFemale}</td>
                  <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">{s.totalFreeMale}</td>
                  <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">{s.totalFreeFemale}</td>
                  {showUnset && <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">{s.totalUnsetMale ?? 0}</td>}
                  {showUnset && <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">{s.totalUnsetFemale ?? 0}</td>}
                  <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">{s.total}</td>
                </tr>
              );
            }

            const r = entry.row;
            const parts = r.categoryPath.split('/').filter(Boolean);
            const renderCells: string[] = [];

            for (let i = 0; i < hierarchyColsCount; i++) {
              if (isLeafLevel && i === hierarchyColsCount - 1) {
                renderCells.push(r.categoryName);
              } else {
                renderCells.push(parts[i] || '-');
              }
            }

            return (
              <tr key={`${r.categoryId}-${r.ageBand}`} className="hover:bg-gray-50 dark:hover:bg-gray-800/50">
                {renderCells.map((val, idx2) => (
                  <td key={idx2} className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-gray-900 dark:text-gray-100 font-medium">{val}</td>
                ))}
                <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-center font-medium">{r.ageBand}</td>
                <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{r.uniquePaidMale}</td>
                <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{r.uniquePaidFemale}</td>
                <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{r.uniqueFreeMale}</td>
                <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{r.uniqueFreeFemale}</td>
                {showUnset && <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{r.uniqueUnsetMale ?? 0}</td>}
                {showUnset && <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{r.uniqueUnsetFemale ?? 0}</td>}
                <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums font-semibold">{r.uniqueTotal}</td>
                <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{r.totalPaidMale}</td>
                <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{r.totalPaidFemale}</td>
                <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{r.totalFreeMale}</td>
                <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{r.totalFreeFemale}</td>
                {showUnset && <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{r.totalUnsetMale ?? 0}</td>}
                {showUnset && <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{r.totalUnsetFemale ?? 0}</td>}
                <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums font-semibold">{r.total}</td>
              </tr>
            );
          })}
          <tr className="bg-gray-50 dark:bg-gray-800 font-semibold border-t-2 border-surface-400 dark:border-surface-600">
            <td colSpan={hierarchyColsCount + 1} className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-center">합계</td>
            <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{grandTotals.uniquePaidMale}</td>
            <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{grandTotals.uniquePaidFemale}</td>
            <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{grandTotals.uniqueFreeMale}</td>
            <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{grandTotals.uniqueFreeFemale}</td>
            {showUnset && <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{grandTotals.uniqueUnsetMale ?? 0}</td>}
            {showUnset && <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{grandTotals.uniqueUnsetFemale ?? 0}</td>}
            <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{grandTotals.uniqueTotal}</td>
            <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{grandTotals.totalPaidMale}</td>
            <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{grandTotals.totalPaidFemale}</td>
            <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{grandTotals.totalFreeMale}</td>
            <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{grandTotals.totalFreeFemale}</td>
            {showUnset && <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{grandTotals.totalUnsetMale ?? 0}</td>}
            {showUnset && <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{grandTotals.totalUnsetFemale ?? 0}</td>}
            <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{grandTotals.total}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
