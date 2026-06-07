import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { CategoryTreeView } from './shared/CategoryTreeView';
import { collectLeaves, collectAllLeaves } from './shared/categoryTreeUtils';
import type { CategoryTreeItem } from '../../../types/category';
import { getCategoryStats, type CategoryStatRow } from '../../../lib/api/statistics';
import { useAuth } from '../../../hooks/useAuth';

type GroupLevel = 'leaf' | 'team' | 'func' | 'biz' | 'mid';

interface Props {
  tree: CategoryTreeItem[];
  startDate: string;
  endDate: string;
  expanded: Set<string>;
  onToggle: (id: string) => void;
}

function getGroupKeyByLevel(path: string, level: GroupLevel): string {
  const parts = path.split('/').filter(Boolean);
  if (parts.length === 0) return '기타';

  switch (level) {
    case 'team':
      return parts[0] || '기타';
    case 'func':
      return parts.slice(0, 2).join(' > ') || '기타';
    case 'biz':
      return parts.slice(0, 3).join(' > ') || '기타';
    case 'mid':
      return parts.slice(0, 4).join(' > ') || '기타';
    default:
      return path;
  }
}

export default function CategoryStatsTab({ tree, startDate, endDate, expanded, onToggle }: Props) {
  const { user } = useAuth();
  const [rows, setRows] = useState<CategoryStatRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [onlyMine, setOnlyMine] = useState(false);
  const [groupLevel, setGroupLevel] = useState<GroupLevel>('leaf');
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [exporting, setExporting] = useState(false);

  async function handleExportStatsExcel() {
    setExporting(true);
    try {
      const { downloadCategoryStatsExcel } = await import('../../../lib/excelExport');
      const showGroups = groupLevel === 'leaf' && checkedIds.size > 1;
      const entries = buildGroupedEntries(processedRows, showGroups);

      const levelLabel =
        groupLevel === 'team' ? '팀별' :
        groupLevel === 'func' ? '기능별' :
        groupLevel === 'biz' ? '사업명별' :
        groupLevel === 'mid' ? '중분류별' : '세부사업별';

      const success = await downloadCategoryStatsExcel(
        entries,
        groupLevel,
        `사업분류별_실적집계표_${levelLabel}_${startDate}_${endDate}`,
        { onError: (msg) => toast.error(msg) }
      );
      if (success) toast.success('엑셀 집계 보고서가 다운로드되었습니다.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '다운로드 중 오류가 발생했습니다.');
    } finally {
      setExporting(false);
    }
  }

  // 내 담당 사업 leaf IDs 계산
  const myLeafIds = useMemo(() => {
    if (!user?.uid) return new Set<string>();
    const all = collectAllLeaves(tree);
    return new Set(all.filter((n) => n.assignedUserIds.includes(user.uid)).map((n) => n.id));
  }, [tree, user?.uid]);

  // "내 담당 사업만" 토글 핸들러
  useEffect(() => {
    if (onlyMine) {
      setCheckedIds(new Set(myLeafIds));
    } else {
      setCheckedIds(new Set());
    }
  }, [onlyMine, myLeafIds]);

  // 체크 상태 변경 시 API 호출
  const checkedIdsKey = useMemo(() => [...checkedIds].sort().join(','), [checkedIds]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const ids = checkedIds.size > 0 ? [...checkedIds] : undefined;
    getCategoryStats({ from: startDate, to: endDate, categoryIds: ids })
      .then((res) => { if (!cancelled) setRows(res.rows); })
      .catch(() => { if (!cancelled) toast.error('통계를 불러오지 못했습니다.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startDate, endDate, checkedIdsKey]);

  // 체크박스 핸들러
  const handleCheck = (id: string, checked: boolean) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
    // 수동 체크 시 토글 해제
    if (onlyMine) setOnlyMine(false);
  };

  const handleCheckSubtree = (node: CategoryTreeItem, checked: boolean) => {
    const leaves = collectLeaves(node);
    setCheckedIds((prev) => {
      const next = new Set(prev);
      for (const l of leaves) {
        if (checked) next.add(l.id);
        else next.delete(l.id);
      }
      return next;
    });
    if (onlyMine) setOnlyMine(false);
  };

  const handleClearAll = () => {
    setCheckedIds(new Set());
    setOnlyMine(false);
  };

  const handleSelectAll = () => {
    const all = collectAllLeaves(tree);
    setCheckedIds(new Set(all.map((n) => n.id)));
    setOnlyMine(false);
  };

  // groupLevel에 따른 로우 가공(데이터 그룹화 및 합산)
  const processedRows = useMemo(() => {
    if (groupLevel === 'leaf') return rows;

    const groups = new Map<string, CategoryStatRow[]>();
    for (const r of rows) {
      const key = getGroupKeyByLevel(r.path, groupLevel);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(r);
    }

    const result: CategoryStatRow[] = [];
    for (const [key, items] of groups) {
      const hasTarget = items.some((r) => r.target.totalPeople !== null);
      const targetSum = items.reduce((s, r) => s + (r.target.totalPeople ?? 0), 0);
      const hasCount = items.some((r) => r.target.count !== null);
      const countSum = items.reduce((s, r) => s + (r.target.count ?? 0), 0);
      const hasUnique = items.some((r) => r.target.uniquePeople !== null);
      const uniqueSum = items.reduce((s, r) => s + (r.target.uniquePeople ?? 0), 0);

      result.push({
        categoryId: key,
        name: key.split(' > ').pop() || key, // 최하위 이름을 노출하되 호버 등에서 전체 파악 가능
        path: items[0].path,
        sessions: items.reduce((s, r) => s + r.sessions, 0),
        uniquePaidMale: items.reduce((s, r) => s + r.uniquePaidMale, 0),
        uniquePaidFemale: items.reduce((s, r) => s + r.uniquePaidFemale, 0),
        uniqueFreeMale: items.reduce((s, r) => s + r.uniqueFreeMale, 0),
        uniqueFreeFemale: items.reduce((s, r) => s + r.uniqueFreeFemale, 0),
        uniqueUnknown: items.reduce((s, r) => s + r.uniqueUnknown, 0),
        uniqueTotal: items.reduce((s, r) => s + r.uniqueTotal, 0),
        uniqueClientTotal: items.reduce((s, r) => s + r.uniqueClientTotal, 0),
        totalPaidMale: items.reduce((s, r) => s + r.totalPaidMale, 0),
        totalPaidFemale: items.reduce((s, r) => s + r.totalPaidFemale, 0),
        totalFreeMale: items.reduce((s, r) => s + r.totalFreeMale, 0),
        totalFreeFemale: items.reduce((s, r) => s + r.totalFreeFemale, 0),
        totalUnknown: items.reduce((s, r) => s + r.totalUnknown, 0),
        totalAll: items.reduce((s, r) => s + r.totalAll, 0),
        partnerCount: items.reduce((s, r) => s + r.partnerCount, 0),
        partnerHead: items.reduce((s, r) => s + r.partnerHead, 0),
        staffSessions: items.reduce((s, r) => s + r.staffSessions, 0),
        staffCount: items.reduce((s, r) => s + r.staffCount, 0),
        target: {
          totalPeople: hasTarget ? targetSum : null,
          count: hasCount ? countSum : null,
          uniquePeople: hasUnique ? uniqueSum : null,
        }
      });
    }
    return result;
  }, [rows, groupLevel]);

  return (
    <div className="flex flex-1 overflow-hidden">
      <aside className={`border-r border-gray-200 dark:border-gray-700 overflow-y-auto bg-gray-50 dark:bg-gray-900 transition-all duration-300 flex-shrink-0 relative ${
        isSidebarOpen ? 'w-72 p-3' : 'w-0 p-0 border-r-0 overflow-hidden'
      }`}>
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-sm font-semibold text-gray-700 dark:text-gray-300">사업 선택</h2>
          <div className="flex items-center gap-2 flex-shrink-0">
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
              className="p-1 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-800 text-gray-400 hover:text-gray-600 transition-colors flex items-center justify-center flex-shrink-0"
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
            <p className="text-sm text-gray-500">등록된 사업이 없습니다.</p>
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
          <div className="flex items-center gap-2 mb-4 bg-gray-50 dark:bg-gray-900 p-3 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-sm flex-shrink-0 flex-wrap">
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
            <span className="text-xs font-semibold text-gray-500 dark:text-gray-400 flex items-center gap-1">
              📊 집계 기준:
            </span>
            <div className="flex bg-gray-200/60 dark:bg-gray-950 p-0.5 rounded-xl border border-gray-300/40 dark:border-gray-850">
              <GroupLevelButton active={groupLevel === 'team'} onClick={() => setGroupLevel('team')}>팀별</GroupLevelButton>
              <GroupLevelButton active={groupLevel === 'func'} onClick={() => setGroupLevel('func')}>기능별</GroupLevelButton>
              <GroupLevelButton active={groupLevel === 'biz'} onClick={() => setGroupLevel('biz')}>사업명별</GroupLevelButton>
              <GroupLevelButton active={groupLevel === 'mid'} onClick={() => setGroupLevel('mid')}>중분류별</GroupLevelButton>
              <GroupLevelButton active={groupLevel === 'leaf'} onClick={() => setGroupLevel('leaf')}>세부사업별</GroupLevelButton>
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
            <div className="text-gray-500 py-4">불러오는 중...</div>
          ) : rows.length === 0 ? (
            <div className="text-gray-500 py-4">데이터가 없습니다.</div>
          ) : (
            <GroupedCategoryStatsTable
              rows={processedRows}
              showGroups={groupLevel === 'leaf' && checkedIds.size > 1}
              groupLevel={groupLevel}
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
          : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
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

function GroupedCategoryStatsTable({ rows, showGroups, groupLevel }: { rows: CategoryStatRow[]; showGroups: boolean; groupLevel: GroupLevel }) {
  const entries = useMemo(() => buildGroupedEntries(rows, showGroups), [rows, showGroups]);

  const hierarchyColsCount = useMemo(() => {
    switch (groupLevel) {
      case 'team': return 1;
      case 'func': return 2;
      case 'biz': return 3;
      case 'mid': return 4;
      default: return 5;
    }
  }, [groupLevel]);

  const headerCols = useMemo(() => {
    const cols = ['팀명', '기능', '사업명', '중분류', '세부사업명'];
    return cols.slice(0, hierarchyColsCount);
  }, [hierarchyColsCount]);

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
                      <span className="text-gray-400">-</span>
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
              if (groupLevel === 'leaf' && i === 4) {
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
                    <span className="text-gray-400">-</span>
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
