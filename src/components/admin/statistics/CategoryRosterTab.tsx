/**
 * 사업별 참여자 명단.
 *
 * 분류별 실적은 "몇 명"까지만 알려준다. 구청 보고나 사업 평가에는 **누가** 참여했는지가
 * 필요해서, 실적 엑셀을 통째로 내려받아 손으로 추리고 있었다.
 *
 * 왼쪽에서 사업을 하나 고르면(상위 사업을 고르면 그 아래 세부사업 전부) 기간 안에
 * 실적이 있는 이용자가 한 줄씩 나온다. 참여 횟수와 첫·마지막 참여일이 붙는다.
 */
import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { CategoryTreeView } from './shared/CategoryTreeView';
import { collectLeaves } from './shared/categoryTreeUtils';
import ExportReasonModal from '../ExportReasonModal';
import type { CategoryNode, CategoryTreeItem } from '../../../types/category';
import { GENDER_LABEL } from '../../../types/client';
import {
  getCategoryRoster,
  exportCategoryRoster,
  type CategoryRosterResult,
} from '../../../lib/api/statistics';
import { getApiErrorMessage } from '../../../lib/api/errorMessage';

type SortKey = 'name' | 'visits';

interface Props {
  tree: CategoryTreeItem[];
  startDate: string;
  endDate: string;
  expanded: Set<string>;
  onToggle: (id: string) => void;
}

/** 고른 노드가 상위 사업이면 그 아래 세부사업 전부를 본다. */
function leafIdsOf(node: CategoryTreeItem): string[] {
  return node.isLeaf ? [node.id] : collectLeaves(node).map((l) => l.id);
}

function findNode(nodes: CategoryTreeItem[], id: string): CategoryTreeItem | null {
  for (const n of nodes) {
    if (n.id === id) return n;
    const hit = findNode(n.children, id);
    if (hit) return hit;
  }
  return null;
}

export default function CategoryRosterTab({ tree, startDate, endDate, expanded, onToggle }: Props) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [result, setResult] = useState<CategoryRosterResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>('name');
  /**
   * 연락처는 기본으로 가려 둔다.
   *
   * 명단은 띄워 놓고 다른 일을 하는 화면이고, 전화번호는 곁을 지나가는 사람도 읽는다.
   * 이 저장소도 검색 결과 표시 항목에서 연락처를 "상시 노출되면 곤란한 개인정보"로
   * 다룬다(lib/clientSearchFields.ts의 PII_CLIENT_SEARCH_FIELDS). 엑셀에는 늘 담긴다 —
   * 그쪽은 사유를 적고 감사 기록이 남는 경로다.
   */
  const [showPhone, setShowPhone] = useState(false);
  const [reasonOpen, setReasonOpen] = useState(false);
  const [exporting, setExporting] = useState(false);

  const selected = useMemo(
    () => (selectedId ? findNode(tree, selectedId) : null),
    [tree, selectedId],
  );
  const categoryIds = useMemo(() => (selected ? leafIdsOf(selected) : []), [selected]);
  const categoryIdsKey = categoryIds.join(',');

  useEffect(() => {
    if (categoryIdsKey === '') {
      setResult(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    getCategoryRoster({ from: startDate, to: endDate, categoryIds: categoryIdsKey.split(',') })
      .then((res) => { if (!cancelled) setResult(res); })
      .catch((err) => {
        if (cancelled) return;
        setResult(null);
        toast.error(getApiErrorMessage(err, '참여자 명단을 불러오지 못했습니다.'));
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [categoryIdsKey, startDate, endDate]);

  const rows = useMemo(() => {
    const list = result?.rows ?? [];
    if (sortKey === 'visits') {
      // 참여가 같으면 이름순 — 순서가 매번 바뀌면 같은 명단인지 알 수 없다.
      return [...list].sort((a, b) => b.visits - a.visits || a.name.localeCompare(b.name, 'ko'));
    }
    return list;
  }, [result, sortKey]);

  async function handleExport(reason: string) {
    if (!selected) return;
    setExporting(true);
    try {
      // 조회분을 그대로 쓰지 않고 다시 부른다 — 사유를 서버가 받아야 감사 로그가 남는다.
      const fresh = await exportCategoryRoster({
        from: startDate,
        to: endDate,
        categoryIds,
        reason,
      });
      const { downloadCategoryRosterExcel } = await import('../../../lib/excelExport');
      const ok = await downloadCategoryRosterExcel(
        fresh.rows,
        {
          categoryLabel: selected.name,
          from: startDate,
          to: endDate,
          unnamedRecords: fresh.unnamedRecords,
        },
        `참여자명단_${selected.name}_${startDate}_${endDate}`,
        { onError: (msg) => toast.error(msg) },
      );
      if (ok) {
        toast.success('명단이 다운로드되었습니다.');
        setReasonOpen(false);
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err, '명단을 내보내지 못했습니다.'));
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="flex flex-1 overflow-hidden">
      <aside className="w-72 shrink-0 border-r border-gray-200 dark:border-gray-700 overflow-y-auto p-3 bg-gray-50 dark:bg-gray-900">
        <h2 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">사업 선택</h2>
        <p className="text-xs text-surface-500 dark:text-surface-400 mb-2">
          상위 사업을 고르면 그 아래 세부사업을 함께 봅니다.
        </p>
        {tree.length === 0 ? (
          <p className="text-sm text-surface-500 dark:text-surface-400">등록된 사업이 없습니다.</p>
        ) : (
          <CategoryTreeView
            nodes={tree}
            expanded={expanded}
            onToggle={onToggle}
            selectedId={selectedId}
            onSelect={(node: CategoryNode) => setSelectedId(node.id)}
            allowNonLeafSelect
          />
        )}
      </aside>

      <main className="flex-1 overflow-y-auto p-4 bg-white dark:bg-gray-950">
        {!selected ? (
          <p className="py-16 text-center text-sm text-surface-500 dark:text-surface-400">
            왼쪽에서 사업을 고르면 그 사업에 참여한 이용자 명단이 나옵니다.
          </p>
        ) : (
          <>
            <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
              <div>
                <h2 className="text-base font-bold text-gray-900 dark:text-gray-100">
                  {selected.name} 참여자 명단
                </h2>
                <p className="text-xs text-surface-500 dark:text-surface-400 mt-0.5">
                  {startDate} ~ {endDate}
                  {result && (
                    <>
                      {' · '}실인원 <strong className="text-primary-600 dark:text-primary-400">{result.uniqueClients}명</strong>
                      {' · '}연인원 {result.totalVisits}명
                    </>
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-1.5 cursor-pointer select-none text-xs text-surface-600 dark:text-surface-400">
                  <input
                    type="checkbox"
                    checked={showPhone}
                    onChange={(e) => setShowPhone(e.target.checked)}
                    className="w-3.5 h-3.5 rounded border-surface-300 dark:border-surface-600 text-primary-600 focus:ring-primary-500"
                  />
                  연락처 보기
                </label>
                <select
                  value={sortKey}
                  onChange={(e) => setSortKey(e.target.value as SortKey)}
                  aria-label="정렬 기준"
                  className="rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2 py-1 text-xs text-gray-900 dark:text-gray-100"
                >
                  <option value="name">이름순</option>
                  <option value="visits">참여 많은 순</option>
                </select>
                <button
                  type="button"
                  onClick={() => setReasonOpen(true)}
                  disabled={!result || result.rows.length === 0 || exporting}
                  className="px-3 py-1 text-xs font-medium rounded border border-surface-300 dark:border-surface-700 text-surface-700 dark:text-surface-300 hover:border-primary-500 disabled:opacity-50"
                >
                  명단 엑셀 내보내기
                </button>
              </div>
            </div>

            {/* 명단에 못 들어가는 실적이 있으면 숨기지 않고 적는다 —
                그러지 않으면 "명단 12명"과 "실적 40건"이 설명되지 않는다. */}
            {result && result.unnamedRecords > 0 && (
              <p className="mb-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                이 기간에 집계·단체·직원 실적 {result.unnamedRecords}건이 더 있습니다. 사람이
                특정되지 않는 실적이라 명단에는 들어가지 않습니다.
              </p>
            )}

            {loading ? (
              <p className="py-16 text-center text-sm text-surface-500">명단을 불러오는 중…</p>
            ) : rows.length === 0 ? (
              <p className="py-16 text-center text-sm text-surface-500 dark:text-surface-400">
                이 기간에 참여한 이용자가 없습니다.
              </p>
            ) : (
              <div className="overflow-x-auto border border-gray-200 dark:border-gray-700 rounded-lg">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 dark:bg-gray-900 text-gray-600 dark:text-gray-400">
                    <tr>
                      <th className="px-3 py-2 text-left w-12">번호</th>
                      <th className="px-3 py-2 text-left">이름</th>
                      <th className="px-3 py-2 text-left">이용자번호</th>
                      <th className="px-3 py-2 text-left w-14">성별</th>
                      <th className="px-3 py-2 text-left">생년월일</th>
                      <th className="px-3 py-2 text-right w-14">나이</th>
                      {showPhone && <th className="px-3 py-2 text-left">연락처</th>}
                      <th className="px-3 py-2 text-right w-20">참여</th>
                      <th className="px-3 py-2 text-left">첫 참여</th>
                      <th className="px-3 py-2 text-left">마지막 참여</th>
                      {!selected.isLeaf && <th className="px-3 py-2 text-left">참여 사업</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                    {rows.map((r, i) => (
                      <tr key={r.clientId} className="hover:bg-gray-50 dark:hover:bg-gray-900/50">
                        <td className="px-3 py-1.5 text-surface-500 tabular-nums">{i + 1}</td>
                        <td className="px-3 py-1.5 font-medium text-gray-900 dark:text-gray-100">{r.name}</td>
                        <td className="px-3 py-1.5 text-surface-500 font-mono text-xs">{r.clientNumber || '-'}</td>
                        <td className="px-3 py-1.5 text-surface-600 dark:text-surface-400">
                          {r.gender ? GENDER_LABEL[r.gender as keyof typeof GENDER_LABEL] ?? '-' : '-'}
                        </td>
                        <td className="px-3 py-1.5 text-surface-600 dark:text-surface-400 tabular-nums">{r.birthDate || '-'}</td>
                        <td className="px-3 py-1.5 text-right text-surface-600 dark:text-surface-400 tabular-nums">{r.age ?? '-'}</td>
                        {showPhone && (
                          <td className="px-3 py-1.5 text-surface-600 dark:text-surface-400 tabular-nums">{r.phone || '-'}</td>
                        )}
                        <td className="px-3 py-1.5 text-right font-semibold text-gray-900 dark:text-gray-100 tabular-nums">{r.visits}</td>
                        <td className="px-3 py-1.5 text-surface-600 dark:text-surface-400 tabular-nums">{r.firstDate}</td>
                        <td className="px-3 py-1.5 text-surface-600 dark:text-surface-400 tabular-nums">{r.lastDate}</td>
                        {!selected.isLeaf && (
                          <td className="px-3 py-1.5 text-xs text-surface-500">{r.categoryNames.join(', ')}</td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </main>

      <ExportReasonModal
        open={reasonOpen}
        title="참여자 명단 내보내기"
        description={`${selected?.name ?? ''} 참여자 ${result?.rows.length ?? 0}명의 명단을 내려받습니다. 이름·이용자번호·연락처가 함께 담기므로 사유를 남깁니다.`}
        footnote={`기간 ${startDate} ~ ${endDate} · 남긴 사유는 기관 관리자가 감사 로그에서 봅니다.`}
        busy={exporting}
        onClose={() => setReasonOpen(false)}
        onSubmit={handleExport}
      />
    </div>
  );
}
