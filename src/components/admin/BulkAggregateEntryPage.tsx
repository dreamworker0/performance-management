import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { getCategories } from '../../lib/api/categories';
import { createBulkAggregate } from '../../lib/api/performance';
import type { CategoryNode } from '../../types/category';
import { useConfirm } from '../../hooks/useConfirm';

interface DraftRow {
  uid: string;
  date: string;
  categoryId: string;
  session: number;
  freeMale: number;
  freeFemale: number;
  paidMale: number;
  paidFemale: number;
  note: string;
}

const MAX_ROWS = 500;

function newRowId(): string {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

function makeEmptyRow(date: string, categoryId: string): DraftRow {
  return {
    uid: newRowId(),
    date,
    categoryId,
    session: 1,
    freeMale: 0,
    freeFemale: 0,
    paidMale: 0,
    paidFemale: 0,
    note: '',
  };
}

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function BulkAggregateEntryPage() {
  const { confirm } = useConfirm();
  const [categories, setCategories] = useState<CategoryNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [defaultDate, setDefaultDate] = useState<string>(todayStr());
  const [defaultCategoryId, setDefaultCategoryId] = useState<string>('');
  const [rows, setRows] = useState<DraftRow[]>(() => [makeEmptyRow(todayStr(), '')]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setLoading(true);
    getCategories()
      .then((all) => {
        // 일반 leaf만 (직원 사업 isInternal은 AGGREGATE에 안 어울리므로 제외)
        const leaves = all.filter((c) => c.isLeaf && c.isActive && !c.isInternal);
        // path 기준 가나다 정렬
        leaves.sort((a, b) => a.path.localeCompare(b.path, 'ko'));
        setCategories(leaves);
      })
      .catch(() => toast.error('사업 목록을 불러오지 못했습니다.'))
      .finally(() => setLoading(false));
  }, []);

  const categoryById = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );

  // 합계 (행별 + 전체)
  const totals = useMemo(() => {
    let freeMale = 0, freeFemale = 0, paidMale = 0, paidFemale = 0;
    rows.forEach((r) => {
      freeMale += r.freeMale;
      freeFemale += r.freeFemale;
      paidMale += r.paidMale;
      paidFemale += r.paidFemale;
    });
    return {
      freeMale,
      freeFemale,
      paidMale,
      paidFemale,
      total: freeMale + freeFemale + paidMale + paidFemale,
    };
  }, [rows]);

  function updateRow(index: number, patch: Partial<DraftRow>) {
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  }

  function addRow(opts: { copyFromLast?: boolean } = {}) {
    if (rows.length >= MAX_ROWS) {
      toast.error(`한 번에 최대 ${MAX_ROWS}행까지만 입력할 수 있습니다.`);
      return;
    }
    setRows((prev) => {
      const last = prev[prev.length - 1];
      if (opts.copyFromLast && last) {
        return [
          ...prev,
          {
            ...last,
            uid: newRowId(),
            freeMale: 0,
            freeFemale: 0,
            paidMale: 0,
            paidFemale: 0,
            note: '',
          },
        ];
      }
      return [...prev, makeEmptyRow(defaultDate, defaultCategoryId)];
    });
  }

  function removeRow(index: number) {
    setRows((prev) => (prev.length === 1 ? prev : prev.filter((_, i) => i !== index)));
  }

  async function clearAll() {
    const ok = await confirm({
      message: '모든 행을 지우시겠습니까?',
      confirmColor: 'danger',
    });
    if (!ok) return;
    setRows([makeEmptyRow(defaultDate, defaultCategoryId)]);
  }

  function validate(): string | null {
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (!r.date) return `${i + 1}행: 날짜를 입력하세요.`;
      if (!r.categoryId) return `${i + 1}행: 사업을 선택하세요.`;
      const sum = r.freeMale + r.freeFemale + r.paidMale + r.paidFemale;
      if (sum === 0 && !r.note.trim()) {
        return `${i + 1}행: 인원(4칸 중 하나) 또는 메모는 최소 하나 입력해야 합니다.`;
      }
    }
    return null;
  }

  async function submit() {
    const err = validate();
    if (err) {
      toast.error(err);
      return;
    }
    setSaving(true);
    try {
      const res = await createBulkAggregate(
        rows.map((r) => ({
          categoryId: r.categoryId,
          date: r.date,
          session: r.session,
          freeMaleCount: r.freeMale,
          freeFemaleCount: r.freeFemale,
          paidMaleCount: r.paidMale,
          paidFemaleCount: r.paidFemale,
          note: r.note.trim() || null,
        })),
      );
      toast.success(`${res.added}건 등록되었습니다.`);
      setRows([makeEmptyRow(defaultDate, defaultCategoryId)]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '등록에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="p-4 space-y-4">
      {/* 헤더 */}
      <div>
        <h1 className="text-xl font-semibold text-surface-900 dark:text-surface-100">대량 실적 입력</h1>
        <p className="mt-1 text-sm text-surface-600 dark:text-surface-400">
          후원·홍보·캠페인 등 <strong>이용자를 특정할 수 없는 집계 실적</strong>을 시트처럼 여러 행을 한 번에 입력합니다.
          한 줄이 그날의 1회 진행분이며, 같은 사업·같은 날짜에 여러 행을 자유롭게 넣을 수 있습니다.
        </p>
      </div>

      {/* 기본값 (새 행 추가 시 자동 채움) */}
      <div className="rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 p-3">
        <p className="text-xs font-semibold text-surface-700 dark:text-surface-300 mb-2">새 행 기본값</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block">
            <span className="block text-xs text-surface-500 mb-1">기본 날짜</span>
            <input
              type="date"
              value={defaultDate}
              onChange={(e) => setDefaultDate(e.target.value)}
              className="w-full px-2 py-1.5 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
            />
          </label>
          <label className="block">
            <span className="block text-xs text-surface-500 mb-1">기본 사업</span>
            <select
              value={defaultCategoryId}
              onChange={(e) => setDefaultCategoryId(e.target.value)}
              disabled={loading}
              className="w-full px-2 py-1.5 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
            >
              <option value="">(선택 안 함)</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {/* 입력 표 */}
      <div className="rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 overflow-hidden">
        <div className="px-3 py-2 border-b border-surface-200 dark:border-surface-700 flex items-center justify-between">
          <p className="text-sm font-semibold text-surface-700 dark:text-surface-300">
            입력 표 <span className="text-surface-400 font-normal">({rows.length} / {MAX_ROWS}행)</span>
          </p>
          <div className="flex items-center gap-2">
            <button
              onClick={() => addRow({ copyFromLast: true })}
              disabled={rows.length === 0}
              className="text-xs px-2 py-1 rounded border border-surface-300 dark:border-surface-600 text-surface-700 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800/50 disabled:opacity-50"
            >
              + 이전 행 복사
            </button>
            <button
              onClick={() => addRow()}
              className="text-xs px-2 py-1 rounded bg-primary-600 text-white hover:bg-primary-700"
            >
              + 행 추가
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead className="bg-surface-50 dark:bg-surface-800/50 text-surface-600 dark:text-surface-400">
              <tr>
                <th className="px-2 py-1.5 text-left font-medium w-10">#</th>
                <th className="px-2 py-1.5 text-left font-medium min-w-[130px]">날짜</th>
                <th className="px-2 py-1.5 text-left font-medium min-w-[240px]">사업(세부분류)</th>
                <th className="px-2 py-1.5 text-center font-medium w-16">회차</th>
                <th className="px-2 py-1.5 text-right font-medium w-16">무료남</th>
                <th className="px-2 py-1.5 text-right font-medium w-16">무료여</th>
                <th className="px-2 py-1.5 text-right font-medium w-16">유료남</th>
                <th className="px-2 py-1.5 text-right font-medium w-16">유료여</th>
                <th className="px-2 py-1.5 text-right font-medium w-14">합계</th>
                <th className="px-2 py-1.5 text-left font-medium min-w-[180px]">메모</th>
                <th className="px-2 py-1.5 text-center font-medium w-10"></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const rowSum = r.freeMale + r.freeFemale + r.paidMale + r.paidFemale;
                const category = categoryById.get(r.categoryId);
                return (
                  <tr
                    key={r.uid}
                    className="border-t border-surface-100 dark:border-surface-800 hover:bg-surface-50/50 dark:hover:bg-surface-800/30"
                  >
                    <td className="px-2 py-1 text-surface-500 text-center align-middle">{i + 1}</td>
                    <td className="px-2 py-1">
                      <input
                        type="date"
                        value={r.date}
                        onChange={(e) => updateRow(i, { date: e.target.value })}
                        className="w-full px-1.5 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-xs text-surface-900 dark:text-surface-100"
                      />
                    </td>
                    <td className="px-2 py-1">
                      <select
                        value={r.categoryId}
                        onChange={(e) => updateRow(i, { categoryId: e.target.value })}
                        disabled={loading}
                        className={`w-full px-1.5 py-1 border rounded bg-white dark:bg-surface-800 text-xs ${
                          r.categoryId
                            ? 'border-surface-300 dark:border-surface-600 text-surface-900 dark:text-surface-100'
                            : 'border-amber-400 text-surface-500'
                        }`}
                        title={category?.path}
                      >
                        <option value="">선택...</option>
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-1">
                      <input
                        type="number"
                        min={1}
                        value={r.session}
                        onChange={(e) => updateRow(i, { session: Math.max(1, Number(e.target.value) || 1) })}
                        className="w-full px-1.5 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-xs text-center text-surface-900 dark:text-surface-100"
                      />
                    </td>
                    <NumberCell value={r.freeMale} onChange={(v) => updateRow(i, { freeMale: v })} />
                    <NumberCell value={r.freeFemale} onChange={(v) => updateRow(i, { freeFemale: v })} />
                    <NumberCell value={r.paidMale} onChange={(v) => updateRow(i, { paidMale: v })} />
                    <NumberCell value={r.paidFemale} onChange={(v) => updateRow(i, { paidFemale: v })} />
                    <td className="px-2 py-1 text-right tabular-nums text-surface-700 dark:text-surface-300 font-medium">
                      {rowSum}
                    </td>
                    <td className="px-2 py-1">
                      <input
                        type="text"
                        value={r.note}
                        onChange={(e) => updateRow(i, { note: e.target.value })}
                        maxLength={500}
                        placeholder="예: 1월 후원물품 접수(건수)"
                        className="w-full px-1.5 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-xs text-surface-900 dark:text-surface-100"
                      />
                    </td>
                    <td className="px-2 py-1 text-center">
                      <button
                        onClick={() => removeRow(i)}
                        disabled={rows.length === 1}
                        title="행 삭제"
                        className="text-surface-400 hover:text-red-500 disabled:opacity-30 disabled:hover:text-surface-400 px-1"
                      >
                        ×
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* 합계 + 액션 */}
      <div className="rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 p-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-surface-600 dark:text-surface-400 space-x-3">
            <span>총 <strong className="text-surface-900 dark:text-surface-100">{rows.length}</strong>행</span>
            <span>무료남 <strong>{totals.freeMale}</strong></span>
            <span>무료여 <strong>{totals.freeFemale}</strong></span>
            <span>유료남 <strong>{totals.paidMale}</strong></span>
            <span>유료여 <strong>{totals.paidFemale}</strong></span>
            <span>연인원 <strong className="text-primary-600 dark:text-primary-400">{totals.total}명</strong></span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={clearAll}
              disabled={saving}
              className="text-xs px-3 py-1.5 rounded border border-surface-300 dark:border-surface-600 text-surface-700 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800/50 disabled:opacity-50"
            >
              모두 지우기
            </button>
            <button
              onClick={submit}
              disabled={saving || rows.length === 0}
              className="text-sm font-medium px-4 py-1.5 rounded bg-primary-600 text-white hover:bg-primary-700 disabled:opacity-50"
            >
              {saving ? '등록 중...' : `일괄 등록 (${rows.length}행)`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// 4칸 숫자 셀
function NumberCell({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <td className="px-2 py-1">
      <input
        type="number"
        min={0}
        value={value === 0 ? '' : value}
        onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))}
        placeholder="0"
        className="w-full px-1.5 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-xs text-right tabular-nums text-surface-900 dark:text-surface-100"
      />
    </td>
  );
}
