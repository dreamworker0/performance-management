import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { CategoryTreeView } from './shared/CategoryTreeView';
import type { CategoryNode, CategoryTreeItem } from '../../../types/category';
import { getCategoryStats, type CategoryStatRow } from '../../../lib/api/statistics';

interface Props {
  tree: CategoryTreeItem[];
  startDate: string;
  endDate: string;
  selectedNode: CategoryNode | null;
  onSelectNode: (node: CategoryNode | null) => void;
  expanded: Set<string>;
  onToggle: (id: string) => void;
}

export default function CategoryStatsTab({ tree, startDate, endDate, selectedNode, onSelectNode, expanded, onToggle }: Props) {
  const [rows, setRows] = useState<CategoryStatRow[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    getCategoryStats({ from: startDate, to: endDate, categoryId: selectedNode?.id })
      .then((res) => { if (!cancelled) setRows(res.rows); })
      .catch(() => { if (!cancelled) toast.error('통계를 불러오지 못했습니다.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [startDate, endDate, selectedNode?.id]);

  return (
    <div className="flex flex-1 overflow-hidden">
      <aside className="w-72 border-r border-gray-200 dark:border-gray-700 overflow-y-auto p-3 bg-gray-50 dark:bg-gray-900">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-sm font-semibold text-gray-700 dark:text-gray-300">사업 선택</h2>
          {selectedNode && (
            <button
              type="button"
              className="text-xs text-gray-500 hover:text-gray-700 dark:hover:text-gray-300 underline"
              onClick={() => onSelectNode(null)}
            >
              전체
            </button>
          )}
        </div>
        {tree.length === 0 ? (
          <p className="text-sm text-gray-500">등록된 사업이 없습니다.</p>
        ) : (
          <CategoryTreeView
            nodes={tree}
            expanded={expanded}
            onToggle={onToggle}
            selectedId={selectedNode?.id ?? null}
            onSelect={onSelectNode}
            allowNonLeafSelect
          />
        )}
      </aside>

      <main className="flex-1 overflow-auto p-4">
        {loading ? (
          <div className="text-gray-500">불러오는 중...</div>
        ) : rows.length === 0 ? (
          <div className="text-gray-500">데이터가 없습니다.</div>
        ) : (
          <CategoryStatsTable rows={rows} />
        )}
      </main>
    </div>
  );
}

function CategoryStatsTable({ rows }: { rows: CategoryStatRow[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-xs border-collapse">
        <thead className="bg-gray-100 dark:bg-gray-800 sticky top-0">
          <tr className="text-gray-700 dark:text-gray-300">
            <th rowSpan={2} className="border border-gray-200 dark:border-gray-700 px-2 py-2 text-left">세부사업명</th>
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
          {rows.map((r) => {
            const tgt = r.target.totalPeople;
            const totalAll = r.totalPaidMale + r.totalPaidFemale + r.totalFreeMale + r.totalFreeFemale + r.totalUnknown + r.partnerHead;
            const ratio = tgt && tgt > 0 ? totalAll / tgt : null;
            const pct = ratio !== null ? Math.round(ratio * 100) : null;
            return (
              <tr key={r.categoryId} className="hover:bg-gray-50 dark:hover:bg-gray-800/50">
                <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-gray-900 dark:text-gray-100">{r.name}</td>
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
