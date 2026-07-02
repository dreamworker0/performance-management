/**
 * 실적 일괄 업로드 모달 (Excel)
 *
 * 3가지 실적 유형을 엑셀(.xlsx)로 일괄 등록한다.
 *   - 개별(INDIVIDUAL)   : 이용자번호 또는 이름으로 식별
 *   - 인원·건수(AGGREGATE): 무료남·무료여·유료남·유료여 4칸
 *   - 단체(PARTNER)      : 단체명 + 참여인원
 *
 * UI는 이용자 일괄 업로드와 동일한 3단계 (템플릿 다운로드 → 정보 추가 → 파일 업로드).
 * 유형별로 컬럼 구성과 템플릿 파일이 다르다.
 */
import { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
// xlsx는 사용 시점에 동적 import한다(초기 번들에서 제외 — excelExport.ts 패턴).
import {
  createBulkAggregate,
  createBulkIndividual,
  createBulkPartner,
  type BulkAggregateRow,
  type BulkIndividualRow,
  type BulkPartnerRow,
} from '../../lib/api/performance';
import type { CategoryNode } from '../../types/category';

type UploadType = 'INDIVIDUAL' | 'AGGREGATE' | 'PARTNER';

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
  // INDIVIDUAL
  clientNumber?: string;
  clientName?: string;
  clientBirthDate?: string;
  isPaid?: boolean | null;
  // AGGREGATE
  freeMale?: number;
  freeFemale?: number;
  paidMale?: number;
  paidFemale?: number;
  // PARTNER
  partnerName?: string;
  headCount?: number;
  // 공통
  note: string;
  error: string | null;
}

const TYPE_META: Record<UploadType, { label: string; sub: string; headers: string[]; sample: (sampleLeafName: string, today: string) => Array<string | number>; }> = {
  INDIVIDUAL: {
    label: '개별',
    sub: '이용자 1명씩 등록. 이용자번호 또는 이름으로 식별합니다.',
    headers: ['세부사업명', '날짜', '회차', '이용자번호', '이름', '생년월일', '유료여부', '메모'],
    sample: (sampleLeafName, today) => [sampleLeafName, today, 1, '', '홍길동', '1950-03-15', '무료', '예시 메모 (필수 아님)'],
  },
  AGGREGATE: {
    label: '인원·건수',
    sub: '후원·홍보·캠페인 등 대상자 식별이 없는 집계형 실적.',
    headers: ['세부사업명', '날짜', '회차', '무료남', '무료여', '유료남', '유료여', '메모'],
    sample: (sampleLeafName, today) => [sampleLeafName, today, 1, 5, 3, 0, 0, '예시 메모 (필수 아님)'],
  },
  PARTNER: {
    label: '단체',
    sub: '단체 협력 실적. 단체는 단체 관리에 미리 등록되어 있어야 합니다.',
    headers: ['세부사업명', '날짜', '회차', '단체명', '참여인원', '유료여부', '메모'],
    sample: (sampleLeafName, today) => [sampleLeafName, today, 1, '나눔의집', 10, '무료', '예시 메모 (필수 아님)'],
  },
};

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

// "유료"/"무료"/"O"/"X"/공란 등을 boolean|null로 정규화
function normalizePaid(raw: unknown): boolean | null {
  const v = String(raw ?? '').trim().toLowerCase();
  if (!v) return null;
  if (['유료', 'paid', 'true', 'o', 'y', 'yes', '1'].includes(v)) return true;
  if (['무료', 'free', 'false', 'x', 'n', 'no', '0'].includes(v)) return false;
  return null;
}

export default function RecordBulkUploadModal({ open, onClose, categories, onCompleted }: Props) {
  const [uploadType, setUploadType] = useState<UploadType>('INDIVIDUAL');
  const [rows, setRows] = useState<ParsedRow[]>([]);
  const [fileName, setFileName] = useState('');
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);

  const leaves = useMemo(
    () => categories.filter((c) => c.isLeaf && c.isActive),
    [categories],
  );

  // 세부사업명(leaf name) → categoryId. 같은 (org, fiscalYear) 안에서 leaf name은 unique.
  // 만일 templates 컬럼 데이터 중 같은 이름이 여러 회계연도에 걸쳐 있다면 첫 매칭만 사용.
  const nameToCategoryId = useMemo(() => {
    const map = new Map<string, string>();
    leaves.forEach((c) => {
      const key = c.name.trim();
      if (!map.has(key)) map.set(key, c.id);
    });
    return map;
  }, [leaves]);

  function reset() {
    setRows([]);
    setFileName('');
  }

  function close() {
    if (saving) return;
    reset();
    onClose();
  }

  function switchType(t: UploadType) {
    if (saving || parsing) return;
    if (t === uploadType) return;
    setUploadType(t);
    reset();
  }

  async function downloadTemplate() {
    const meta = TYPE_META[uploadType];
    const sample = leaves[0]?.name ?? '세부사업명-예시';
    const data: Array<Array<string | number>> = [
      meta.headers,
      meta.sample(sample, todayStr()),
    ];
    const XLSX = await import('xlsx');
    const ws = XLSX.utils.aoa_to_sheet(data);
    ws['!cols'] = meta.headers.map((h) => ({ wch: Math.max(10, h.length * 2) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '실적');
    XLSX.writeFile(wb, `실적_${meta.label}_일괄업로드_${todayStr()}.xlsx`);
  }

  function parseRow(type: UploadType, rowIndex: number, r: Record<string, unknown>): ParsedRow {
    const rawName = String(r['세부사업명'] ?? '').trim();
    const date = normalizeDate(String(r['날짜'] ?? ''));
    const session = Math.max(1, toInt(r['회차'], 1));
    const note = String(r['메모'] ?? '').trim();
    const categoryId = nameToCategoryId.get(rawName) ?? null;

    const base: ParsedRow = {
      rowIndex,
      rawPath: rawName,
      categoryId,
      date,
      session,
      note,
      error: null,
    };

    if (!rawName) { base.error = '세부사업명이 비어 있습니다.'; return base; }
    if (!categoryId) { base.error = `세부사업명을 찾을 수 없습니다: "${rawName}"`; return base; }
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) { base.error = '날짜 형식이 올바르지 않습니다 (YYYY-MM-DD).'; return base; }

    if (type === 'INDIVIDUAL') {
      base.clientNumber = String(r['이용자번호'] ?? '').trim() || undefined;
      base.clientName = String(r['이름'] ?? '').trim() || undefined;
      base.clientBirthDate = normalizeDate(String(r['생년월일'] ?? '')) || undefined;
      base.isPaid = normalizePaid(r['유료여부']);
      if (!base.clientNumber && !base.clientName) {
        base.error = '이용자번호 또는 이름 중 하나는 필요합니다.';
      }
    } else if (type === 'AGGREGATE') {
      base.freeMale = toInt(r['무료남']);
      base.freeFemale = toInt(r['무료여']);
      base.paidMale = toInt(r['유료남']);
      base.paidFemale = toInt(r['유료여']);
      const sum = base.freeMale + base.freeFemale + base.paidMale + base.paidFemale;
      if (sum === 0 && !note) {
        base.error = '인원(4칸) 또는 메모는 최소 하나 필요합니다.';
      }
    } else if (type === 'PARTNER') {
      base.partnerName = String(r['단체명'] ?? '').trim() || undefined;
      base.headCount = toInt(r['참여인원']);
      base.isPaid = normalizePaid(r['유료여부']);
      if (!base.partnerName) base.error = '단체명이 비어 있습니다.';
      else if (!base.headCount || base.headCount < 1) base.error = '참여인원은 1명 이상이어야 합니다.';
    }
    return base;
  }

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ''; // 같은 파일 재선택 허용
    if (!file) return;
    setParsing(true);
    setFileName(file.name);
    try {
      const buf = await file.arrayBuffer();
      const XLSX = await import('xlsx');
      const wb = XLSX.read(buf, { type: 'array', cellDates: true });
      const ws = wb.Sheets[wb.SheetNames[0] ?? ''];
      if (!ws) throw new Error('시트를 찾을 수 없습니다.');
      const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '', raw: false });

      const parsed: ParsedRow[] = [];
      json.forEach((row, idx) => {
        const rawName = String(row['세부사업명'] ?? '').trim();
        if (!rawName) return; // 완전 빈 행은 건너뜀
        parsed.push(parseRow(uploadType, idx + 2, row));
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
      let added = 0;
      if (uploadType === 'AGGREGATE') {
        const payload: BulkAggregateRow[] = rows.map((r) => ({
          categoryId: r.categoryId as string,
          date: r.date,
          session: r.session,
          freeMaleCount: r.freeMale ?? 0,
          freeFemaleCount: r.freeFemale ?? 0,
          paidMaleCount: r.paidMale ?? 0,
          paidFemaleCount: r.paidFemale ?? 0,
          note: r.note || null,
        }));
        const res = await createBulkAggregate(payload);
        added = res.added;
      } else if (uploadType === 'INDIVIDUAL') {
        const payload: BulkIndividualRow[] = rows.map((r) => ({
          categoryId: r.categoryId as string,
          date: r.date,
          session: r.session,
          clientNumber: r.clientNumber,
          clientName: r.clientName,
          clientBirthDate: r.clientBirthDate,
          isPaid: r.isPaid ?? null,
          note: r.note || null,
        }));
        const res = await createBulkIndividual(payload);
        added = res.added;
      } else {
        const payload: BulkPartnerRow[] = rows.map((r) => ({
          categoryId: r.categoryId as string,
          date: r.date,
          session: r.session,
          partnerName: r.partnerName as string,
          headCount: r.headCount as number,
          isPaid: r.isPaid ?? null,
          note: r.note || null,
        }));
        const res = await createBulkPartner(payload);
        added = res.added;
      }
      toast.success(`${added}건 등록되었습니다.`);
      onCompleted?.(added);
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

  const meta = TYPE_META[uploadType];

  return (
    <div
      className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
      onClick={() => { if (!parsing && !saving) close(); }}
    >
      <div
        className={`bg-white dark:bg-surface-900 rounded-lg shadow-xl w-full ${rows.length > 0 ? 'max-w-4xl' : 'max-w-2xl'} max-h-[90vh] overflow-hidden flex flex-col`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 헤더 */}
        <div className="flex items-center justify-between px-5 py-3 bg-primary-600 text-white">
          <h2 className="text-base font-semibold flex items-center gap-2">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            실적 일괄 업로드
            <span className="text-xs font-normal opacity-80">· {meta.label}</span>
          </h2>
          <button
            onClick={close}
            disabled={parsing || saving}
            className="hover:bg-white/10 rounded p-1"
            aria-label="닫기"
          >
            ×
          </button>
        </div>

        <div className="overflow-y-auto p-5 space-y-5">
          {/* 유형 선택 */}
          <div className="flex flex-wrap gap-2">
            {(Object.keys(TYPE_META) as UploadType[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => switchType(t)}
                disabled={parsing || saving}
                className={`px-3 py-1.5 text-sm rounded border transition-colors ${
                  uploadType === t
                    ? 'bg-primary-600 border-primary-600 text-white'
                    : 'bg-white dark:bg-surface-800 border-surface-300 dark:border-surface-600 text-surface-700 dark:text-surface-300 hover:border-primary-400'
                } disabled:opacity-50 disabled:cursor-not-allowed`}
              >
                {TYPE_META[t].label}
              </button>
            ))}
          </div>
          <p className="text-xs text-surface-500 -mt-3">{meta.sub}</p>

          {/* 1. 템플릿 다운로드 */}
          <div className="flex gap-3">
            <span className="shrink-0 w-6 h-6 rounded-full bg-primary-600 text-white text-xs font-semibold flex items-center justify-center">1</span>
            <div className="flex-1 space-y-2">
              <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">
                {meta.label} 템플릿 다운로드
              </p>
              <p className="text-xs text-surface-500">
                유형마다 컬럼 구성이 다릅니다. 다른 유형으로 바꾸면 템플릿도 새로 받으세요.
              </p>
              <button
                onClick={downloadTemplate}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-primary-600 hover:bg-primary-700 text-white text-xs font-medium rounded"
              >
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V3" />
                </svg>
                빈 틀 다운로드
              </button>
            </div>
          </div>

          <div className="border-t border-surface-200 dark:border-surface-700" />

          {/* 2. 정보 추가 가이드 */}
          <div className="flex gap-3">
            <span className="shrink-0 w-6 h-6 rounded-full bg-primary-600 text-white text-xs font-semibold flex items-center justify-center">2</span>
            <div className="flex-1 space-y-2">
              <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">엑셀에 실적 입력</p>
              <div className="overflow-x-auto border border-surface-200 dark:border-surface-700 rounded">
                <table className="w-full text-xs">
                  <thead className="bg-surface-50 dark:bg-surface-800/50 text-surface-600 dark:text-surface-400">
                    <tr>
                      {meta.headers.map((h) => (
                        <th key={h} className="px-2 py-1.5 text-left font-medium whitespace-nowrap">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="text-surface-700 dark:text-surface-300">
                    <tr>
                      {meta.sample(leaves[0]?.name ?? '세부사업명-예시', todayStr()).map((v, i) => (
                        <td key={i} className="px-2 py-1.5 whitespace-nowrap">{v}</td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-surface-500">
                <strong>세부사업명</strong>은 사업 관리의 가장 아래 단계(leaf) 이름을 그대로 입력해야 합니다 (예: <code className="px-1 rounded bg-surface-100 dark:bg-surface-800">{leaves[0]?.name ?? '방화2동사례관리-점검'}</code>).
              </p>
              {uploadType === 'INDIVIDUAL' && (
                <p className="text-xs text-surface-500">
                  <strong>이용자번호</strong>가 있으면 그것만으로 식별됩니다. 없을 때는 <strong>이름</strong>만 입력해도 되지만, 동명이인이 있으면 <strong>생년월일</strong>(YYYY-MM-DD)까지 채워야 식별됩니다. 유료여부는 <code className="px-1 rounded bg-surface-100 dark:bg-surface-800">유료</code>·<code className="px-1 rounded bg-surface-100 dark:bg-surface-800">무료</code>·공란(무관).
                </p>
              )}
              {uploadType === 'AGGREGATE' && (
                <p className="text-xs text-surface-500">
                  4칸(무료남·무료여·유료남·유료여) 중 최소 1개에 0 이상 숫자를 넣거나, 메모만 채워도 행 1건으로 등록됩니다.
                </p>
              )}
              {uploadType === 'PARTNER' && (
                <p className="text-xs text-surface-500">
                  <strong>단체명</strong>은 단체 관리에 등록된 이름과 정확히 일치해야 합니다. 미등록 단체는 단체 관리에서 먼저 추가하세요.
                </p>
              )}
            </div>
          </div>

          <div className="border-t border-surface-200 dark:border-surface-700" />

          {/* 3. 파일 업로드 */}
          <div className="flex gap-3">
            <span className="shrink-0 w-6 h-6 rounded-full bg-primary-600 text-white text-xs font-semibold flex items-center justify-center">3</span>
            <div className="flex-1 space-y-2">
              <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">엑셀 파일 업로드</p>
              <label
                className={`block border-2 border-dashed rounded-lg p-6 text-center cursor-pointer transition-colors ${
                  parsing || saving
                    ? 'border-surface-300 dark:border-surface-700 opacity-50 cursor-not-allowed'
                    : 'border-surface-300 dark:border-surface-600 hover:border-primary-500 hover:bg-primary-50/30 dark:hover:bg-primary-900/10'
                }`}
              >
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  disabled={parsing || saving}
                  onChange={handleFile}
                  className="hidden"
                />
                <svg className="w-8 h-8 mx-auto text-surface-400 mb-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5-5m0 0l5 5m-5-5v12" />
                </svg>
                <p className="text-sm font-medium text-surface-700 dark:text-surface-300">
                  {parsing ? '미리보기 준비 중...' : '파일 첨부하기'}
                </p>
                <p className="text-xs text-surface-500 mt-1">
                  .xlsx 또는 .xls 파일을 클릭하여 선택하세요
                  {fileName && <span className="block mt-1 text-surface-700 dark:text-surface-300">{fileName} · {rows.length}행</span>}
                </p>
              </label>
            </div>
          </div>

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
              <div className="max-h-72 overflow-auto">
                <table className="w-full text-xs">
                  <thead className="bg-surface-50 dark:bg-surface-800/50 sticky top-0">
                    <tr className="text-left text-surface-600 dark:text-surface-400">
                      <th className="px-2 py-1.5 font-medium">행</th>
                      <th className="px-2 py-1.5 font-medium">세부사업명</th>
                      <th className="px-2 py-1.5 font-medium">날짜</th>
                      <th className="px-2 py-1.5 font-medium">회차</th>
                      {uploadType === 'INDIVIDUAL' && (<>
                        <th className="px-2 py-1.5 font-medium">이용자</th>
                        <th className="px-2 py-1.5 font-medium">유료</th>
                      </>)}
                      {uploadType === 'AGGREGATE' && (<>
                        <th className="px-2 py-1.5 font-medium text-right">무료남</th>
                        <th className="px-2 py-1.5 font-medium text-right">무료여</th>
                        <th className="px-2 py-1.5 font-medium text-right">유료남</th>
                        <th className="px-2 py-1.5 font-medium text-right">유료여</th>
                      </>)}
                      {uploadType === 'PARTNER' && (<>
                        <th className="px-2 py-1.5 font-medium">단체명</th>
                        <th className="px-2 py-1.5 font-medium text-right">인원</th>
                        <th className="px-2 py-1.5 font-medium">유료</th>
                      </>)}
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
                        <td className="px-2 py-1.5 text-surface-700 dark:text-surface-300 truncate max-w-[180px]">{r.rawPath}</td>
                        <td className="px-2 py-1.5 text-surface-700 dark:text-surface-300">{r.date}</td>
                        <td className="px-2 py-1.5 text-surface-700 dark:text-surface-300">{r.session}</td>
                        {uploadType === 'INDIVIDUAL' && (<>
                          <td className="px-2 py-1.5 text-surface-700 dark:text-surface-300 truncate max-w-[140px]">
                            {r.clientNumber ? <span className="font-mono">{r.clientNumber}</span> : null}
                            {r.clientNumber && r.clientName ? ' · ' : null}
                            {r.clientName}
                            {r.clientBirthDate && <span className="text-surface-400"> ({r.clientBirthDate})</span>}
                          </td>
                          <td className="px-2 py-1.5 text-surface-700 dark:text-surface-300">
                            {r.isPaid === true ? '유료' : r.isPaid === false ? '무료' : '-'}
                          </td>
                        </>)}
                        {uploadType === 'AGGREGATE' && (<>
                          <td className="px-2 py-1.5 text-right text-surface-700 dark:text-surface-300">{r.freeMale}</td>
                          <td className="px-2 py-1.5 text-right text-surface-700 dark:text-surface-300">{r.freeFemale}</td>
                          <td className="px-2 py-1.5 text-right text-surface-700 dark:text-surface-300">{r.paidMale}</td>
                          <td className="px-2 py-1.5 text-right text-surface-700 dark:text-surface-300">{r.paidFemale}</td>
                        </>)}
                        {uploadType === 'PARTNER' && (<>
                          <td className="px-2 py-1.5 text-surface-700 dark:text-surface-300 truncate max-w-[140px]">{r.partnerName}</td>
                          <td className="px-2 py-1.5 text-right text-surface-700 dark:text-surface-300">{r.headCount}</td>
                          <td className="px-2 py-1.5 text-surface-700 dark:text-surface-300">
                            {r.isPaid === true ? '유료' : r.isPaid === false ? '무료' : '-'}
                          </td>
                        </>)}
                        <td className="px-2 py-1.5 text-surface-500 truncate max-w-[160px]">{r.note}</td>
                        <td className="px-2 py-1.5">
                          {r.error ? (
                            <span className="text-rose-600 dark:text-rose-400" title={r.error}>오류</span>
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
