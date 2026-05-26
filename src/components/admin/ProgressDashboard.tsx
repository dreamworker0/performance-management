import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { getCategories } from '../../lib/api/categories';
import { auth } from '../../lib/firebase';
import { getCategoryProgress } from '../../lib/api/performance';
import type { CategoryNode, CategoryTreeItem } from '../../types/category';
import { buildCategoryTree } from '../../types/category';
import type { ProgressResult } from '../../lib/api/performance';
import { RECORD_TYPE_LABEL } from '../../types/performance';

type RecordType = keyof ProgressResult['byType'];

const RECORD_TYPE_ORDER: RecordType[] = ['INDIVIDUAL', 'ATTENDANCE', 'AGGREGATE', 'PARTNER', 'STAFF'];

export default function ProgressDashboard() {
  const [year, setYear] = useState(new Date().getFullYear());
  const [tree, setTree] = useState<CategoryTreeItem[]>([]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [selectedLeaf, setSelectedLeaf] = useState<CategoryNode | null>(null);
  const [progress, setProgress] = useState<ProgressResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [progressLoading, setProgressLoading] = useState(false);
  const [exporting, setExporting] = useState(false);

  const handleExportCSV = async () => {
    setExporting(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) {
        toast.error('로그인이 필요합니다.');
        setExporting(false);
        return;
      }
      
      const q = new URLSearchParams();
      q.set('from', `${year}-01-01`);
      q.set('to', `${year}-12-31`);
      if (selectedLeaf) {
        q.set('categoryId', selectedLeaf.id);
      }
      
      const API_BASE = import.meta.env.VITE_API_URL ?? '/api';
      const response = await fetch(`${API_BASE}/exports/performance.csv?${q.toString()}`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      
      if (!response.ok) {
        throw new Error('CSV 다운로드에 실패했습니다.');
      }
      
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `실적내역_${selectedLeaf ? selectedLeaf.name : '전체'}_${year}년.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
      
      toast.success('CSV 파일이 다운로드되었습니다.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '다운로드 중 오류가 발생했습니다.');
    } finally {
      setExporting(false);
    }
  };

  useEffect(() => {
    (async () => {
      try {
        const rows = await getCategories();
        setTree(buildCategoryTree(rows));
      } catch {
        toast.error('사업 트리를 불러오지 못했습니다.');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    if (!selectedLeaf) {
      setProgress(null);
      return;
    }
    setProgressLoading(true);
    getCategoryProgress(selectedLeaf.id, year)
      .then(setProgress)
      .catch(() => toast.error('진척률을 불러오지 못했습니다.'))
      .finally(() => setProgressLoading(false));
  }, [selectedLeaf, year]);

  function toggleExpand(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  if (loading) {
    return <div className="p-8 text-gray-500">불러오는 중...</div>;
  }

  return (
    <div className="flex flex-col h-full">
      <header className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-gray-700">
        <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100">진척률 대시보드</h1>
        <div className="flex items-center gap-3">
          <button
            onClick={handleExportCSV}
            disabled={exporting}
            className="btn-secondary btn-sm flex items-center gap-1.5 border-surface-300 dark:border-surface-700 hover:border-primary-500 text-surface-700 dark:text-surface-300 rounded-lg text-sm px-3 py-1"
          >
            {exporting ? (
              <span className="w-3.5 h-3.5 border-2 border-surface-500/30 border-t-surface-500 rounded-full animate-spin" />
            ) : (
              <svg className="w-4 h-4 text-surface-500" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5M16.5 12 12 16.5m0 0L7.5 12m4.5 4.5V3" />
              </svg>
            )}
            실적 CSV 내보내기
          </button>
          <label className="text-sm text-gray-600 dark:text-gray-400">연도</label>
          <input
            type="number"
            value={year}
            onChange={(e) => setYear(parseInt(e.target.value, 10) || new Date().getFullYear())}
            className="w-24 rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2 py-1 text-sm"
            min={2020}
            max={2100}
          />
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden">
        {/* 트리 */}
        <aside className="w-80 border-r border-gray-200 dark:border-gray-700 overflow-y-auto p-3 bg-gray-50 dark:bg-gray-900">
          <h2 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">사업 선택</h2>
          {tree.length === 0 ? (
            <p className="text-sm text-gray-500">등록된 사업이 없습니다.</p>
          ) : (
            <TreeView
              nodes={tree}
              expanded={expanded}
              onToggle={toggleExpand}
              selectedId={selectedLeaf?.id ?? null}
              onSelect={(node) => {
                if (node.isLeaf) setSelectedLeaf(node);
              }}
            />
          )}
        </aside>

        {/* 진척률 본문 */}
        <main className="flex-1 overflow-y-auto p-6">
          {!selectedLeaf ? (
            <div className="text-center text-gray-500 mt-16">
              왼쪽에서 사업(세목 = leaf)을 선택하면 진척률이 표시됩니다.
            </div>
          ) : progressLoading ? (
            <div className="text-gray-500">계산 중...</div>
          ) : !progress ? null : (
            <ProgressPanel category={selectedLeaf} progress={progress} />
          )}
        </main>
      </div>
    </div>
  );
}

// ── 트리 뷰 ──────────────────────────────────────────────────────
interface TreeViewProps {
  nodes: CategoryTreeItem[];
  expanded: Set<string>;
  onToggle: (id: string) => void;
  selectedId: string | null;
  onSelect: (node: CategoryNode) => void;
  depth?: number;
}

function TreeView({ nodes, expanded, onToggle, selectedId, onSelect, depth = 0 }: TreeViewProps) {
  return (
    <ul className="space-y-0.5">
      {nodes.map((node) => {
        const isOpen = expanded.has(node.id);
        const hasChildren = node.children.length > 0;
        return (
          <li key={node.id}>
            <div
              className={`flex items-center gap-1 px-2 py-1 rounded cursor-pointer text-sm
                ${selectedId === node.id ? 'bg-blue-100 dark:bg-blue-900 text-blue-900 dark:text-blue-100' : 'hover:bg-gray-200 dark:hover:bg-gray-800'}
              `}
              style={{ paddingLeft: depth * 16 + 8 }}
              onClick={() => (hasChildren ? onToggle(node.id) : onSelect(node))}
            >
              <span className="w-4 text-gray-400">
                {hasChildren ? (isOpen ? '▾' : '▸') : node.isLeaf ? '•' : ''}
              </span>
              <span className={`flex-1 ${node.isLeaf ? 'font-medium' : ''}`}>{node.name}</span>
              {node.isLeaf && (
                <span className="text-[10px] text-gray-400 px-1.5 py-0.5 border border-gray-300 dark:border-gray-600 rounded">
                  사업
                </span>
              )}
            </div>
            {hasChildren && isOpen && (
              <TreeView
                nodes={node.children}
                expanded={expanded}
                onToggle={onToggle}
                selectedId={selectedId}
                onSelect={onSelect}
                depth={depth + 1}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

// ── 진척률 패널 ──────────────────────────────────────────────────
interface ProgressPanelProps {
  category: CategoryNode;
  progress: ProgressResult;
}

function ProgressPanel({ category, progress }: ProgressPanelProps) {
  const { total, byType, target } = progress;

  const metricCards = [
    { label: '회수', actual: total.sessions, target: target.count },
    { label: '실인원', actual: total.uniquePeople, target: target.uniquePeople },
    { label: '연인원', actual: total.totalPeople, target: target.totalPeople },
  ];

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <div className="text-xs text-gray-500 dark:text-gray-400">{category.path}</div>
        <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100 mt-1">{category.name}</h2>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {metricCards.map((card) => (
          <MetricCard key={card.label} {...card} />
        ))}
      </div>

      <section>
        <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">유형별 분해</h3>
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="border-b border-gray-200 dark:border-gray-700 text-left">
              <th className="py-2 px-3 font-semibold">유형</th>
              <th className="py-2 px-3 font-semibold text-right">실인원</th>
              <th className="py-2 px-3 font-semibold text-right">연인원</th>
              <th className="py-2 px-3 font-semibold text-right">회수</th>
            </tr>
          </thead>
          <tbody>
            {RECORD_TYPE_ORDER.map((type) => {
              const row = byType[type];
              const empty = row.uniquePeople === 0 && row.totalPeople === 0 && row.sessions === 0;
              return (
                <tr key={type} className={`border-b border-gray-100 dark:border-gray-800 ${empty ? 'text-gray-400' : ''}`}>
                  <td className="py-2 px-3">{RECORD_TYPE_LABEL[type]}</td>
                  <td className="py-2 px-3 text-right tabular-nums">{row.uniquePeople}</td>
                  <td className="py-2 px-3 text-right tabular-nums">{row.totalPeople}</td>
                  <td className="py-2 px-3 text-right tabular-nums">{row.sessions}</td>
                </tr>
              );
            })}
            <tr className="font-semibold border-t-2 border-gray-300 dark:border-gray-600">
              <td className="py-2 px-3">합계</td>
              <td className="py-2 px-3 text-right tabular-nums">{total.uniquePeople}</td>
              <td className="py-2 px-3 text-right tabular-nums">{total.totalPeople}</td>
              <td className="py-2 px-3 text-right tabular-nums">{total.sessions}</td>
            </tr>
          </tbody>
        </table>
      </section>
    </div>
  );
}

function MetricCard({ label, actual, target }: { label: string; actual: number; target: number | null }) {
  const ratio = target && target > 0 ? Math.min(1, actual / target) : null;
  const pct = ratio !== null ? Math.round(ratio * 100) : null;
  return (
    <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4">
      <div className="text-xs text-gray-500 dark:text-gray-400">{label}</div>
      <div className="mt-1 flex items-baseline gap-2">
        <span className="text-2xl font-bold text-gray-900 dark:text-gray-100 tabular-nums">{actual}</span>
        {target !== null && (
          <span className="text-sm text-gray-500 dark:text-gray-400">/ {target}</span>
        )}
      </div>
      {ratio !== null ? (
        <div className="mt-2">
          <div className="h-2 bg-gray-200 dark:bg-gray-700 rounded overflow-hidden">
            <div
              className={`h-full ${ratio >= 1 ? 'bg-green-500' : ratio >= 0.7 ? 'bg-blue-500' : 'bg-orange-400'}`}
              style={{ width: `${Math.max(2, (ratio || 0) * 100)}%` }}
            />
          </div>
          <div className="mt-1 text-xs text-gray-500 dark:text-gray-400">{pct}% 달성</div>
        </div>
      ) : (
        <div className="mt-2 text-xs text-gray-400">목표 미설정</div>
      )}
    </div>
  );
}
