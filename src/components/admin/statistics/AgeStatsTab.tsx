import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { CategoryTreeView } from './shared/CategoryTreeView';
import { collectLeaves, collectAllLeaves } from './shared/categoryTreeUtils';
import type { CategoryTreeItem } from '../../../types/category';
import { getAgeStats, type AgeStatRow } from '../../../lib/api/statistics';
import { useAuth } from '../../../hooks/useAuth';
import type { AgeTableEntry, AgeTableGroupedRow } from '../../../lib/excelExport';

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

export default function AgeStatsTab({ tree, startDate, endDate, expanded, onToggle }: Props) {
  const { user } = useAuth();
  const [rows, setRows] = useState<AgeStatRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [onlyMine, setOnlyMine] = useState(false);
  const [groupLevel, setGroupLevel] = useState<GroupLevel>('leaf');
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [exporting, setExporting] = useState(false);

  // 엑셀 집계표 다운로드 핸들러
  async function handleExportStatsExcel() {
    setExporting(true);
    try {
      const { downloadAgeStatsExcel } = await import('../../../lib/excelExport');
      const showGroups = groupLevel === 'leaf' && checkedIds.size > 1;
      const entries = buildAgeGroupedEntries(processedRows, showGroups, groupLevel);

      const levelLabel =
        groupLevel === 'team' ? '팀별' :
        groupLevel === 'func' ? '기능별' :
        groupLevel === 'biz' ? '사업명별' :
        groupLevel === 'mid' ? '중분류별' : '세부사업별';

      const success = await downloadAgeStatsExcel(
        entries,
        groupLevel,
        `나이대별_실적집계표_${levelLabel}_${startDate}_${endDate}`,
        { onError: (msg) => toast.error(msg) }
      );
      if (success) toast.success('엑셀 나이대별 집계 보고서가 다운로드되었습니다.');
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
    getAgeStats({ from: startDate, to: endDate, categoryIds: ids })
      .then((res) => { if (!cancelled) setRows(res.rows); })
      .catch(() => { if (!cancelled) toast.error('나이대별 통계를 불러오지 못했습니다.'); })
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
    const typedRows = rows as Array<AgeStatRow & { name: string; path: string }>;
    if (groupLevel === 'leaf') {
      return typedRows.map((r) => ({
        ...r,
        categoryName: r.name,
        categoryPath: r.path,
      }));
    }

    const groups = new Map<string, AgeStatRow & { categoryName: string; categoryPath: string }>();
    const BAND_ORDER = ['0대', '10대', '20대', '30대', '40대', '50대', '60대', '70대', '80대', '90대 이상', '미상'];

    for (const r of typedRows) {
      const gKey = getGroupKeyByLevel(r.path, groupLevel);
      const compositeKey = `${gKey}#${r.ageBand}`;

      if (!groups.has(compositeKey)) {
        groups.set(compositeKey, {
          categoryId: gKey,
          name: gKey.split(' > ').pop() || gKey,
          path: r.path,
          categoryName: gKey.split(' > ').pop() || gKey,
          categoryPath: r.path,
          ageBand: r.ageBand,
          uniquePaidMale: 0,
          uniquePaidFemale: 0,
          uniqueFreeMale: 0,
          uniqueFreeFemale: 0,
          uniqueTotal: 0,
          totalPaidMale: 0,
          totalPaidFemale: 0,
          totalFreeMale: 0,
          totalFreeFemale: 0,
          total: 0,
        });
      }

      const g = groups.get(compositeKey)!;
      g.uniquePaidMale += r.uniquePaidMale;
      g.uniquePaidFemale += r.uniquePaidFemale;
      g.uniqueFreeMale += r.uniqueFreeMale;
      g.uniqueFreeFemale += r.uniqueFreeFemale;
      g.uniqueTotal += r.uniqueTotal;
      g.totalPaidMale += r.totalPaidMale;
      g.totalPaidFemale += r.totalPaidFemale;
      g.totalFreeMale += r.totalFreeMale;
      g.totalFreeFemale += r.totalFreeFemale;
      g.total += r.total;
    }

    const result: Array<AgeStatRow & { categoryName: string; categoryPath: string }> = [];
    const seenGKeys = new Set<string>();
    const gKeys: string[] = [];
    for (const r of typedRows) {
      const gKey = getGroupKeyByLevel(r.path, groupLevel);
      if (!seenGKeys.has(gKey)) {
        seenGKeys.add(gKey);
        gKeys.push(gKey);
      }
    }

    for (const gKey of gKeys) {
      for (const band of BAND_ORDER) {
        const compositeKey = `${gKey}#${band}`;
        const item = groups.get(compositeKey);
        if (item) {
          result.push(item);
        }
      }
    }

    return result;
  }, [rows, groupLevel]);

  const showGroups = useMemo(() => groupLevel === 'leaf' && checkedIds.size > 1, [groupLevel, checkedIds]);
  const tableEntries = useMemo(() => buildAgeGroupedEntries(processedRows, showGroups, groupLevel), [processedRows, showGroups, groupLevel]);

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
            <GroupedAgeStatsTable
              entries={tableEntries}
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

function buildAgeGroupedEntries(
  rows: Array<AgeStatRow & { categoryName: string; categoryPath: string }>,
  showGroups: boolean,
  groupLevel: GroupLevel
): AgeTableEntry[] {
  if (!showGroups) {
    return rows.map((r) => ({ type: 'row' as const, row: r }));
  }

  const groups = new Map<string, Array<AgeStatRow & { categoryName: string; categoryPath: string }>>();
  for (const r of rows) {
    const gKey = getGroupKeyByLevel(r.categoryPath, groupLevel);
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
      totalUnknown: 0,
      total: items.reduce((s, r) => s + r.total, 0),
    });
  }
  return entries;
}

function GroupedAgeStatsTable({ entries, groupLevel }: { entries: AgeTableEntry[]; groupLevel: GroupLevel }) {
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

  const grandTotals = useMemo(() => {
    const rowsOnly = entries.filter((e) => e.type === 'row') as AgeTableGroupedRow[];
    return rowsOnly.reduce(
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
  }, [entries]);

  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-xs border-collapse">
        <thead className="bg-gray-100 dark:bg-gray-800 sticky top-0 z-10">
          <tr className="text-gray-700 dark:text-gray-300">
            {headerCols.map((col) => (
              <th key={col} rowSpan={2} className="border border-gray-200 dark:border-gray-700 px-2 py-2 text-left">{col}</th>
            ))}
            <th rowSpan={2} className="border border-gray-200 dark:border-gray-700 px-2 py-2 text-center">나이대</th>
            <th colSpan={5} className="border border-gray-200 dark:border-gray-700 px-2 py-2 text-center bg-rose-50 dark:bg-rose-900/20">유/무료 실인원</th>
            <th colSpan={5} className="border border-gray-200 dark:border-gray-700 px-2 py-2 text-center bg-sky-50 dark:bg-sky-900/20">유/무료 연인원</th>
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
              return (
                <tr key={`subtotal-${idx}`} className="bg-gray-100 dark:bg-gray-800/70 font-semibold border-t-2 border-gray-300 dark:border-gray-600">
                  <td colSpan={hierarchyColsCount + 1} className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-gray-800 dark:text-gray-200">{s.label}</td>
                  <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">{s.uniquePaidMale}</td>
                  <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">{s.uniquePaidFemale}</td>
                  <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">{s.uniqueFreeMale}</td>
                  <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">{s.uniqueFreeFemale}</td>
                  <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">{s.uniqueClientTotal}</td>
                  <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">{s.totalPaidMale}</td>
                  <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">{s.totalPaidFemale}</td>
                  <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">{s.totalFreeMale}</td>
                  <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">{s.totalFreeFemale}</td>
                  <td className="border border-gray-200 dark:border-gray-700 px-2 py-1.5 text-right tabular-nums">{s.total}</td>
                </tr>
              );
            }

            const r = entry.row;
            const parts = r.categoryPath.split('/').filter(Boolean);
            const renderCells: string[] = [];

            for (let i = 0; i < hierarchyColsCount; i++) {
              if (groupLevel === 'leaf' && i === 4) {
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
                <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums font-semibold">{r.uniqueTotal}</td>
                <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{r.totalPaidMale}</td>
                <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{r.totalPaidFemale}</td>
                <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{r.totalFreeMale}</td>
                <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{r.totalFreeFemale}</td>
                <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums font-semibold">{r.total}</td>
              </tr>
            );
          })}
          <tr className="bg-gray-50 dark:bg-gray-800 font-semibold border-t-2 border-gray-400">
            <td colSpan={hierarchyColsCount + 1} className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-center">합계</td>
            <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{grandTotals.uniquePaidMale}</td>
            <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{grandTotals.uniquePaidFemale}</td>
            <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{grandTotals.uniqueFreeMale}</td>
            <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{grandTotals.uniqueFreeFemale}</td>
            <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{grandTotals.uniqueTotal}</td>
            <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{grandTotals.totalPaidMale}</td>
            <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{grandTotals.totalPaidFemale}</td>
            <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{grandTotals.totalFreeMale}</td>
            <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{grandTotals.totalFreeFemale}</td>
            <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{grandTotals.total}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
