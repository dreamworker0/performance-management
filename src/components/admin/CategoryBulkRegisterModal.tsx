/**
 * 사업 일괄 등록 모달 (엑셀 붙여넣기 지원)
 *
 * 표에 직접 입력하거나 엑셀에서 셀 단위로 복사·붙여넣어 즉시 등록한다.
 *
 * 회계연도 + 가변 단계 정책을 따른다. 단계 수(levelLabels.length)와 단계명은
 * 부모로부터 prop으로 받아 동적으로 렌더링한다.
 *
 * 열 순서: <단계 1> | <단계 2> | ... | 목표 회수 | 목표 실인원 | 목표 연인원
 * - 1단계(최상위)는 필수. 나머지는 비워도 됨. 중간 단계를 건너뛰면 행이 실패 처리됨.
 * - 같은 경로(leaf)가 이미 있으면 건너뜀.
 * - 대상/유료무료/상태는 추가/편집 후 NodeEditor에서 개별 설정.
 */
import { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { bulkCreateCategories, type BulkCategoryRow, type BulkCategoryResult } from '../../lib/api/categories';
import { useCategoryBulkAssign } from '../../hooks/useCategoryBulkAssign';
import CategoryBulkAssignSection from './CategoryBulkAssignSection';

type Row = {
  id: string;
  names: string[];
  targetCount: string;
  targetUniquePeople: string;
  targetTotalPeople: string;
};

type MetaColumnKey = 'targetCount' | 'targetUniquePeople' | 'targetTotalPeople';
type ColumnKey = { kind: 'name'; index: number } | { kind: 'meta'; key: MetaColumnKey };

const META_ORDER: MetaColumnKey[] = ['targetCount', 'targetUniquePeople', 'targetTotalPeople'];
const DEFAULT_ROW_COUNT = 20;
const MAX_LEVELS = 5;

interface Props {
  open: boolean;
  onClose: () => void;
  /** 해당 년도 정책의 단계명 배열. 길이 = 단계 수. */
  levelLabels: string[];
  /** 회계연도 (등록 대상 트리) */
  year: number;
  /** 등록 완료 후 부모 트리를 새로고침할 콜백 */
  onCreated: (result: BulkCategoryResult) => void;
}

function makeEmptyRow(maxLevel: number): Row {
  return {
    id: `row-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    names: Array.from({ length: maxLevel }, () => ''),
    targetCount: '',
    targetUniquePeople: '',
    targetTotalPeople: '',
  };
}

function makeRows(count: number, maxLevel: number): Row[] {
  return Array.from({ length: count }, () => makeEmptyRow(maxLevel));
}

function normalizeNumber(raw: string): string {
  const v = raw.trim().replace(/,/g, '');
  if (!v) return '';
  if (/^\d+$/.test(v)) return v;
  return '';
}

// path 구분자와 충돌하므로 이름에 '/'를 허용하지 않는다.
function sanitizeName(raw: string): string {
  const cleaned = raw.replace(/\//g, '');
  if (cleaned !== raw) {
    toast.error("이름에 '/'는 사용할 수 없습니다.", { id: 'category-name-slash' });
  }
  return cleaned;
}

export default function CategoryBulkRegisterModal({ open, onClose, levelLabels, year, onCreated }: Props) {
  const maxLevel = Math.max(1, Math.min(MAX_LEVELS, levelLabels.length || 1));
  const [rows, setRows] = useState<Row[]>(() => makeRows(DEFAULT_ROW_COUNT, maxLevel));
  const [saving, setSaving] = useState(false);
  // 담당 지정 — 팀명 자동 매칭 + 이 표 전체에 적용할 담당팀·담당자
  const assign = useCategoryBulkAssign();

  const columnOrder: ColumnKey[] = useMemo(() => {
    const names: ColumnKey[] = Array.from({ length: maxLevel }, (_, i) => ({ kind: 'name', index: i }));
    const meta: ColumnKey[] = META_ORDER.map((key) => ({ kind: 'meta', key }));
    return [...names, ...meta];
  }, [maxLevel]);

  const savableCount = useMemo(() => rows.filter((r) => (r.names[0] ?? '').trim()).length, [rows]);

  if (!open) return null;

  const updateName = (rowId: string, index: number, value: string) => {
    const cleaned = sanitizeName(value);
    setRows((prev) => prev.map((r) => {
      if (r.id !== rowId) return r;
      const next = [...r.names];
      next[index] = cleaned;
      return { ...r, names: next };
    }));
  };

  const updateMeta = (rowId: string, key: MetaColumnKey, value: string) => {
    setRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, [key]: value } : r)));
  };

  const deleteRow = (rowId: string) => {
    setRows((prev) => (prev.length <= 1 ? [makeEmptyRow(maxLevel)] : prev.filter((r) => r.id !== rowId)));
  };

  const addRows = (count = 5) => {
    setRows((prev) => [...prev, ...makeRows(count, maxLevel)]);
  };

  const handlePaste = (
    e: React.ClipboardEvent<HTMLInputElement>,
    rowIndex: number,
    colIdx: number,
  ) => {
    const text = e.clipboardData.getData('text');
    if (!text || (!text.includes('\t') && !text.includes('\n'))) return;

    e.preventDefault();
    const rawLines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    const lines = rawLines[rawLines.length - 1] === '' ? rawLines.slice(0, -1) : rawLines;
    const delimiter = text.includes('\t') ? '\t' : ',';
    const grid = lines.map((line) => line.split(delimiter));

    setRows((prev) => {
      const needed = rowIndex + grid.length;
      const extended = prev.length < needed
        ? [...prev, ...makeRows(needed - prev.length, maxLevel)]
        : [...prev];

      grid.forEach((cells, rOffset) => {
        const targetRowIdx = rowIndex + rOffset;
        const current = extended[targetRowIdx];
        if (!current) return;
        const nextRow: Row = { ...current, names: [...current.names] };
        cells.forEach((rawCell, cOffset) => {
          const targetColIdx = colIdx + cOffset;
          if (targetColIdx >= columnOrder.length) return;
          const target = columnOrder[targetColIdx]!;
          const cell = rawCell.trim();

          if (target.kind === 'name') {
            nextRow.names[target.index] = sanitizeName(cell);
          } else {
            nextRow[target.key] = normalizeNumber(cell);
          }
        });
        extended[targetRowIdx] = nextRow;
      });

      return extended;
    });
  };

  const handleClose = () => {
    if (saving) return;
    setRows(makeRows(DEFAULT_ROW_COUNT, maxLevel));
    assign.reset();
    onClose();
  };

  const handleSubmit = async () => {
    // 팀명이 팀 이름과 맞아떨어져 담당팀이 붙은 행 수 — 결과 안내에 쓴다.
    let autoMatchedCount = 0;
    const payload: BulkCategoryRow[] = rows
      .filter((r) => (r.names[0] ?? '').trim())
      .map((r) => {
        const names = r.names.slice(0, maxLevel).map((s) => s.trim());
        while (names.length > 0 && !names[names.length - 1]) names.pop();

        const row: BulkCategoryRow = { names };
        if (r.targetCount) row.targetCount = Number(r.targetCount);
        if (r.targetUniquePeople) row.targetUniquePeople = Number(r.targetUniquePeople);
        if (r.targetTotalPeople) row.targetTotalPeople = Number(r.targetTotalPeople);

        const rowAssign = assign.resolveRow(names[0] ?? '');
        if (rowAssign.assignedTeamIds) row.assignedTeamIds = rowAssign.assignedTeamIds;
        if (rowAssign.assignedUserIds) row.assignedUserIds = rowAssign.assignedUserIds;
        if (rowAssign.autoMatched) autoMatchedCount++;
        return row;
      });

    if (payload.length === 0) {
      toast.error(`등록할 행이 없습니다. ${levelLabels[0]}은(는) 필수입니다.`);
      return;
    }

    setSaving(true);
    try {
      const result = await bulkCreateCategories(payload, year);
      const { successCount, failedCount, skippedCount } = result;
      const created = result.success.filter((s) => s.action === 'create').length;
      const parts: string[] = [];
      if (created > 0) parts.push(`${created}건 신규`);
      if (skippedCount > 0) parts.push(`${skippedCount}건 건너뜀`);
      if (failedCount > 0) parts.push(`${failedCount}건 실패`);
      if (autoMatchedCount > 0) parts.push(`담당팀 자동 지정 ${autoMatchedCount}건`);

      if (successCount > 0 || skippedCount > 0) {
        toast.success(parts.join(' · ') || '처리 완료');
      } else {
        toast.error('등록된 사업이 없습니다.');
      }
      if (failedCount > 0) {
        const first = result.failed[0];
        if (first) toast.error(`행 ${first.row} "${first.name}": ${first.reason}`);
      }

      onCreated(result);
      setRows(makeRows(DEFAULT_ROW_COUNT, maxLevel));
      assign.reset();
      onClose();
    } catch (err) {
      const message = err instanceof Error ? err.message : '일괄 등록에 실패했습니다.';
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const headerLabels = levelLabels.slice(0, maxLevel).join(' · ');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40" onClick={handleClose}>
      <div
        className="relative bg-white dark:bg-surface-900 rounded-lg w-full max-w-5xl max-h-[90vh] flex flex-col border border-surface-200 dark:border-surface-700"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 저장 중 오버레이 */}
        {saving && (
          <div
            className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-white/70 dark:bg-surface-900/70 backdrop-blur-sm rounded-lg"
            role="status"
            aria-live="polite"
          >
            <svg className="w-10 h-10 text-primary-600 dark:text-primary-400 animate-spin" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
            </svg>
            <p className="text-sm font-medium text-surface-900 dark:text-surface-100">
              {savableCount}건 일괄 저장 중…
            </p>
            <p className="text-xs text-surface-500">
              건수가 많으면 시간이 다소 걸릴 수 있습니다. 창을 닫지 마세요.
            </p>
          </div>
        )}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-surface-200 dark:border-surface-700">
          <h2 className="text-base font-semibold text-surface-900 dark:text-surface-100 flex items-center gap-1.5">
            <svg className="w-5 h-5 text-primary-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            사업 일괄 등록
            <span className="text-xs font-normal text-surface-500">· {year}년도 · 엑셀 붙여넣기 지원</span>
          </h2>
          <button
            type="button"
            onClick={handleClose}
            className="p-1.5 rounded text-surface-400 hover:text-surface-600 hover:bg-surface-100 dark:hover:text-surface-300 dark:hover:bg-surface-800"
            aria-label="닫기"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="px-5 pt-4">
          <div className="border border-primary-200 dark:border-primary-900/50 bg-primary-50/60 dark:bg-primary-950/20 rounded-md px-4 py-3 text-xs text-surface-700 dark:text-surface-300 space-y-1.5">
            <p className="flex items-center gap-1.5 font-semibold text-surface-900 dark:text-surface-100">
              <svg className="w-4 h-4 text-primary-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              엑셀(스프레드시트) 복사/붙여넣기 가이드
            </p>
            <p>
              1. 엑셀에서 <strong>{headerLabels} · 목표 회수 · 목표 실인원 · 목표 연인원</strong> 순서로 데이터를 작성한 뒤 복사하세요.
            </p>
            <p>
              2. 아래 표의 입력칸(<strong>{levelLabels[0]}</strong> 등)을 클릭한 뒤 <strong>Ctrl + V</strong>를 누르면 일괄 입력됩니다.
            </p>
            <p>
              3. <strong>{levelLabels[0]}</strong>이(가) 입력된 행만 저장됩니다. 같은 경로의 사업이 이미 등록되어 있으면 건너뜁니다.
            </p>
            <p className="text-surface-500">
              · 유료/무료·상태는 등록 후 사업 상세에서 개별 설정합니다.
            </p>
          </div>
        </div>

        <div className="px-5 pt-4">
          <CategoryBulkAssignSection assign={assign} levelLabel={levelLabels[0] ?? '1단계'} disabled={saving} />
        </div>

        <div className="flex-1 overflow-auto px-5 mt-4">
          <table className="w-full text-sm border-collapse">
            <thead className="sticky top-0 bg-surface-50 dark:bg-surface-800/80 backdrop-blur">
              <tr className="border-b border-surface-200 dark:border-surface-700">
                <th className="text-left text-xs font-medium text-surface-500 dark:text-surface-400 px-2 py-2 w-12">No</th>
                {levelLabels.slice(0, maxLevel).map((label, idx) => (
                  <th key={idx} className="text-left text-xs font-medium text-surface-500 dark:text-surface-400 px-2 py-2">
                    {label}
                    {idx === 0 && <span className="text-red-500"> *</span>}
                  </th>
                ))}
                <th className="text-left text-xs font-medium text-surface-500 dark:text-surface-400 px-2 py-2 w-28">목표 회수</th>
                <th className="text-left text-xs font-medium text-surface-500 dark:text-surface-400 px-2 py-2 w-28">목표 실인원</th>
                <th className="text-left text-xs font-medium text-surface-500 dark:text-surface-400 px-2 py-2 w-28">목표 연인원</th>
                <th className="text-center text-xs font-medium text-surface-500 dark:text-surface-400 px-2 py-2 w-12">삭제</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, idx) => {
                let runningColIdx = 0;
                return (
                  <tr key={row.id} className="border-b border-surface-100 dark:border-surface-800">
                    <td className="px-2 py-1.5 text-xs text-surface-500 dark:text-surface-400 tabular-nums">{idx + 1}</td>
                    {levelLabels.slice(0, maxLevel).map((label, lvlIdx) => {
                      const myColIdx = runningColIdx++;
                      return (
                        <td key={lvlIdx} className="px-1 py-1">
                          <input
                            type="text"
                            value={row.names[lvlIdx] ?? ''}
                            onChange={(e) => updateName(row.id, lvlIdx, e.target.value)}
                            onPaste={(e) => handlePaste(e, idx, myColIdx)}
                            placeholder={label}
                            className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500"
                          />
                        </td>
                      );
                    })}
                    {(() => {
                      const countCol = runningColIdx++;
                      const uniqueCol = runningColIdx++;
                      const totalCol = runningColIdx++;
                      return (
                        <>
                          <td className="px-1 py-1">
                            <input
                              type="number"
                              min={0}
                              value={row.targetCount}
                              onChange={(e) => updateMeta(row.id, 'targetCount', e.target.value)}
                              onPaste={(e) => handlePaste(e, idx, countCol)}
                              className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500"
                            />
                          </td>
                          <td className="px-1 py-1">
                            <input
                              type="number"
                              min={0}
                              value={row.targetUniquePeople}
                              onChange={(e) => updateMeta(row.id, 'targetUniquePeople', e.target.value)}
                              onPaste={(e) => handlePaste(e, idx, uniqueCol)}
                              className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500"
                            />
                          </td>
                          <td className="px-1 py-1">
                            <input
                              type="number"
                              min={0}
                              value={row.targetTotalPeople}
                              onChange={(e) => updateMeta(row.id, 'targetTotalPeople', e.target.value)}
                              onPaste={(e) => handlePaste(e, idx, totalCol)}
                              className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500"
                            />
                          </td>
                        </>
                      );
                    })()}
                    <td className="px-2 py-1.5 text-center">
                      <button
                        type="button"
                        onClick={() => deleteRow(row.id)}
                        className="p-1 text-surface-400 hover:text-red-500 dark:hover:text-red-400 rounded"
                        aria-label="행 삭제"
                        title="행 삭제"
                      >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6M1 7h22M9 7V4a1 1 0 011-1h4a1 1 0 011 1v3" />
                        </svg>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <div className="py-3">
            <button
              type="button"
              onClick={() => addRows(5)}
              className="inline-flex items-center gap-1 text-xs text-surface-600 dark:text-surface-400 hover:text-primary-600 dark:hover:text-primary-400"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4.5v15m7.5-7.5h-15" />
              </svg>
              입력 칸 5개 추가
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between px-5 py-3.5 border-t border-surface-200 dark:border-surface-700 bg-surface-50/50 dark:bg-surface-800/30">
          <p className="text-xs text-surface-600 dark:text-surface-400">
            저장 가능 <span className="font-semibold text-surface-900 dark:text-surface-100">{savableCount}건</span>
            <span className="text-surface-400 dark:text-surface-500"> · {levelLabels[0]} 필수</span>
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleClose}
              disabled={saving}
              className="px-4 py-2 text-sm font-medium rounded border border-surface-300 dark:border-surface-600 text-surface-700 dark:text-surface-200 hover:bg-surface-100 dark:hover:bg-surface-800 disabled:opacity-50"
            >
              취소
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={saving || savableCount === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:bg-surface-300 dark:disabled:bg-surface-700 disabled:text-surface-500 text-white text-sm font-medium rounded"
            >
              {saving ? (
                <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
                </svg>
              ) : (
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                </svg>
              )}
              {saving ? '저장 중…' : `일괄 저장${savableCount > 0 ? ` (${savableCount}건)` : ''}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
