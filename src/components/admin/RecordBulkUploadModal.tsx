/**
 * 실적 일괄 업로드 모달 (Excel)
 *
 * 후원·홍보·캠페인 등 집계형(AGGREGATE) 실적을 엑셀(.xlsx)로 일괄 등록한다.
 * 1) 템플릿 다운로드 → 2) 파일 업로드 + 미리보기 → 3) 확정 등록(서버 createBulkAggregate 1회 호출).
 *
 * 열 순서: 사업경로 | 날짜(YYYY-MM-DD) | 회차 | 무료남 | 무료여 | 유료남 | 유료여 | 메모
 * - 사업경로는 활성 leaf 사업의 `path`로 매칭. 직원 사업(isInternal)은 AGGREGATE에 부적합하므로 제외.
 * - 한 행이라도 오류면 등록 버튼 비활성화.
 */
import { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import * as XLSX from 'xlsx';
import { createBulkAggregate } from '../../lib/api/performance';
import type { CategoryNode } from '../../types/category';

interface Props {
  open: boolean;
  onClose: () => void;
  categories: CategoryNode[];
  onCompleted?: (added: number) => void;
}

interface ParsedRow {
  rowIndex: number;
  rawPath: string;
  categoryId: string | null;
  date: string;
  session: number;
  freeMale: number;
  freeFemale: number;
  paidMale: number;
  paidFemale: number;
  note: string;
  error: string | null;
}

const HEADERS: string[] = [
  '사업경로',
  '날짜',
  '회차',
  '무료남',
  '무료여',
  '유료남',
  '유료여',
  '메모',
];

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

function normalizeDate(raw: string): string {
  const v = raw.trim();
  if (!v) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const m = v.match(/^(\d{4})[./](\d{1,2})[./](\d{1,2})$/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  if (/^\d{8}$/.test(v)) return `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`;
  return v;
}

function toInt(raw: unknown, fallback = 0): number {
  if (raw === '' || raw == null) return fallback;
  const n = Number(String(raw).trim().replace(/,/g, ''));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.floor(n));
}

export default function RecordBulkUploadModal({ open, onClose, categories, onCompleted }: Props) {
  const [rows, setRows] = useState<ParsedRow[]>([]);
  const [fileName, setFileName] = useState('');
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);

  // 일반 leaf만 (직원 사업은 AGGREGATE 부적합 → 제외) — BulkAggregateEntryPage와 동일 정책
  const aggregatable = useMemo(
    () => categories.filter((c) => c.isLeaf && c.isActive && !c.isInternal),
    [categories],
  );

  const pathToCategoryId = useMemo(() => {
    const map = new Map<string, string>();
    aggregatable.forEach((c) => {
      map.set(c.path.trim(), c.id);
      // 선행 슬래시 차이 흡수
      if (c.path.startsWith('/')) map.set(c.path.slice(1).trim(), c.id);
      else map.set(`/${c.path.trim()}`, c.id);
    });
    return map;
  }, [aggregatable]);

  function reset() {
    setRows([]);
    setFileName('');
  }

  function close() {
    if (saving) return;
    reset();
    onClose();
  }

  function downloadTemplate() {
    const sample = aggregatable[0]?.path ?? '/사업/경로/예시';
    const data = [
      HEADERS,
      [sample, todayStr(), 1, 5, 3, 0, 0, '예시 메모 (필수 아님)'],
    ];
    const ws = XLSX.utils.aoa_to_sheet(data);
    ws['!cols'] = [
      { wch: 32 }, // 사업경로
      { wch: 12 }, // 날짜
      { wch: 6 },  // 회차
      { wch: 8 },  // 무료남
      { wch: 8 },  // 무료여
      { wch: 8 },  // 유료남
      { wch: 8 },  // 유료여
      { wch: 30 }, // 메모
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '실적');
    XLSX.writeFile(wb, `실적_일괄업로드_템플릿_${todayStr()}.xlsx`);
  }

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ''; // 같은 파일 재선택 허용
    if (!file) return;
    setParsing(true);
    setFileName(file.name);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array', cellDates: true });
      const ws = wb.Sheets[wb.SheetNames[0] ?? ''];
      if (!ws) throw new Error('시트를 찾을 수 없습니다.');
      const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '', raw: false });

      const parsed: ParsedRow[] = [];
      json.forEach((r, idx) => {
        const rawPath = String(r['사업경로'] ?? '').trim();
        if (!rawPath) return; // 빈 행은 건너뜀

        const date = normalizeDate(String(r['날짜'] ?? ''));
        const session = Math.max(1, toInt(r['회차'], 1));
        const freeMale = toInt(r['무료남']);
        const freeFemale = toInt(r['무료여']);
        const paidMale = toInt(r['유료남']);
        const paidFemale = toInt(r['유료여']);
        const note = String(r['메모'] ?? '').trim();
        const categoryId = pathToCategoryId.get(rawPath) ?? null;

        let error: string | null = null;
        if (!categoryId) error = `사업경로를 찾을 수 없습니다: "${rawPath}"`;
        else if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) error = '날짜 형식이 올바르지 않습니다 (YYYY-MM-DD).';
        else if (freeMale + freeFemale + paidMale + paidFemale === 0 && !note)
          error = '인원(4칸) 또는 메모는 최소 하나 필요합니다.';

        parsed.push({
          rowIndex: idx + 2, // 헤더 다음 행부터
          rawPath,
          categoryId,
          date,
          session,
          freeMale,
          freeFemale,
          paidMale,
          paidFemale,
          note,
          error,
        });
      });

      if (parsed.length === 0) {
        toast.error('읽을 수 있는 행이 없습니다. 템플릿을 확인하세요.');
        setRows([]);
        setFileName('');
      } else {
        setRows(parsed);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '엑셀을 읽지 못했습니다.';
      toast.error(msg);
      setRows([]);
      setFileName('');
    } finally {
      setParsing(false);
    }
  }

  const errorCount = rows.filter((r) => r.error).length;
  const validCount = rows.length - errorCount;

  async function submit() {
    if (rows.length === 0 || errorCount > 0) return;
    setSaving(true);
    try {
      const res = await createBulkAggregate(
        rows.map((r) => ({
          categoryId: r.categoryId as string,
          date: r.date,
          session: r.session,
          freeMaleCount: r.freeMale,
          freeFemaleCount: r.freeFemale,
          paidMaleCount: r.paidMale,
          paidFemaleCount: r.paidFemale,
          note: r.note || null,
        })),
      );
      toast.success(`${res.added}건 등록되었습니다.`);
      onCompleted?.(res.added);
      reset();
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '등록에 실패했습니다.';
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-4xl max-h-[90vh] bg-white dark:bg-surface-900 rounded-lg shadow-xl flex flex-col">
        {/* 헤더 */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-surface-200 dark:border-surface-700">
          <div>
            <h2 className="text-base font-semibold text-surface-900 dark:text-surface-100">
              실적 일괄 업로드 (Excel)
            </h2>
            <p className="text-xs text-surface-500 mt-0.5">
              집계형(후원·홍보·캠페인 등) 실적 전용. 이용자 사업·직원 사업은 지원하지 않습니다.
            </p>
          </div>
          <button
            onClick={close}
            disabled={saving}
            className="text-surface-400 hover:text-surface-600 dark:hover:text-surface-200 text-2xl leading-none"
          >
            ×
          </button>
        </div>

        {/* 본문 */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* 액션 행 */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={downloadTemplate}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-900 dark:text-surface-100 text-sm rounded border border-surface-300 dark:border-surface-600"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
              템플릿 다운로드
            </button>
            <label className="inline-flex items-center gap-1.5 px-3 py-2 bg-primary-600 hover:bg-primary-700 text-white text-sm rounded cursor-pointer">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5-5m0 0l5 5m-5-5v12" />
              </svg>
              엑셀 파일 선택
              <input
                type="file"
                accept=".xlsx,.xls"
                onChange={handleFile}
                disabled={parsing || saving}
                className="hidden"
              />
            </label>
            {fileName && (
              <span className="text-xs text-surface-600 dark:text-surface-400 truncate">
                {fileName} · {rows.length}행
              </span>
            )}
          </div>

          <p className="text-xs text-surface-500">
            열 순서: <strong>사업경로 / 날짜(YYYY-MM-DD) / 회차 / 무료남 / 무료여 / 유료남 / 유료여 / 메모</strong>
            <br />
            사업경로는 사업 관리 화면에 표시된 경로 그대로 입력해야 합니다 (예: <code>/지역사업/캠페인/희망나눔</code>).
          </p>

          {/* 미리보기 */}
          {rows.length > 0 && (
            <div className="border border-surface-200 dark:border-surface-700 rounded overflow-hidden">
              <div className="px-3 py-2 bg-surface-50 dark:bg-surface-800/50 border-b border-surface-200 dark:border-surface-700 flex items-center justify-between">
                <p className="text-xs text-surface-600 dark:text-surface-400">
                  정상 <strong className="text-emerald-600 dark:text-emerald-400">{validCount}</strong>행 · 오류{' '}
                  <strong className={errorCount > 0 ? 'text-rose-600 dark:text-rose-400' : ''}>{errorCount}</strong>행
                </p>
                <button
                  onClick={reset}
                  disabled={saving}
                  className="text-xs text-surface-500 hover:text-surface-700 dark:hover:text-surface-300"
                >
                  초기화
                </button>
              </div>
              <div className="max-h-96 overflow-auto">
                <table className="w-full text-xs">
                  <thead className="bg-surface-50 dark:bg-surface-800/50 sticky top-0">
                    <tr className="text-left text-surface-600 dark:text-surface-400">
                      <th className="px-2 py-1.5 font-medium">행</th>
                      <th className="px-2 py-1.5 font-medium">사업경로</th>
                      <th className="px-2 py-1.5 font-medium">날짜</th>
                      <th className="px-2 py-1.5 font-medium">회차</th>
                      <th className="px-2 py-1.5 font-medium text-right">무료남</th>
                      <th className="px-2 py-1.5 font-medium text-right">무료여</th>
                      <th className="px-2 py-1.5 font-medium text-right">유료남</th>
                      <th className="px-2 py-1.5 font-medium text-right">유료여</th>
                      <th className="px-2 py-1.5 font-medium">메모</th>
                      <th className="px-2 py-1.5 font-medium">상태</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr
                        key={r.rowIndex}
                        className={`border-t border-surface-100 dark:border-surface-800 ${
                          r.error ? 'bg-rose-50 dark:bg-rose-900/10' : ''
                        }`}
                      >
                        <td className="px-2 py-1.5 text-surface-500 font-mono">{r.rowIndex}</td>
                        <td className="px-2 py-1.5 text-surface-700 dark:text-surface-300 truncate max-w-[200px]">
                          {r.rawPath}
                        </td>
                        <td className="px-2 py-1.5 text-surface-700 dark:text-surface-300">{r.date}</td>
                        <td className="px-2 py-1.5 text-surface-700 dark:text-surface-300">{r.session}</td>
                        <td className="px-2 py-1.5 text-right text-surface-700 dark:text-surface-300">{r.freeMale}</td>
                        <td className="px-2 py-1.5 text-right text-surface-700 dark:text-surface-300">{r.freeFemale}</td>
                        <td className="px-2 py-1.5 text-right text-surface-700 dark:text-surface-300">{r.paidMale}</td>
                        <td className="px-2 py-1.5 text-right text-surface-700 dark:text-surface-300">{r.paidFemale}</td>
                        <td className="px-2 py-1.5 text-surface-500 truncate max-w-[160px]">{r.note}</td>
                        <td className="px-2 py-1.5">
                          {r.error ? (
                            <span className="text-rose-600 dark:text-rose-400" title={r.error}>
                              오류
                            </span>
                          ) : (
                            <span className="text-emerald-600 dark:text-emerald-400">정상</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {errorCount > 0 && (
                <div className="px-3 py-2 bg-rose-50 dark:bg-rose-900/20 border-t border-rose-200 dark:border-rose-900/40">
                  <p className="text-xs text-rose-700 dark:text-rose-300">
                    오류가 있는 행이 있어 등록할 수 없습니다. 파일을 수정한 뒤 다시 업로드하세요.
                  </p>
                  {/* 첫 번째 오류만 자세히 표시 */}
                  <p className="text-xs text-rose-600 dark:text-rose-400 mt-1">
                    예) {rows.find((r) => r.error)?.rowIndex}행: {rows.find((r) => r.error)?.error}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* 푸터 */}
        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-surface-200 dark:border-surface-700">
          <button
            onClick={close}
            disabled={saving}
            className="px-4 py-2 text-sm text-surface-700 dark:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-800 rounded"
          >
            취소
          </button>
          <button
            onClick={submit}
            disabled={saving || rows.length === 0 || errorCount > 0}
            className="px-4 py-2 text-sm font-medium rounded bg-primary-600 hover:bg-primary-700 disabled:opacity-50 disabled:cursor-not-allowed text-white"
          >
            {saving ? '등록 중...' : `${validCount}건 등록`}
          </button>
        </div>
      </div>
    </div>
  );
}
