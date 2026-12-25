/**
 * useRecordBulkRegister — 실적 일괄 등록 표의 상태·검증·제출
 *
 * RecordBulkRegisterModal이 600줄이었고 테스트가 없었다. 로직을 여기로 옮겨
 * 화면 없이 검증·제출을 직접 시험할 수 있게 한다(이름이 비슷한
 * RecordBulkUploadModal 쪽은 이미 훅 테스트가 있다).
 *
 * 유형(개별/인원·건수/단체)에 따라 필수 항목과 전송 엔드포인트가 달라지는데,
 * 그 분기가 전부 여기 한 곳에 있다.
 */
import { useCallback, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import {
  BULK_ROW_CHUNK_SIZE,
  createBulkAggregate,
  createBulkIndividual,
  createBulkPartner,
  type BulkSkippedRow,
  type BulkAggregateRow,
  type BulkIndividualRow,
  type BulkPartnerRow,
} from '../lib/api/performance';
import { datePasteHandler, parsePastedDate } from '../lib/datePaste';
import type { CategoryNode } from '../types/category';
import type { ClientListItem } from '../types/client';

export type UploadType = 'INDIVIDUAL' | 'AGGREGATE' | 'PARTNER';

const DEFAULT_ROW_COUNT = 15;

export interface Row {
  id: string;
  categoryName: string; // leaf name
  date: string; // YYYY-MM-DD
  session: string; // 텍스트 보관 후 제출 시 number 변환
  // INDIVIDUAL
  clientNumber: string;
  clientName: string;
  clientBirthDate: string;
  /**
   * 유료/무료 — 화면에 보이는 글자 그대로 담는다('유료'·'무료'·'').
   *
   * 예전에는 'paid'|'free' 코드값이었고 칸도 드롭다운이라, 엑셀에서 그 열만 복사해
   * 붙여넣을 수가 없었다(select는 붙여넣기가 닿지 않는다). 표기를 그대로 담아
   * 목록 달린 입력칸으로 바꾼다 — 세부사업명 칸과 같은 방식이다.
   * 못 알아본 값도 지우지 않고 남겨 두고, 제출할 때 그 행을 짚어 준다.
   */
  isPaid: string;
  // AGGREGATE
  freeMale: string;
  freeFemale: string;
  paidMale: string;
  paidFemale: string;
  freeUnknown: string;
  paidUnknown: string;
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
    freeUnknown: '',
    paidUnknown: '',
    partnerName: '',
    headCount: '',
    note: '',
  };
}

/**
 * 그 행에 사람이 손으로 넣은 것이 한 칸이라도 있는지.
 *
 * session은 기본값 '1'로 시작하므로 세지 않는다 — 빈 표를 열어 둔 것만으로
 * "입력 중"이 되면 헛경고가 난다.
 */
export function rowHasInput(r: Row): boolean {
  return Boolean(
    r.categoryName.trim() || r.date.trim()
    || r.clientNumber.trim() || r.clientName.trim() || r.clientBirthDate.trim()
    || r.isPaid.trim()
    || r.freeMale.trim() || r.freeFemale.trim() || r.paidMale.trim() || r.paidFemale.trim()
    || r.freeUnknown.trim() || r.paidUnknown.trim()
    || r.partnerName.trim() || r.headCount.trim()
    || r.note.trim(),
  );
}

function makeRows(count: number): Row[] {
  return Array.from({ length: count }, () => makeEmptyRow());
}

function normalizeDate(raw: string): string {
  const v = raw.trim();
  if (!v) return '';
  const parsed = parsePastedDate(v);
  if (parsed) return parsed;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  if (/^\d{8}$/.test(v)) return `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`;
  const cleaned = v.replace(/[./]/g, '-').replace(/\s+/g, '');
  const m = cleaned.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return `${m[1]}-${m[2]!.padStart(2, '0')}-${m[3]!.padStart(2, '0')}`;
  return v;
}

// 엑셀에서 온 갖가지 표기를 화면 표기('유료'·'무료')로 맞춘다.
// 못 알아본 값은 지우지 않고 그대로 돌려준다 — 사용자가 무엇을 적었는지 보여야
// 고칠 수 있다. 조용히 비우면 유료 표시가 빠진 채로 저장된다.
export function normalizePaidText(raw: string): string {
  const v = raw.trim().toLowerCase();
  if (!v) return '';
  if (['유료', 'paid', 'true', 'o', 'y', 'yes', '1'].includes(v)) return '유료';
  if (['무료', 'free', 'false', 'x', 'n', 'no', '0'].includes(v)) return '무료';
  return raw.trim();
}

/** 유료/무료로 알아들을 수 있는 값인지. */
function toIsPaidKnown(raw: string): boolean {
  const t = normalizePaidText(raw);
  return t === '유료' || t === '무료';
}

/** 제출용 — 화면 표기를 boolean|null로. 못 알아본 값은 null(검증에서 먼저 걸린다). */
function toIsPaid(raw: string): boolean | null {
  const t = normalizePaidText(raw);
  return t === '유료' ? true : t === '무료' ? false : null;
}

function toInt(raw: string): number {
  if (!raw.trim()) return 0;
  const n = Number(raw.trim().replace(/,/g, ''));
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.floor(n));
}

// 엑셀 셀에서 Ctrl+V 시 다중 셀 자동 분배 — 컬럼 순서는 유형별로 다름.
// 훅 밖에 두는 이유: 안에 두면 렌더마다 새 객체라 handlePaste를 useCallback으로 고정해도
// 참조가 바뀌고, 그러면 행 memo가 무력해진다.
const COLUMN_ORDER_BY_TYPE: Record<UploadType, Array<keyof Row>> = {
  INDIVIDUAL: ['categoryName', 'date', 'session', 'clientNumber', 'clientName', 'clientBirthDate', 'isPaid', 'note'],
  // 미상 두 칸은 맨 뒤 — 활동 앞에 넣으면 옛 엑셀 배치대로 붙여넣을 때 활동 글이 미상 칸에 들어가 사라진다.
  AGGREGATE: ['categoryName', 'date', 'session', 'freeMale', 'freeFemale', 'paidMale', 'paidFemale', 'note', 'freeUnknown', 'paidUnknown'],
  PARTNER: ['categoryName', 'date', 'session', 'partnerName', 'headCount', 'isPaid', 'note'],
};

interface Params {
  categories: CategoryNode[];
  onClose: () => void;
  onCompleted?: (added: number) => void;
}

export function useRecordBulkRegister({ categories, onClose, onCompleted }: Params) {
  const [uploadType, setUploadType] = useState<UploadType>('INDIVIDUAL');
  const [rows, setRows] = useState<Row[]>(() => makeRows(DEFAULT_ROW_COUNT));
  const [saving, setSaving] = useState(false);
  // 저장 진행률 — 1,600행이면 400행씩 네 번 나눠 보내므로 그동안 화면이 멈춘 것처럼 보인다.
  const [savedProgress, setSavedProgress] = useState<{ done: number; total: number } | null>(null);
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

  // 아래 세 콜백은 행 memo(BulkRow)의 전제다 — 렌더마다 새 함수가 되면 모든 행이 다시 그려진다.
  const updateCell = useCallback(<K extends keyof Row>(rowId: string, key: K, value: Row[K]) => {
    setRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, [key]: value } : r)));
  }, []);

  /**
   * 자동완성에서 고른 이용자를 그 행에 채운다 — 이름·이용자번호·생년월일을 한 번에.
   *
   * 동명이인은 이름만으로는 서버가 누구인지 가리지 못해 저장이 통째로 막힌다.
   * 고른 사람의 번호·생년월일을 같이 넣어 두면 그 행은 확실히 식별된다.
   */
  const fillClient = useCallback((rowId: string, client: ClientListItem) => {
    setRows((prev) => prev.map((r) => (
      r.id === rowId
        ? {
            ...r,
            clientName: client.name,
            clientNumber: client.clientNumber ?? '',
            clientBirthDate: client.profile?.birthDate?.slice(0, 10) ?? '',
          }
        : r
    )));
  }, []);

  const deleteRow = useCallback((rowId: string) => {
    setRows((prev) => (prev.length <= 1 ? [makeEmptyRow()] : prev.filter((r) => r.id !== rowId)));
  }, []);

  const addRows = useCallback((count = 5) => {
    setRows((prev) => [...prev, ...makeRows(count)]);
  }, []);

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
    // rowNo는 화면 표의 No — 중간에 빈 행이 있어도 사용자가 찾아갈 수 있는 번호여야 한다.
    const entries = rows
      .map((row, i) => ({ row, rowNo: i + 1 }))
      .filter(({ row }) => row.categoryName.trim() && row.date.trim());
    const candidates = entries.map((e) => e.row);
    if (candidates.length === 0) {
      toast.error('세부사업명과 날짜는 모든 행에 필요합니다.');
      return;
    }

    // 사전 검증 (categoryName 매칭, 유형별 필수)
    const errors: string[] = [];
    entries.forEach(({ row: r, rowNo }) => {
      if (!nameToCategoryId.has(r.categoryName.trim())) {
        errors.push(`${rowNo}행: 세부사업명 "${r.categoryName}"을 찾을 수 없습니다.`);
        return;
      }
      const date = normalizeDate(r.date);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        errors.push(`${rowNo}행: 날짜 형식이 올바르지 않습니다.`);
        return;
      }
      // 유료/무료는 자유 입력이라 오타가 들어올 수 있다. 빈 칸은 '미지정'으로 허용한다.
      if (uploadType !== 'AGGREGATE' && r.isPaid.trim() && !toIsPaidKnown(r.isPaid)) {
        errors.push(`${rowNo}행: 유료/무료는 "유료" 또는 "무료"로 적어주세요. (현재 "${r.isPaid.trim()}")`);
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
        const sum = toInt(r.freeMale) + toInt(r.freeFemale) + toInt(r.paidMale) + toInt(r.paidFemale)
          + toInt(r.freeUnknown) + toInt(r.paidUnknown);
        if (sum === 0 && !r.note.trim()) {
          errors.push(`${rowNo}행: 인원 또는 메모는 최소 하나 필요합니다.`);
        }
      }
    });
    if (errors.length > 0) {
      toast.error(errors[0]!);
      return;
    }

    setSaving(true);
    setSavedProgress(candidates.length > BULK_ROW_CHUNK_SIZE ? { done: 0, total: candidates.length } : null);
    const onProgress = (done: number, total: number) => {
      if (total > BULK_ROW_CHUNK_SIZE) setSavedProgress({ done, total });
    };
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
          isPaid: toIsPaid(r.isPaid),
          note: r.note.trim() || null,
        }));
        const res = await createBulkIndividual(payload, onProgress);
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
          freeUnknownCount: toInt(r.freeUnknown),
          paidUnknownCount: toInt(r.paidUnknown),
          note: r.note.trim() || null,
        }));
        const res = await createBulkAggregate(payload, onProgress);
        added = res.added;
      } else {
        const payload: BulkPartnerRow[] = candidates.map((r) => ({
          categoryId: nameToCategoryId.get(r.categoryName.trim())!,
          date: normalizeDate(r.date),
          session: Math.max(1, toInt(r.session) || 1),
          partnerName: r.partnerName.trim(),
          headCount: toInt(r.headCount),
          isPaid: toIsPaid(r.isPaid),
          note: r.note.trim() || null,
        }));
        const res = await createBulkPartner(payload, onProgress);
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
      setSavedProgress(null);
    }
  }

  const handlePaste = useCallback(function handlePaste(
    e: React.ClipboardEvent<HTMLInputElement | HTMLSelectElement>,
    rowIndex: number,
    colKey: keyof Row,
  ) {
    const text = e.clipboardData.getData('text');
    if (!text) return;
    if (!text.includes('\t') && !text.includes('\n')) {
      // 한 칸짜리는 브라우저에 맡기되, 날짜 칸은 통째로 붙여넣을 수 없어 직접 넣는다.
      if (colKey === 'date' || colKey === 'clientBirthDate') {
        datePasteHandler((value) =>
          setRows((prev) => prev.map((r, i) => (i === rowIndex ? { ...r, [colKey]: value } : r))),
        )(e as React.ClipboardEvent<HTMLInputElement>);
      }
      return;
    }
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
          else if (targetCol === 'isPaid') value = normalizePaidText(cell);
          extended[tRow] = { ...extended[tRow]!, [targetCol]: value };
        });
      });
      return extended;
    });
  }, [uploadType]);

  return {
    uploadType,
    switchType,
    rows,
    saving,
    savedProgress,
    skipResult,
    leaves,
    validCount,
    updateCell,
    fillClient,
    deleteRow,
    addRows,
    handlePaste,
    handleSubmit,
    close,
  };
}
