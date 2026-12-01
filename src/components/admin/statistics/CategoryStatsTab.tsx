import { useExportScopeReport, type ExportScope } from './shared/useExportScopeReport';
import { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { CategoryTreeView } from './shared/CategoryTreeView';
import { useCategorySelection } from './shared/useCategorySelection';
import { describeCategoryIds } from './shared/categoryTreeUtils';
import type { CategoryTreeItem } from '../../../types/category';
import { getCategoryStats, type CategoryStatRow } from '../../../lib/api/statistics';
import { useAuth } from '../../../hooks/useAuth';
import { useMyOrganization } from '../../../hooks/useMyOrganization';
import { useStatsTab } from './shared/useStatsTab';
import { printCategoryStatsReport, resolveApprovalLine } from '../../../lib/categoryStatsPrint';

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

export default function CategoryStatsTab({ tree, startDate, endDate, expanded, onToggle, levelLabels, onExportScopeChange }: Props) {
  const { user, userData } = useAuth();
  // 결재용 출력의 기관 이름·결재 라인
  const { organization } = useMyOrganization();
  const [hideEmptyRows, setHideEmptyRows] = useState(false);
  const {
    checkedIds, onlyMine, setOnlyMine, groupDepth, setGroupDepth,
    isLeafLevel, headerCols, myLeafIds, checkedIdsKey, requestCategoryIds,
    handleCheck, handleCheckSubtree, handleClearAll, handleSelectAll,
  } = useCategorySelection({ tree, levelLabels, userId: user?.uid });
  useExportScopeReport(tree, requestCategoryIds, onExportScopeChange);
  const { rows, groupsByDepth, loading, exporting, runExport, isSidebarOpen, setIsSidebarOpen } =
    useStatsTab<CategoryStatRow>({
      from: startDate,
      to: endDate,
      categoryIds: requestCategoryIds,
      selectionKey: checkedIdsKey,
      fetcher: getCategoryStats,
      errorMessage: '통계를 불러오지 못했습니다.',
      // 못 불러왔을 때만 말하면, 화면이 비어 보일 때 실패인지 자료가 없는 건지 알 수 없다.
      // 화면에 처음 들어왔을 때 한 번만 알린다(탭을 옮겨도 다시 알리지 않는다).
      noticeKey: 'statistics',
      loadedMessage: '실적 통계를 불러왔습니다.',
    });

  // 엑셀 집계표 다운로드 — 상태·에러 처리는 useStatsTab이 맡는다.
  function handleExportStatsExcel() {
    return runExport(async () => {
      const { downloadCategoryStatsExcel } = await import('../../../lib/excelExport');
      const showGroups = isLeafLevel && checkedIds.size > 1;
      const entries = buildGroupedEntries(processedRows, showGroups);
      const levelLabel = `${levelLabels[groupDepth - 1] ?? `${groupDepth}단계`}별`;

      return downloadCategoryStatsExcel(
        entries,
        headerCols,
        isLeafLevel,
        `사업분류별_실적집계표_${levelLabel}_${startDate}_${endDate}`,
        { onError: (msg) => toast.error(msg) }
      );
    }, '엑셀 집계 보고서가 다운로드되었습니다.');
  }

  // 결재용 출력 — 화면 표와 같은 행·소계를 A4 가로 인쇄물로 띄우고 결재란을 붙인다.
  function handlePrintForApproval() {
    printCategoryStatsReport(
      {
        entries: buildGroupedEntries(processedRows, isLeafLevel && checkedIds.size > 1),
        headerCols,
        isLeafLevel,
        orgName: organization?.name ?? '',
        scopeLabel: requestCategoryIds ? describeCategoryIds(tree, requestCategoryIds) : '',
        levelLabel: `${levelLabels[groupDepth - 1] ?? `${groupDepth}단계`}별`,
        from: startDate,
        to: endDate,
        approvalLine: resolveApprovalLine(organization?.approvalLine, organization?.hideApprovalLine),
        hideEmptyRows,
        printedBy: userData?.name,
      },
      { onError: (msg) => toast.error(msg) },
    );
  }

  // groupDepth에 따른 로우 선택.
  //
  // 예전에는 여기서 리프 행을 **합산**했는데, 실인원은 더할 수 있는 수가 아니다.
  // 한 사람이 같은 소분류 아래 두 프로그램에 나오면 두 명으로 세졌다 —
  // 2026-09-06 장안종합사회복지관 제보(공동체 활동 실인원 42, 실제 20명 안팎).
  //
  // 실인원의 정답은 합이 아니라 합집합의 크기이고, 합집합은 "어느 프로그램에 누가
  // 나왔는지"를 아는 서버만 만들 수 있다. 그래서 서버가 단계별로 접은 행을 함께 주고
  // 화면은 고르기만 한다(api/src/services/statisticsGrouping.ts).
  const processedRows = useMemo(() => {
    if (isLeafLevel) return rows;

    const fromServer = groupsByDepth[groupDepth];
    if (fromServer) return fromServer;

    // 서버가 그 단계를 주지 않았다면(구버전 API 등) 접지 않고 리프를 그대로 보여준다.
    // 합산해서 그럴듯한 틀린 수를 만드는 것보다, 접히지 않은 것이 눈에 띄는 편이 낫다.
    return rows;
  }, [rows, groupsByDepth, groupDepth, isLeafLevel]);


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

            <label className="ml-auto flex items-center gap-1.5 text-xs text-surface-600 dark:text-surface-400 cursor-pointer select-none px-1 py-1.5">
              <input
                type="checkbox"
                checked={hideEmptyRows}
                onChange={(e) => setHideEmptyRows(e.target.checked)}
                className="w-3.5 h-3.5 rounded accent-primary-600"
              />
              출력 시 실적 없는 행 빼기
            </label>
            <button
              type="button"
              onClick={handlePrintForApproval}
              className="btn-secondary btn-sm flex items-center gap-1.5 border-surface-300 dark:border-surface-700 hover:border-primary-500 text-surface-700 dark:text-surface-300 rounded-lg text-xs px-3 py-1.5 shadow-sm transition-all"
              title="결재란이 붙은 A4 가로 출력물을 엽니다. 인쇄 창에서 PDF로 저장할 수도 있습니다."
            >
              <svg className="w-4 h-4 text-primary-600 dark:text-primary-400" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6.72 13.829c-.24.03-.48.062-.72.096m.72-.096a42.415 42.415 0 0 1 10.56 0m-10.56 0L6.34 18m10.94-4.171c.24.03.48.062.72.096m-.72-.096L17.66 18m0 0 .229 2.523a1.125 1.125 0 0 1-1.12 1.227H7.231c-.662 0-1.18-.568-1.12-1.227L6.34 18m11.318 0h1.091A2.25 2.25 0 0 0 21 15.75V9.456c0-1.081-.768-2.015-1.837-2.175a48.055 48.055 0 0 0-1.913-.247M6.34 18H5.25A2.25 2.25 0 0 1 3 15.75V9.456c0-1.081.768-2.015 1.837-2.175a48.041 48.041 0 0 1 1.913-.247m10.5 0a48.536 48.536 0 0 0-10.5 0m10.5 0V3.375c0-.621-.504-1.125-1.125-1.125h-8.25c-.621 0-1.125.504-1.125 1.125v3.659M18 10.5h.008v.008H18V10.5Zm-3 0h.008v.008H15V10.5Z" />
              </svg>
              결재용 출력
            </button>
            <button
              type="button"
              onClick={handleExportStatsExcel}
              disabled={exporting}
              className="btn-secondary btn-sm flex items-center gap-1.5 border-surface-300 dark:border-surface-700 hover:border-primary-500 text-surface-700 dark:text-surface-300 rounded-lg text-xs px-3 py-1.5 shadow-sm transition-all"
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
            <GroupedCategoryStatsTable
              rows={processedRows}
              showGroups={isLeafLevel && checkedIds.size > 1}
              hierarchyColsCount={groupDepth}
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

// ── 그룹핑 테이블 ─────────────────────────────────────────────

/** path에서 상위 분류 그룹 키를 추출 (마지막 세그먼트 제외) */
function groupKey(path: string): string {
  const parts = path.split('/').filter(Boolean);
  return parts.length > 1 ? parts.slice(0, -1).join(' > ') : '기타';
}

interface GroupedRow {
  type: 'row';
  row: CategoryStatRow;
}
interface SubtotalRow {
  type: 'subtotal';
  label: string;
  sessions: number;
  uniquePaidMale: number;
  uniquePaidFemale: number;
  uniqueFreeMale: number;
  uniqueFreeFemale: number;
  uniqueClientTotal: number;
  totalPaidMale: number;
  totalPaidFemale: number;
  totalFreeMale: number;
  totalFreeFemale: number;
  totalUnknown: number;
  partnerCount: number;
  partnerHead: number;
  staffSessions: number;
  staffCount: number;
  targetTotalPeople: number | null;
}
type TableEntry = GroupedRow | SubtotalRow;

function buildGroupedEntries(rows: CategoryStatRow[], showGroups: boolean): TableEntry[] {
  if (!showGroups) return rows.map((r) => ({ type: 'row' as const, row: r }));

  const groups = new Map<string, CategoryStatRow[]>();
  for (const r of rows) {
    const key = groupKey(r.path);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(r);
  }

  const entries: TableEntry[] = [];
  for (const [label, items] of groups) {
    for (const r of items) entries.push({ type: 'row', row: r });
    // 소계
    if (items.length > 1) {
      entries.push({
        type: 'subtotal',
        label: `${label} 소계`,
        sessions: items.reduce((s, r) => s + r.sessions, 0),
        uniquePaidMale: items.reduce((s, r) => s + r.uniquePaidMale, 0),
        uniquePaidFemale: items.reduce((s, r) => s + r.uniquePaidFemale, 0),
        uniqueFreeMale: items.reduce((s, r) => s + r.uniqueFreeMale, 0),
        uniqueFreeFemale: items.reduce((s, r) => s + r.uniqueFreeFemale, 0),
        uniqueClientTotal: items.reduce((s, r) => s + r.uniqueClientTotal, 0),
        totalPaidMale: items.reduce((s, r) => s + r.totalPaidMale, 0),
        totalPaidFemale: items.reduce((s, r) => s + r.totalPaidFemale, 0),
        totalFreeMale: items.reduce((s, r) => s + r.totalFreeMale, 0),
        totalFreeFemale: items.reduce((s, r) => s + r.totalFreeFemale, 0),
        totalUnknown: items.reduce((s, r) => s + r.totalUnknown, 0),
        partnerCount: items.reduce((s, r) => s + r.partnerCount, 0),
        partnerHead: items.reduce((s, r) => s + r.partnerHead, 0),
        staffSessions: items.reduce((s, r) => s + r.staffSessions, 0),
        staffCount: items.reduce((s, r) => s + r.staffCount, 0),
        targetTotalPeople: items.some((r) => r.target.totalPeople !== null)
          ? items.reduce((s, r) => s + (r.target.totalPeople ?? 0), 0)
          : null,
      });
    }
  }
  return entries;
}

function GroupedCategoryStatsTable({ rows, showGroups, hierarchyColsCount, isLeafLevel, headerCols }: { rows: CategoryStatRow[]; showGroups: boolean; hierarchyColsCount: number; isLeafLevel: boolean; headerCols: string[] }) {
  const entries = useMemo(() => buildGroupedEntries(rows, showGroups), [rows, showGroups]);

  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-xs border-collapse">
        <thead className="bg-gray-100 dark:bg-gray-800 sticky top-0 z-10">
          <tr className="text-gray-700 dark:text-gray-300">
            {headerCols.map((col) => (
              <th key={col} rowSpan={2} className="border border-gray-200 dark:border-gray-700 px-2 py-2 text-left">{col}</th>
            ))}
            <th rowSpan={2} className="border border-gray-200 dark:border-gray-700 px-2 py-2 text-right">횟수</th>
            <th colSpan={5} className="border border-gray-200 dark:border-gray-700 px-2 py-2 text-center bg-amber-50 dark:bg-amber-900/20">실인원</th>
            <th colSpan={5} className="border border-gray-200 dark:border-gray-700 px-2 py-2 text-center bg-blue-50 dark:bg-blue-900/20">연인원</th>
            <th rowSpan={2} className="border border-gray-200 dark:border-gray-700 px-2 py-2 text-right">단체</th>
            <th rowSpan={2} className="border border-gray-200 dark:border-gray-700 px-2 py-2 text-right">직원</th>
            <th rowSpan={2} className="border border-gray-200 dark:border-gray-700 px-2 py-2 text-right">달성률</th>
          </tr>
          <tr className="text-gray-600 dark:text-gray-400">
            <th className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right">유료남</th>
            <th className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right">유료여</th>
            <th className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right">무료남</th>
            <th className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right">무료여</th>
            <th className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right font-semibold">계</th>
            <th className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right">유료남</th>
            <th className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right">유료여</th>
            <th className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right">무료남</th>
            <th className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right">무료여</th>
            <th className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right font-semibold">계</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry, idx) => {
            if (entry.type === 'subtotal') {
              const s = entry;
              const totalAll = s.totalPaidMale + s.totalPaidFemale + s.totalFreeMale + s.totalFreeFemale + s.totalUnknown + s.partnerHead;
              const tgt = s.targetTotalPeople;
              const ratio = tgt && tgt > 0 ? totalAll / tgt : null;
              const pct = ratio !== null ? Math.round(ratio * 100) : null;
              return (
                <tr key={`subtotal-${idx}`} className="bg-gray-100 dark:bg-gray-800/70 font-semibold border-t-2 border-gray-300 dark:border-gray-600">
                  <td colSpan={hierarchyColsCount} className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-gray-800 dark:text-gray-200">{s.label}</td>
                  <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">{s.sessions}</td>
                  <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">{s.uniquePaidMale}</td>
                  <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">{s.uniquePaidFemale}</td>
                  <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">{s.uniqueFreeMale}</td>
                  <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">{s.uniqueFreeFemale}</td>
                  <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">{s.uniqueClientTotal}</td>
                  <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">{s.totalPaidMale}</td>
                  <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">{s.totalPaidFemale}</td>
                  <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">{s.totalFreeMale}</td>
                  <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">{s.totalFreeFemale}</td>
                  <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">
                    {s.totalPaidMale + s.totalPaidFemale + s.totalFreeMale + s.totalFreeFemale + s.totalUnknown}
                  </td>
                  <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">
                    {s.partnerCount > 0 ? `${s.partnerCount}곳 / ${s.partnerHead}명` : '-'}
                  </td>
                  <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">
                    {s.staffCount > 0 ? `${s.staffSessions}회 / ${s.staffCount}명` : '-'}
                  </td>
                  <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">
                    {pct === null ? (
                      <span className="text-surface-400 dark:text-surface-500">-</span>
                    ) : (
                      <span className={pct >= 100 ? 'text-green-600 dark:text-green-400' : pct >= 70 ? 'text-blue-600 dark:text-blue-400' : 'text-orange-500'}>{pct}%</span>
                    )}
                  </td>
                </tr>
              );
            }

            const r = entry.row;
            const parts = r.path.split('/').filter(Boolean);
            const renderCells: string[] = [];

            for (let i = 0; i < hierarchyColsCount; i++) {
              if (isLeafLevel && i === hierarchyColsCount - 1) {
                renderCells.push(r.name);
              } else {
                renderCells.push(parts[i] || '-');
              }
            }

            const tgt = r.target.totalPeople;
            const totalAll = r.totalPaidMale + r.totalPaidFemale + r.totalFreeMale + r.totalFreeFemale + r.totalUnknown + r.partnerHead;
            const ratio = tgt && tgt > 0 ? totalAll / tgt : null;
            const pct = ratio !== null ? Math.round(ratio * 100) : null;
            return (
              <tr key={r.categoryId} className="hover:bg-gray-50 dark:hover:bg-gray-800/50">
                {renderCells.map((val, idx2) => (
                  <td key={idx2} className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-gray-900 dark:text-gray-100 font-medium" title={r.categoryId}>{val}</td>
                ))}
                <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{r.sessions}</td>
                <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{r.uniquePaidMale}</td>
                <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{r.uniquePaidFemale}</td>
                <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{r.uniqueFreeMale}</td>
                <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{r.uniqueFreeFemale}</td>
                <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums font-semibold">{r.uniqueClientTotal}</td>
                <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{r.totalPaidMale}</td>
                <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{r.totalPaidFemale}</td>
                <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{r.totalFreeMale}</td>
                <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{r.totalFreeFemale}</td>
                <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums font-semibold">
                  {r.totalPaidMale + r.totalPaidFemale + r.totalFreeMale + r.totalFreeFemale + r.totalUnknown}
                </td>
                <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">
                  {r.partnerCount > 0 ? `${r.partnerCount}곳 / ${r.partnerHead}명` : '-'}
                </td>
                <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">
                  {r.staffCount > 0 ? `${r.staffSessions}회 / ${r.staffCount}명` : '-'}
                </td>
                <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">
                  {pct === null ? (
                    <span className="text-surface-400 dark:text-surface-500">-</span>
                  ) : (
                    <span className={pct >= 100 ? 'text-green-600 dark:text-green-400 font-semibold' : pct >= 70 ? 'text-blue-600 dark:text-blue-400' : 'text-orange-500'}>{pct}%</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
