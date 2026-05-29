import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { CategoryTreeView } from './shared/CategoryTreeView';
import type { CategoryNode, CategoryTreeItem } from '../../../types/category';
import { getAgeStats, type AgeStatRow } from '../../../lib/api/statistics';

interface Props {
  tree: CategoryTreeItem[];
  startDate: string;
  endDate: string;
  selectedNode: CategoryNode | null;
  onSelectNode: (node: CategoryNode | null) => void;
  expanded: Set<string>;
  onToggle: (id: string) => void;
}

export default function AgeStatsTab({ tree, startDate, endDate, selectedNode, onSelectNode, expanded, onToggle }: Props) {
  const [rows, setRows] = useState<AgeStatRow[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    getAgeStats({ from: startDate, to: endDate, categoryId: selectedNode?.id })
      .then((res) => { if (!cancelled) setRows(res.rows); })
      .catch(() => { if (!cancelled) toast.error('나이대별 통계를 불러오지 못했습니다.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [startDate, endDate, selectedNode?.id]);

  return (
    <div className="flex flex-1 overflow-hidden">
      <aside className="w-72 border-r border-gray-200 dark:border-gray-700 overflow-y-auto p-3 bg-gray-50 dark:bg-gray-900">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-sm font-semibold text-gray-700 dark:text-gray-300">집계 범위</h2>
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
        <p className="text-[11px] text-gray-500 mb-2">팀·중분류·세부 어느 단계든 선택 가능</p>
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
        <div className="mb-3 text-sm text-gray-600 dark:text-gray-400">
          {selectedNode ? <>범위: <span className="font-semibold text-gray-900 dark:text-gray-100">{selectedNode.path}</span></> : '범위: 전체 사업'}
        </div>
        {loading ? (
          <div className="text-gray-500">불러오는 중...</div>
        ) : (
          <AgeStatsTable rows={rows} />
        )}
      </main>
    </div>
  );
}

function AgeStatsTable({ rows }: { rows: AgeStatRow[] }) {
  const totals = rows.reduce(
    (acc, r) => ({
      uniquePaidMale: acc.uniquePaidMale + r.uniquePaidMale,
      uniquePaidFemale: acc.uniquePaidFemale + r.uniquePaidFemale,
      uniqueFreeMale: acc.uniqueFreeMale + r.uniqueFreeMale,
      uniqueFreeFemale: acc.uniqueFreeFemale + r.uniqueFreeFemale,
      uniqueTotal: acc.uniqueTotal + r.uniqueTotal,
      totalPaidMale: acc.totalPaidMale + r.totalPaidMale,
      totalPaidFemale: acc.totalPaidFemale + r.totalPaidFemale,
      totalFreeMale: acc.totalFreeMale + r.totalFreeMale,
      totalFreeFemale: acc.totalFreeFemale + r.totalFreeFemale,
      total: acc.total + r.total,
    }),
    { uniquePaidMale: 0, uniquePaidFemale: 0, uniqueFreeMale: 0, uniqueFreeFemale: 0, uniqueTotal: 0, totalPaidMale: 0, totalPaidFemale: 0, totalFreeMale: 0, totalFreeFemale: 0, total: 0 },
  );

  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-xs border-collapse">
        <thead className="bg-gray-100 dark:bg-gray-800">
          <tr className="text-gray-700 dark:text-gray-300">
            <th rowSpan={2} className="border border-gray-200 dark:border-gray-700 px-2 py-2">나이대</th>
            <th colSpan={2} className="border border-gray-200 dark:border-gray-700 px-2 py-2 bg-rose-50 dark:bg-rose-900/20">유료 실인원</th>
            <th colSpan={2} className="border border-gray-200 dark:border-gray-700 px-2 py-2 bg-rose-50 dark:bg-rose-900/20">무료 실인원</th>
            <th rowSpan={2} className="border border-gray-200 dark:border-gray-700 px-2 py-2 bg-amber-50 dark:bg-amber-900/20">실인원<br/>합계</th>
            <th colSpan={2} className="border border-gray-200 dark:border-gray-700 px-2 py-2 bg-sky-50 dark:bg-sky-900/20">유료 연인원</th>
            <th colSpan={2} className="border border-gray-200 dark:border-gray-700 px-2 py-2 bg-sky-50 dark:bg-sky-900/20">무료 연인원</th>
            <th rowSpan={2} className="border border-gray-200 dark:border-gray-700 px-2 py-2 bg-blue-50 dark:bg-blue-900/20">연인원<br/>합계</th>
          </tr>
          <tr className="text-gray-600 dark:text-gray-400">
            <th className="border border-gray-200 dark:border-gray-700 px-2 py-1">남</th>
            <th className="border border-gray-200 dark:border-gray-700 px-2 py-1">여</th>
            <th className="border border-gray-200 dark:border-gray-700 px-2 py-1">남</th>
            <th className="border border-gray-200 dark:border-gray-700 px-2 py-1">여</th>
            <th className="border border-gray-200 dark:border-gray-700 px-2 py-1">남</th>
            <th className="border border-gray-200 dark:border-gray-700 px-2 py-1">여</th>
            <th className="border border-gray-200 dark:border-gray-700 px-2 py-1">남</th>
            <th className="border border-gray-200 dark:border-gray-700 px-2 py-1">여</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.ageBand} className="hover:bg-gray-50 dark:hover:bg-gray-800/50">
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
          ))}
          <tr className="bg-gray-50 dark:bg-gray-800 font-semibold">
            <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-center">합계</td>
            <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{totals.uniquePaidMale}</td>
            <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{totals.uniquePaidFemale}</td>
            <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{totals.uniqueFreeMale}</td>
            <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{totals.uniqueFreeFemale}</td>
            <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{totals.uniqueTotal}</td>
            <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{totals.totalPaidMale}</td>
            <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{totals.totalPaidFemale}</td>
            <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{totals.totalFreeMale}</td>
            <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{totals.totalFreeFemale}</td>
            <td className="border border-gray-200 dark:border-gray-700 px-2 py-1 text-right tabular-nums">{totals.total}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
