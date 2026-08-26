/**
 * 실적 일괄 등록 모달 (인라인 표 입력)
 *
 * 이용자 일괄 등록(ClientBulkRegisterModal)과 동일한 UX. 차이점은:
 *   - 상단에 개별 / 인원·건수 / 단체 유형 토글이 있고, 유형에 따라 표 컬럼이 달라진다.
 *   - 세부사업명은 leaf 카테고리(현재 회계연도 활성 leaf) 드롭다운에서 선택.
 *   - 같은 백엔드 bulk 엔드포인트(/bulk-individual, /bulk-aggregate, /bulk-partner)로 전송.
 *
 * 행 1건당 한 실적이며, 세부사업명이 비어 있으면 저장 대상에서 자동 제외.
 */
import { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import RecordBulkSkippedNotice from './RecordBulkSkippedNotice';
import {
  createBulkAggregate,
  createBulkIndividual,
  createBulkPartner,
  type BulkSkippedRow,
  type BulkAggregateRow,
  type BulkIndividualRow,
  type BulkPartnerRow,
} from '../../lib/api/performance';
import type { CategoryNode } from '../../types/category';

type UploadType = 'INDIVIDUAL' | 'AGGREGATE' | 'PARTNER';

const DEFAULT_ROW_COUNT = 15;

interface Row {
  id: string;
  categoryName: string; // leaf name
  date: string; // YYYY-MM-DD
  session: string; // 텍스트 보관 후 제출 시 number 변환
  // INDIVIDUAL
  clientNumber: string;
  clientName: string;
  clientBirthDate: string;
  isPaid: '' | 'paid' | 'free';
  // AGGREGATE
  freeMale: string;
  freeFemale: string;
  paidMale: string;
  paidFemale: string;
  // PARTNER
  partnerName: string;
  headCount: string;
  // 공통
  note: string;
}

function makeEmptyRow(): Row {
  return {
    id: `row-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    categoryName: '',
    date: '',
    session: '1',
    clientNumber: '',
    clientName: '',
    clientBirthDate: '',
    isPaid: '',
    freeMale: '',
    freeFemale: '',
    paidMale: '',
    paidFemale: '',
    partnerName: '',
    headCount: '',
    note: '',
  };
}

function makeRows(count: number): Row[] {
  return Array.from({ length: count }, () => makeEmptyRow());
}

function normalizeDate(raw: string): string {
  const v = raw.trim();
  if (!v) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  if (/^\d{8}$/.test(v)) return `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`;
  const cleaned = v.replace(/[./]/g, '-').replace(/\s+/g, '');
  const m = cleaned.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return `${m[1]}-${m[2]!.padStart(2, '0')}-${m[3]!.padStart(2, '0')}`;
  return v;
}

function normalizePaid(raw: string): '' | 'paid' | 'free' {
  const v = raw.trim().toLowerCase();
  if (!v) return '';
  if (['유료', 'paid', 'true', 'o', 'y', 'yes', '1'].includes(v)) return 'paid';
  if (['무료', 'free', 'false', 'x', 'n', 'no', '0'].includes(v)) return 'free';
  return '';
}

function toInt(raw: string): number {
  if (!raw.trim()) return 0;
  const n = Number(raw.trim().replace(/,/g, ''));
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.floor(n));
}

interface Props {
  open: boolean;
  onClose: () => void;
  categories: CategoryNode[];
  onCompleted?: (added: number) => void;
}

const TYPE_TABS: Array<{ key: UploadType; label: string }> = [
  { key: 'INDIVIDUAL', label: '개별' },
  { key: 'AGGREGATE', label: '인원·건수' },
  { key: 'PARTNER', label: '단체' },
];

export default function RecordBulkRegisterModal({ open, onClose, categories, onCompleted }: Props) {
  const [uploadType, setUploadType] = useState<UploadType>('INDIVIDUAL');
  const [rows, setRows] = useState<Row[]>(() => makeRows(DEFAULT_ROW_COUNT));
  const [saving, setSaving] = useState(false);
  // 중복으로 빠진 행이 있으면 모달을 닫지 않고 여기에 보여준다.
  const [skipResult, setSkipResult] = useState<
    { added: number; requested: number; skipped: BulkSkippedRow[] } | null
  >(null);

  const leaves = useMemo(
    () => categories.filter((c) => c.isLeaf && c.isActive).sort((a, b) => a.name.localeCompare(b.name, 'ko')),
    [categories],
  );

  const nameToCategoryId = useMemo(() => {
    const m = new Map<string, string>();
    leaves.forEach((c) => { if (!m.has(c.name)) m.set(c.name, c.id); });
    return m;
  }, [leaves]);

  // 행이 "유효"한지 — categoryName만 채워져 있으면 저장 후보
  const validCount = useMemo(() => rows.filter((r) => r.categoryName.trim() && r.date.trim()).length, [rows]);

  if (!open) return null;

  function updateCell<K extends keyof Row>(rowId: string, key: K, value: Row[K]) {
    setRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, [key]: value } : r)));
  }

  function deleteRow(rowId: string) {
    setRows((prev) => (prev.length <= 1 ? [makeEmptyRow()] : prev.filter((r) => r.id !== rowId)));
  }

  function addRows(count = 5) {
    setRows((prev) => [...prev, ...makeRows(count)]);
  }

  function switchType(t: UploadType) {
    if (saving || t === uploadType) return;
    setUploadType(t);
  }

  function close() {
    if (saving) return;
    setRows(makeRows(DEFAULT_ROW_COUNT));
    setUploadType('INDIVIDUAL');
    setSkipResult(null);
    onClose();
  }

  async function handleSubmit() {
    const candidates = rows.filter((r) => r.categoryName.trim() && r.date.trim());
    if (candidates.length === 0) {
      toast.error('세부사업명과 날짜는 모든 행에 필요합니다.');
      return;
    }

    // 사전 검증 (categoryName 매칭, 유형별 필수)
    const errors: string[] = [];
    candidates.forEach((r, i) => {
      const rowNo = i + 1;
      if (!nameToCategoryId.has(r.categoryName.trim())) {
        errors.push(`${rowNo}행: 세부사업명 "${r.categoryName}"을 찾을 수 없습니다.`);
        return;
      }
      const date = normalizeDate(r.date);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        errors.push(`${rowNo}행: 날짜 형식이 올바르지 않습니다.`);
        return;
      }
      if (uploadType === 'INDIVIDUAL') {
        if (!r.clientNumber.trim() && !r.clientName.trim()) {
          errors.push(`${rowNo}행: 이용자번호 또는 이름 중 하나는 필요합니다.`);
        }
      } else if (uploadType === 'PARTNER') {
        if (!r.partnerName.trim()) errors.push(`${rowNo}행: 단체명이 비어 있습니다.`);
        else if (toInt(r.headCount) < 1) errors.push(`${rowNo}행: 참여인원은 1명 이상이어야 합니다.`);
      } else {
        const sum = toInt(r.freeMale) + toInt(r.freeFemale) + toInt(r.paidMale) + toInt(r.paidFemale);
        if (sum === 0 && !r.note.trim()) {
          errors.push(`${rowNo}행: 인원(4칸) 또는 메모는 최소 하나 필요합니다.`);
        }
      }
    });
    if (errors.length > 0) {
      toast.error(errors[0]!);
      return;
    }

    setSaving(true);
    setSkipResult(null);
    try {
      let added = 0;
      let skipped: BulkSkippedRow[] = [];
      if (uploadType === 'INDIVIDUAL') {
        const payload: BulkIndividualRow[] = candidates.map((r) => ({
          categoryId: nameToCategoryId.get(r.categoryName.trim())!,
          date: normalizeDate(r.date),
          session: Math.max(1, toInt(r.session) || 1),
          clientNumber: r.clientNumber.trim() || undefined,
          clientName: r.clientName.trim() || undefined,
          clientBirthDate: normalizeDate(r.clientBirthDate) || undefined,
          isPaid: r.isPaid === 'paid' ? true : r.isPaid === 'free' ? false : null,
          note: r.note.trim() || null,
        }));
        const res = await createBulkIndividual(payload);
        added = res.added;
        skipped = res.skipped ?? [];
      } else if (uploadType === 'AGGREGATE') {
        const payload: BulkAggregateRow[] = candidates.map((r) => ({
          categoryId: nameToCategoryId.get(r.categoryName.trim())!,
          date: normalizeDate(r.date),
          session: Math.max(1, toInt(r.session) || 1),
          freeMaleCount: toInt(r.freeMale),
          freeFemaleCount: toInt(r.freeFemale),
          paidMaleCount: toInt(r.paidMale),
          paidFemaleCount: toInt(r.paidFemale),
          note: r.note.trim() || null,
        }));
        const res = await createBulkAggregate(payload);
        added = res.added;
      } else {
        const payload: BulkPartnerRow[] = candidates.map((r) => ({
          categoryId: nameToCategoryId.get(r.categoryName.trim())!,
          date: normalizeDate(r.date),
          session: Math.max(1, toInt(r.session) || 1),
          partnerName: r.partnerName.trim(),
          headCount: toInt(r.headCount),
          isPaid: r.isPaid === 'paid' ? true : r.isPaid === 'free' ? false : null,
          note: r.note.trim() || null,
        }));
        const res = await createBulkPartner(payload);
        added = res.added;
        skipped = res.skipped ?? [];
      }
      onCompleted?.(added);
      if (skipped.length > 0) {
        // 무엇이 빠졌는지 읽을 시간을 준다 — 토스트로 흘려보내면 그대로 놓친다.
        toast.success(`${added}건 등록 · ${skipped.length}건 중복 제외`);
        setSkipResult({ added, requested: candidates.length, skipped });
        setRows(makeRows(DEFAULT_ROW_COUNT));
        return;
      }
      toast.success(`${added}건 일괄 등록 완료`);
      setRows(makeRows(DEFAULT_ROW_COUNT));
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '일괄 등록에 실패했습니다.';
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  }

  // 엑셀 셀에서 Ctrl+V 시 다중 셀 자동 분배 — 컬럼 순서는 유형별로 다름
  const COLUMN_ORDER_BY_TYPE: Record<UploadType, Array<keyof Row>> = {
    INDIVIDUAL: ['categoryName', 'date', 'session', 'clientNumber', 'clientName', 'clientBirthDate', 'isPaid', 'note'],
    AGGREGATE: ['categoryName', 'date', 'session', 'freeMale', 'freeFemale', 'paidMale', 'paidFemale', 'note'],
    PARTNER: ['categoryName', 'date', 'session', 'partnerName', 'headCount', 'isPaid', 'note'],
  };

  function handlePaste(
    e: React.ClipboardEvent<HTMLInputElement | HTMLSelectElement>,
    rowIndex: number,
    colKey: keyof Row,
  ) {
    const text = e.clipboardData.getData('text');
    if (!text || (!text.includes('\t') && !text.includes('\n'))) return;
    e.preventDefault();
    const rawLines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    const lines = rawLines[rawLines.length - 1] === '' ? rawLines.slice(0, -1) : rawLines;
    const delimiter = text.includes('\t') ? '\t' : ',';
    const grid = lines.map((line) => line.split(delimiter));
    const order = COLUMN_ORDER_BY_TYPE[uploadType];
    const startColIdx = order.indexOf(colKey);
    if (startColIdx < 0) return;

    setRows((prev) => {
      const needed = rowIndex + grid.length;
      const extended = prev.length < needed ? [...prev, ...makeRows(needed - prev.length)] : [...prev];
      grid.forEach((cells, rOff) => {
        const tRow = rowIndex + rOff;
        cells.forEach((rawCell, cOff) => {
          const cIdx = startColIdx + cOff;
          if (cIdx >= order.length) return;
          const targetCol = order[cIdx]!;
          const cell = rawCell.trim();
          let value: string = cell;
          if (targetCol === 'date' || targetCol === 'clientBirthDate') value = normalizeDate(cell);
          else if (targetCol === 'isPaid') value = normalizePaid(cell);
          extended[tRow] = { ...extended[tRow]!, [targetCol]: value };
        });
      });
      return extended;
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40" onClick={close}>
      <div
        className="bg-white dark:bg-surface-900 rounded-lg w-full max-w-7xl max-h-[92vh] flex flex-col border border-surface-200 dark:border-surface-700"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 헤더 */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-surface-200 dark:border-surface-700">
          <h2 className="text-base font-semibold text-surface-900 dark:text-surface-100 flex items-center gap-1.5">
            <svg className="w-5 h-5 text-primary-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            실적 일괄 등록
            <span className="text-xs font-normal text-surface-500">· 엑셀 붙여넣기 지원</span>
          </h2>
          <button
            type="button"
            onClick={close}
            className="p-1.5 rounded text-surface-400 hover:text-surface-600 hover:bg-surface-100 dark:hover:text-surface-300 dark:hover:bg-surface-800"
            aria-label="닫기"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* 중복으로 빠진 행 — 등록 직후 한 번 보여주고, 확인하면 닫는다 */}
        {skipResult && (
          <div className="px-5 pt-4">
            <RecordBulkSkippedNotice
              added={skipResult.added}
              requested={skipResult.requested}
              skipped={skipResult.skipped}
              onClose={close}
            />
          </div>
        )}

        {/* 유형 선택 + 가이드 */}
        <div className="px-5 pt-4 space-y-3">
          <div className="flex flex-wrap gap-2">
            {TYPE_TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => switchType(t.key)}
                disabled={saving}
                className={`px-3 py-1.5 text-sm rounded border transition-colors ${
                  uploadType === t.key
                    ? 'bg-primary-600 border-primary-600 text-white'
                    : 'bg-white dark:bg-surface-800 border-surface-300 dark:border-surface-600 text-surface-700 dark:text-surface-300 hover:border-primary-400'
                } disabled:opacity-50`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="border border-primary-200 dark:border-primary-900/50 bg-primary-50/60 dark:bg-primary-950/20 rounded-md px-4 py-3 text-xs text-surface-700 dark:text-surface-300 space-y-1.5">
            <p className="flex items-center gap-1.5 font-semibold text-surface-900 dark:text-surface-100">
              <svg className="w-4 h-4 text-primary-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              엑셀 복사/붙여넣기 가이드
            </p>
            <p>1. 표의 첫 칸을 클릭한 뒤 <strong>Ctrl + V</strong>로 여러 행을 한 번에 채울 수 있습니다.</p>
            <p>2. <strong>세부사업명</strong>과 <strong>날짜</strong>가 채워진 행만 저장됩니다. 세부사업명은 사업 관리에 등록된 leaf 이름과 정확히 일치해야 합니다.</p>
            {uploadType === 'INDIVIDUAL' && (
              <p>3. 이용자번호가 있으면 그것만으로 식별합니다. 없으면 이름(+ 동명이인일 때 생년월일)로 매칭합니다.</p>
            )}
            {uploadType === 'PARTNER' && (
              <p>3. 단체명은 단체 관리에 등록된 이름과 정확히 일치해야 합니다.</p>
            )}
            {uploadType === 'AGGREGATE' && (
              <p>3. 무료/유료 × 남/여 4칸 중 최소 하나에 0 이상 숫자를 입력하거나, 메모만 채워도 1건으로 저장됩니다.</p>
            )}
          </div>
        </div>

        {/* 표 */}
        <div className="flex-1 overflow-auto px-5 mt-3">
          <table className="w-full text-sm border-collapse">
            <thead className="sticky top-0 bg-surface-50 dark:bg-surface-800/80 backdrop-blur z-10">
              <tr className="border-b border-surface-200 dark:border-surface-700 text-xs font-medium text-surface-500 dark:text-surface-400">
                <th className="text-left px-2 py-2 w-10">No</th>
                <th className="text-left px-2 py-2">세부사업명 <span className="text-red-500">*</span></th>
                <th className="text-left px-2 py-2 w-36">날짜 <span className="text-red-500">*</span></th>
                <th className="text-left px-2 py-2 w-16">회차</th>
                {uploadType === 'INDIVIDUAL' && (<>
                  <th className="text-left px-2 py-2 w-28">이용자번호</th>
                  <th className="text-left px-2 py-2 w-28">이름</th>
                  <th className="text-left px-2 py-2 w-36">생년월일</th>
                  <th className="text-left px-2 py-2 w-24">유료/무료</th>
                </>)}
                {uploadType === 'AGGREGATE' && (<>
                  <th className="text-right px-2 py-2 w-20">무료남</th>
                  <th className="text-right px-2 py-2 w-20">무료여</th>
                  <th className="text-right px-2 py-2 w-20">유료남</th>
                  <th className="text-right px-2 py-2 w-20">유료여</th>
                </>)}
                {uploadType === 'PARTNER' && (<>
                  <th className="text-left px-2 py-2 w-44">단체명</th>
                  <th className="text-right px-2 py-2 w-20">참여인원</th>
                  <th className="text-left px-2 py-2 w-24">유료/무료</th>
                </>)}
                <th className="text-left px-2 py-2">메모</th>
                <th className="text-center px-2 py-2 w-10"> </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, idx) => (
                <tr key={row.id} className="border-b border-surface-100 dark:border-surface-800">
                  <td className="px-2 py-1.5 text-xs text-surface-500 dark:text-surface-400 tabular-nums">{idx + 1}</td>
                  <td className="px-1 py-1">
                    <input
                      type="text"
                      list="record-bulk-leaf-options"
                      value={row.categoryName}
                      onChange={(e) => updateCell(row.id, 'categoryName', e.target.value)}
                      onPaste={(e) => handlePaste(e, idx, 'categoryName')}
                      placeholder="세부사업명"
                      className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500"
                    />
                  </td>
                  <td className="px-1 py-1">
                    <input
                      type="date"
                      value={row.date}
                      onChange={(e) => updateCell(row.id, 'date', e.target.value)}
                      onPaste={(e) => handlePaste(e, idx, 'date')}
                      className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500"
                    />
                  </td>
                  <td className="px-1 py-1">
                    <input
                      type="number"
                      min={1}
                      value={row.session}
                      onChange={(e) => updateCell(row.id, 'session', e.target.value)}
                      className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500"
                    />
                  </td>
                  {uploadType === 'INDIVIDUAL' && (<>
                    <td className="px-1 py-1">
                      <input type="text" value={row.clientNumber}
                        onChange={(e) => updateCell(row.id, 'clientNumber', e.target.value)}
                        onPaste={(e) => handlePaste(e, idx, 'clientNumber')}
                        placeholder="번호"
                        className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500"
                      />
                    </td>
                    <td className="px-1 py-1">
                      <input type="text" value={row.clientName}
                        onChange={(e) => updateCell(row.id, 'clientName', e.target.value)}
                        onPaste={(e) => handlePaste(e, idx, 'clientName')}
                        placeholder="이름"
                        className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500"
                      />
                    </td>
                    <td className="px-1 py-1">
                      <input type="date" value={row.clientBirthDate}
                        onChange={(e) => updateCell(row.id, 'clientBirthDate', e.target.value)}
                        onPaste={(e) => handlePaste(e, idx, 'clientBirthDate')}
                        className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500"
                      />
                    </td>
                    <td className="px-1 py-1">
                      <select value={row.isPaid}
                        onChange={(e) => updateCell(row.id, 'isPaid', e.target.value as Row['isPaid'])}
                        onPaste={(e) => handlePaste(e, idx, 'isPaid')}
                        className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500"
                      >
                        <option value="">—</option>
                        <option value="paid">유료</option>
                        <option value="free">무료</option>
                      </select>
                    </td>
                  </>)}
                  {uploadType === 'AGGREGATE' && (<>
                    {(['freeMale', 'freeFemale', 'paidMale', 'paidFemale'] as const).map((k) => (
                      <td key={k} className="px-1 py-1">
                        <input type="number" min={0} value={row[k]}
                          onChange={(e) => updateCell(row.id, k, e.target.value)}
                          onPaste={(e) => handlePaste(e, idx, k)}
                          className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500 text-right"
                        />
                      </td>
                    ))}
                  </>)}
                  {uploadType === 'PARTNER' && (<>
                    <td className="px-1 py-1">
                      <input type="text" value={row.partnerName}
                        onChange={(e) => updateCell(row.id, 'partnerName', e.target.value)}
                        onPaste={(e) => handlePaste(e, idx, 'partnerName')}
                        placeholder="단체명"
                        className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500"
                      />
                    </td>
                    <td className="px-1 py-1">
                      <input type="number" min={1} value={row.headCount}
                        onChange={(e) => updateCell(row.id, 'headCount', e.target.value)}
                        onPaste={(e) => handlePaste(e, idx, 'headCount')}
                        className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500 text-right"
                      />
                    </td>
                    <td className="px-1 py-1">
                      <select value={row.isPaid}
                        onChange={(e) => updateCell(row.id, 'isPaid', e.target.value as Row['isPaid'])}
                        onPaste={(e) => handlePaste(e, idx, 'isPaid')}
                        className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500"
                      >
                        <option value="">—</option>
                        <option value="paid">유료</option>
                        <option value="free">무료</option>
                      </select>
                    </td>
                  </>)}
                  <td className="px-1 py-1">
                    <input type="text" value={row.note}
                      onChange={(e) => updateCell(row.id, 'note', e.target.value)}
                      onPaste={(e) => handlePaste(e, idx, 'note')}
                      placeholder="메모"
                      className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500"
                    />
                  </td>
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
              ))}
            </tbody>
          </table>

          <datalist id="record-bulk-leaf-options">
            {leaves.map((c) => <option key={c.id} value={c.name} />)}
          </datalist>

          {/* 행 추가 */}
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

        {/* 푸터 */}
        <div className="flex items-center justify-between px-5 py-3.5 border-t border-surface-200 dark:border-surface-700 bg-surface-50/50 dark:bg-surface-800/30">
          <p className="text-xs text-surface-600 dark:text-surface-400">
            저장 가능 <span className="font-semibold text-surface-900 dark:text-surface-100">{validCount}건</span>
            <span className="text-surface-400 dark:text-surface-500"> · 세부사업명·날짜 필수</span>
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={close}
              disabled={saving}
              className="px-4 py-2 text-sm font-medium rounded border border-surface-300 dark:border-surface-600 text-surface-700 dark:text-surface-200 hover:bg-surface-100 dark:hover:bg-surface-800 disabled:opacity-50"
            >
              취소
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={saving || validCount === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:bg-surface-300 dark:disabled:bg-surface-700 disabled:text-surface-500 text-white text-sm font-medium rounded"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
              {saving ? '저장 중…' : `일괄 저장${validCount > 0 ? ` (${validCount}건)` : ''}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
