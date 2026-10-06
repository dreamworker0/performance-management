/**
 * 이용자 일괄 등록 모달 (엑셀 붙여넣기 지원)
 *
 * "일괄 업로드"(.xlsx 파일 → 미리보기 → 확정 3단계)와 달리,
 * 표에 직접 입력하거나 엑셀에서 셀 단위로 복사·붙여넣어 즉시 등록하는 단순한 흐름.
 *
 * 열 순서(엑셀 붙여넣기 기준): 이름 | 생년월일 | 성별 | 연락처 | 주소 | 소득구분
 * - 이름·생년월일 필수. 나머지는 비워도 됨. 이름이 비면 저장 대상에서 자동 제외한다.
 * - 생년월일은 자동 제외하지 않고 저장을 막는다 — 조용히 빼면 "저장했는데 안 들어갔다"가 된다.
 *   신규 등록 모달과 같은 기준이다(types/client.ts의 birthDateError).
 * - 저장 전에 이름+생년월일 중복을 확인한다(신규 등록 모달과 같은 기준). 기존 이용자·표 안의
 *   중복 행을 표시하고, 직원이 동의하면 그 행만 건너뛰고 나머지를 등록한다(2026-10 현장 제보:
 *   신규 등록은 경고하는데 일괄 등록은 그대로 저장됐다).
 * - 서버 호출은 미리보기(/api/clients/bulk/preview) 1회 + 등록(/api/clients/bulk) 1회.
 */
import { useMemo, useState } from 'react';
import { useUnsavedGuard, confirmDiscardInput } from '../../hooks/useUnsavedGuard';
import toast from 'react-hot-toast';
import {
  bulkCreateClients,
  previewBulkClients,
  type BulkClientRow,
  type BulkCreateResult,
} from '../../lib/api/clients';
import { findBulkRegisterDuplicates } from '../../hooks/utils/clientBulkDuplicates';
import { useConfirm } from '../../hooks/useConfirm';
import type { IncomeBracket } from '../../types/master';
import { useDialog } from '../../hooks/useDialog';
import { birthDateError } from '../../types/client';

type Gender = 'male' | 'female' | 'other';

type Row = {
  id: string;
  name: string;
  birthDate: string; // YYYY-MM-DD
  gender: '' | Gender;
  phone: string;
  address: string;
  /** 소득구분은 master 이름으로 보관 — 서버에서 이름으로 매칭 */
  incomeBracketName: string;
};

type ColumnKey = 'name' | 'birthDate' | 'gender' | 'phone' | 'address' | 'incomeBracketName';
const COLUMN_ORDER: ColumnKey[] = ['name', 'birthDate', 'gender', 'phone', 'address', 'incomeBracketName'];
const DEFAULT_ROW_COUNT = 20;

interface Props {
  open: boolean;
  onClose: () => void;
  /** 소득구분 옵션 (이용자 모달에서 미리 로드된 master) */
  incomes: IncomeBracket[];
  /** 등록 완료 후 부모 목록을 새로고침할 콜백 */
  onCreated: (result: BulkCreateResult) => void;
}

function makeEmptyRow(): Row {
  return {
    id: `row-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    name: '',
    birthDate: '',
    gender: '',
    phone: '',
    address: '',
    incomeBracketName: '',
  };
}

/** 그 행에 사람이 넣은 것이 있는지. 빈 표를 열어 둔 것만으로 "입력 중"이 되면 헛경고가 난다. */
function rowHasInput(r: Row): boolean {
  return Boolean(
    r.name.trim() || r.birthDate.trim() || r.gender
    || r.phone.trim() || r.address.trim() || r.incomeBracketName.trim(),
  );
}

function makeRows(count: number): Row[] {
  return Array.from({ length: count }, () => makeEmptyRow());
}

/** 다양한 한글/영문 표기를 BulkClientRow.gender 값으로 정규화 */
function normalizeGender(raw: string): '' | Gender {
  const v = raw.trim().toLowerCase();
  if (!v) return '';
  if (['남', '남자', 'm', 'male'].includes(v)) return 'male';
  if (['여', '여자', 'f', 'female'].includes(v)) return 'female';
  if (['기타', 'other', 'o'].includes(v)) return 'other';
  return '';
}

/**
 * 엑셀에서 흔히 들어오는 날짜 표기를 YYYY-MM-DD로 변환.
 *  - 2026-05-15 / 2026.05.15 / 2026/5/15 / 20260515 모두 허용
 *  - 형식이 모호하면 원본 그대로 두고, 사용자가 캘린더에서 수정하도록 둠
 */
function normalizeDate(raw: string): string {
  const v = raw.trim();
  if (!v) return '';
  // YYYYMMDD (먼저 처리 — 분리자 변환을 거치면 8자리가 깨지므로)
  if (/^\d{8}$/.test(v)) return `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`;
  // 분리자 통일: 한국식 "년·월·일", 점·슬래시·하이픈 모두 "-"로 정규화하고 공백·"일" 제거
  const cleaned = v
    .replace(/년/g, '-')
    .replace(/월/g, '-')
    .replace(/일/g, '')
    .replace(/[./]/g, '-')
    .replace(/\s+/g, '');
  const m = cleaned.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return `${m[1]}-${m[2]!.padStart(2, '0')}-${m[3]!.padStart(2, '0')}`;
  return v;
}

/** 전화번호 자동 하이픈 (국내 휴대폰/지역번호 가벼운 포맷팅) */
function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 11) return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`;
  if (digits.length === 10) {
    if (digits.startsWith('02')) return `${digits.slice(0, 2)}-${digits.slice(2, 6)}-${digits.slice(6)}`;
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  return raw.trim();
}

export default function ClientBulkRegisterModal({ open, onClose, incomes, onCreated }: Props) {
  const [rows, setRows] = useState<Row[]>(() => makeRows(DEFAULT_ROW_COUNT));
  const [saving, setSaving] = useState(false);
  // 저장 전 확인에서 중복으로 판정된 행(row.id → 사유). 이름·생년월일을 고치면 풀린다.
  const [dupReasons, setDupReasons] = useState<Map<string, string>>(() => new Map());
  const { confirm } = useConfirm();

  // 이름이 채워진 행 = 사용자가 입력했다고 여기는 행. 그중 생년월일까지 갖춘 행만 저장된다.
  const namedRows = useMemo(() => rows.filter((r) => r.name.trim()), [rows]);
  const savableCount = useMemo(
    () => namedRows.filter((r) => birthDateError(r.birthDate, { required: true }) === null).length,
    [namedRows],
  );
  // 생년월일을 고쳐야 하는 행의 **화면상 번호**(1-based) — 어느 줄인지 알려주려고 센다.
  // 비어 있는 행뿐 아니라 "0000-00-00"·"2026-02-30"처럼 달력에 없는 날짜도 포함한다.
  // 판정은 신규 등록 모달과 같은 birthDateError를 쓴다.
  const badBirthRowNumbers = useMemo(
    () =>
      rows
        .map((r, idx) => ({ r, no: idx + 1 }))
        .filter(({ r }) => r.name.trim() && birthDateError(r.birthDate, { required: true }) !== null)
        .map(({ no }) => no),
    [rows],
  );
  const badBirthRowSet = useMemo(() => new Set(badBirthRowNumbers), [badBirthRowNumbers]);

  // 엑셀 붙여넣기 시 부분일치(공백·괄호 차이)도 허용하려 정규화 키 만들어 둠
  const incomeMatchMap = useMemo(() => {
    const m = new Map<string, string>(); // normalizedKey -> 원본 name
    incomes.forEach((i) => {
      const key = i.name.replace(/\s+/g, '').toLowerCase();
      m.set(key, i.name);
    });
    return m;
  }, [incomes]);

  // 표에 쳐 놓은 것이 있으면 메뉴 이동·창 닫기 전에 한 번 묻는다.
  // 배경을 한 번 잘못 클릭하면 붙여넣은 명단이 통째로 사라졌다.
  const hasInput = useMemo(() => rows.some(rowHasInput), [rows]);
  useUnsavedGuard(open && hasInput, '이용자 일괄 등록');

  const discard = () => {
    setRows(makeRows(DEFAULT_ROW_COUNT));
    setDupReasons(new Map());
    onClose();
  };
  const requestClose = () => {
    if (saving) return;
    if (!hasInput) { discard(); return; }
    void confirmDiscardInput('이용자 일괄 등록').then((ok) => { if (ok) discard(); });
  };

  // 접근성 동작(Escape·포커스 트랩·포커스 복원·배경 스크롤 잠금)은 useDialog 가 맡는다.
  // early return 보다 위에 있어야 한다 — 훅 호출은 조건부일 수 없다.
  const { dialogProps, titleId } = useDialog({
    open,
    onClose: () => requestClose(),
    disableClose: saving,
  });

  if (!open) return null;

  const updateCell = (rowId: string, key: ColumnKey, value: string) => {
    setRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, [key]: value } : r)));
    if ((key === 'name' || key === 'birthDate') && dupReasons.has(rowId)) {
      setDupReasons((prev) => {
        const next = new Map(prev);
        next.delete(rowId);
        return next;
      });
    }
  };

  const deleteRow = (rowId: string) => {
    setRows((prev) => (prev.length <= 1 ? [makeEmptyRow()] : prev.filter((r) => r.id !== rowId)));
  };

  const addRows = (count = 5) => {
    setRows((prev) => [...prev, ...makeRows(count)]);
  };

  /**
   * 엑셀 셀에서 Ctrl+V 시 다중 셀 자동 분배.
   * - 단일 셀 paste는 기본 동작에 맡김.
   */
  const handlePaste = (
    e: React.ClipboardEvent<HTMLInputElement | HTMLSelectElement>,
    rowIndex: number,
    colKey: ColumnKey,
  ) => {
    const text = e.clipboardData.getData('text');
    if (!text || (!text.includes('\t') && !text.includes('\n'))) return;

    e.preventDefault();
    const rawLines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    const lines = rawLines[rawLines.length - 1] === '' ? rawLines.slice(0, -1) : rawLines;
    const delimiter = text.includes('\t') ? '\t' : ',';
    const grid = lines.map((line) => line.split(delimiter));
    const startColIdx = COLUMN_ORDER.indexOf(colKey);

    setRows((prev) => {
      const needed = rowIndex + grid.length;
      const extended = prev.length < needed ? [...prev, ...makeRows(needed - prev.length)] : [...prev];

      grid.forEach((cells, rOffset) => {
        const targetRowIdx = rowIndex + rOffset;
        cells.forEach((rawCell, cOffset) => {
          const targetColIdx = startColIdx + cOffset;
          if (targetColIdx >= COLUMN_ORDER.length) return;
          const targetCol = COLUMN_ORDER[targetColIdx];
          const cell = rawCell.trim();

          let value: string = cell;
          if (targetCol === 'birthDate') value = normalizeDate(cell);
          else if (targetCol === 'gender') value = normalizeGender(cell);
          else if (targetCol === 'phone') value = normalizePhone(cell);
          else if (targetCol === 'incomeBracketName' && cell) {
            // 공백 제거 + 소문자로 비교해 master 이름과 매칭. 못 찾으면 원본 그대로 (서버가 매칭 시도)
            const normalized = cell.replace(/\s+/g, '').toLowerCase();
            value = incomeMatchMap.get(normalized) ?? cell;
          }

          extended[targetRowIdx] = { ...extended[targetRowIdx], [targetCol]: value };
        });
      });

      return extended;
    });
  };

  const handleSubmit = async () => {
    if (namedRows.length === 0) {
      toast.error('등록할 행이 없습니다. 이름과 생년월일은 필수입니다.');
      return;
    }

    // 생년월일이 어긋난 행은 조용히 빼지 않고 저장을 멈춘다 — 빼면 사용자는 등록된 줄로 안다.
    // 행 번호는 다섯 개까지만 적는다. 스무 줄을 다 나열하면 토스트가 읽히지 않는다.
    if (badBirthRowNumbers.length > 0) {
      const shown = badBirthRowNumbers.slice(0, 5).join(', ');
      const rest = badBirthRowNumbers.length - 5;
      const where = rest > 0 ? `${shown} 외 ${rest}건` : shown;
      // 사유는 첫 행 기준으로 붙인다 — 비어 있는 것과 날짜가 어긋난 것은 고칠 방법이 다르다.
      // (칸이 input[type=date]라 달력에 없는 날짜는 못 들어오지만, "0021-09-21"처럼
      //  연도가 어긋난 값은 그대로 들어온다.)
      const firstValue = (rows[badBirthRowNumbers[0]! - 1]?.birthDate ?? '').trim();
      toast.error(
        firstValue
          ? `생년월일이 잘못된 행이 있습니다 (행 ${where}). ${birthDateError(firstValue, { required: true }) ?? ''}`.trim()
          : `생년월일이 없는 행이 있습니다 (행 ${where}). 이름과 생년월일은 필수입니다.`,
      );
      return;
    }

    const payload: BulkClientRow[] = namedRows.map((r) => ({
      name: r.name.trim(),
      birthDate: r.birthDate || null,
      gender: (r.gender || null) as Gender | null,
      phone: r.phone.trim() || null,
      address: r.address.trim() || null,
      incomeBracketName: r.incomeBracketName.trim() || null,
    }));

    setSaving(true);
    try {
      // ── 중복 확인 (이름 + 생년월일) ────────────────────────────
      // 신규 등록 모달과 같은 기준이다. 확인 조회가 실패해도 등록 자체는 막지 않는다 —
      // 신규 등록과 같은 판단이다(조회가 아니라 등록이 본 작업).
      let dups = new Map<number, string>();
      try {
        const preview = await previewBulkClients(payload);
        dups = findBulkRegisterDuplicates(
          namedRows.map((r, i) => ({
            name: payload[i]!.name,
            birthDate: payload[i]!.birthDate ?? null,
            rowNo: rows.indexOf(r) + 1,
          })),
          preview,
        );
      } catch {
        dups = new Map();
      }

      if (dups.size > 0) {
        setDupReasons(new Map([...dups].map(([i, reason]) => [namedRows[i]!.id, reason])));
        const newCount = payload.length - dups.size;
        const lines = [...dups].slice(0, 5).map(([i, reason]) => {
          return `· ${rows.indexOf(namedRows[i]!) + 1}행 ${payload[i]!.name} — ${reason}`;
        });
        if (dups.size > 5) lines.push(`· 외 ${dups.size - 5}명`);
        if (newCount === 0) {
          toast.error('입력한 이용자가 모두 이미 등록된 이용자와 겹칩니다. 표에 표시된 행을 확인해 주세요.');
          return;
        }
        setSaving(false);
        const ok = await confirm({
          title: `같은 이름·생년월일의 이용자가 ${dups.size}명 있습니다`,
          message: [
            ...lines,
            '',
            `겹치는 행은 빼고 나머지 ${newCount}명만 등록합니다.`,
            `동명이인이라 꼭 등록해야 하면 '신규 등록'으로 한 명씩 등록해 주세요.`,
          ].join('\n'),
          confirmText: `중복 빼고 ${newCount}명 등록`,
          cancelText: '표로 돌아가기',
          confirmColor: 'warning',
        });
        if (ok !== true) return;
        setSaving(true);
      }

      const result = await bulkCreateClients(
        payload.map((row, i) => (dups.has(i) ? { ...row, action: 'skip' as const } : row)),
      );
      const { successCount, failedCount, skippedCount } = result;
      if (failedCount === 0 && skippedCount === 0) {
        toast.success(`${successCount}명 일괄 등록 완료`);
      } else {
        toast.success(
          `등록 ${successCount}건${skippedCount > 0 ? ` · 건너뜀 ${skippedCount}건` : ''}${
            failedCount > 0 ? ` · 실패 ${failedCount}건` : ''
          }`,
        );
        if (failedCount > 0) {
          // 실패 사유 가장 첫 건만 토스트로 추가 안내
          const first = result.failed[0];
          if (first) toast.error(`행 ${first.row} "${first.name}": ${first.reason}`);
        }
      }
      onCreated(result);
      setRows(makeRows(DEFAULT_ROW_COUNT));
      setDupReasons(new Map());
      onClose();
    } catch (err) {
      const message = err instanceof Error ? err.message : '일괄 등록에 실패했습니다.';
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40" role="presentation" onClick={requestClose}>
      <div
        {...dialogProps}
        className="bg-white dark:bg-surface-900 rounded-lg w-full max-w-6xl max-h-[90vh] flex flex-col border border-surface-200 dark:border-surface-700"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 헤더 */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-surface-200 dark:border-surface-700">
          <h2 id={titleId} className="text-base font-semibold text-surface-900 dark:text-surface-100 flex items-center gap-1.5">
            <svg className="w-5 h-5 text-primary-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            이용자 일괄 등록
            <span className="text-xs font-normal text-surface-500">· 엑셀 붙여넣기 지원</span>
          </h2>
          <button
            type="button"
            onClick={requestClose}
            className="p-1.5 rounded text-surface-400 hover:text-surface-600 hover:bg-surface-100 dark:hover:text-surface-300 dark:hover:bg-surface-800"
            aria-label="닫기"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* 가이드 */}
        <div className="px-5 pt-4">
          <div className="border border-primary-200 dark:border-primary-900/50 bg-primary-50/60 dark:bg-primary-950/20 rounded-md px-4 py-3 text-xs text-surface-700 dark:text-surface-300 space-y-1.5">
            <p className="flex items-center gap-1.5 font-semibold text-surface-900 dark:text-surface-100">
              <svg className="w-4 h-4 text-primary-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              엑셀(스프레드시트) 복사/붙여넣기 가이드
            </p>
            <p>
              1. 엑셀에서 <strong>이름 · 생년월일 · 성별(남/여) · 연락처 · 주소 · 소득구분</strong> 순서로 데이터를 작성한 뒤 복사하세요.
            </p>
            <p>
              2. 아래 표의 입력칸(이름 부분 등)을 클릭한 뒤 <strong>Ctrl + V</strong>를 누르면 일괄 입력됩니다.
            </p>
            <p>3. 이름과 생년월일이 모두 있는 행만 저장됩니다 — 생년월일이 같은 사람인지 가려내는 기준입니다. 소득구분은 마스터에 등록된 이름과 일치해야 합니다 (행정동은 등록 후 개별 편집으로).</p>
          </div>
        </div>

        {/* 표 */}
        <div className="flex-1 overflow-auto px-5 mt-4">
          <table className="w-full text-sm border-collapse">
            <thead className="sticky top-0 bg-surface-50 dark:bg-surface-800/80 backdrop-blur">
              <tr className="border-b border-surface-200 dark:border-surface-700">
                <th className="text-left text-xs font-medium text-surface-500 dark:text-surface-400 px-2 py-2 w-12">No</th>
                <th className="text-left text-xs font-medium text-surface-500 dark:text-surface-400 px-2 py-2">
                  이름 <span className="text-red-500">*</span>
                </th>
                <th className="text-left text-xs font-medium text-surface-500 dark:text-surface-400 px-2 py-2 w-40">
                  생년월일 <span className="text-red-500">*</span>
                </th>
                <th className="text-left text-xs font-medium text-surface-500 dark:text-surface-400 px-2 py-2 w-24">성별</th>
                <th className="text-left text-xs font-medium text-surface-500 dark:text-surface-400 px-2 py-2 w-40">연락처</th>
                <th className="text-left text-xs font-medium text-surface-500 dark:text-surface-400 px-2 py-2">주소</th>
                <th className="text-left text-xs font-medium text-surface-500 dark:text-surface-400 px-2 py-2 w-44">소득구분</th>
                <th className="text-center text-xs font-medium text-surface-500 dark:text-surface-400 px-2 py-2 w-12">삭제</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, idx) => (
                <tr key={row.id} className="border-b border-surface-100 dark:border-surface-800">
                  <td className="px-2 py-1.5 text-xs text-surface-500 dark:text-surface-400 tabular-nums">{idx + 1}</td>
                  <td className="px-1 py-1">
                    <input
                      type="text"
                      value={row.name}
                      onChange={(e) => updateCell(row.id, 'name', e.target.value)}
                      onPaste={(e) => handlePaste(e, idx, 'name')}
                      placeholder="이름"
                      title={dupReasons.get(row.id)}
                      className={`w-full px-2 py-1 border rounded text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500 ${
                        dupReasons.has(row.id)
                          ? 'border-amber-500 dark:border-amber-400 bg-amber-50 dark:bg-amber-900/20'
                          : 'border-surface-300 dark:border-surface-600 bg-white dark:bg-surface-800'
                      }`}
                    />
                    {dupReasons.has(row.id) && (
                      <p className="mt-0.5 text-[11px] leading-tight text-amber-700 dark:text-amber-300">
                        중복 · {dupReasons.get(row.id)}
                      </p>
                    )}
                  </td>
                  <td className="px-1 py-1">
                    {/* 이름은 적혔는데 생년월일이 빈 칸은 붉게 표시한다 — 저장을 멈추는 칸이 어디인지 보여야 한다. */}
                    <input
                      type="date"
                      value={row.birthDate}
                      onChange={(e) => updateCell(row.id, 'birthDate', e.target.value)}
                      onPaste={(e) => handlePaste(e, idx, 'birthDate')}
                      aria-invalid={badBirthRowSet.has(idx + 1) || undefined}
                      className={`w-full px-2 py-1 border rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500 ${
                        badBirthRowSet.has(idx + 1)
                          ? 'border-red-400 dark:border-red-500'
                          : 'border-surface-300 dark:border-surface-600'
                      }`}
                    />
                  </td>
                  <td className="px-1 py-1">
                    <select
                      value={row.gender}
                      onChange={(e) => updateCell(row.id, 'gender', e.target.value)}
                      onPaste={(e) => handlePaste(e, idx, 'gender')}
                      className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500"
                    >
                      <option value="">—</option>
                      <option value="male">남</option>
                      <option value="female">여</option>
                      <option value="other">기타</option>
                    </select>
                  </td>
                  <td className="px-1 py-1">
                    <input
                      type="text"
                      value={row.phone}
                      onChange={(e) => updateCell(row.id, 'phone', e.target.value)}
                      onPaste={(e) => handlePaste(e, idx, 'phone')}
                      placeholder="010-0000-0000"
                      className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500"
                    />
                  </td>
                  <td className="px-1 py-1">
                    <input
                      type="text"
                      value={row.address}
                      onChange={(e) => updateCell(row.id, 'address', e.target.value)}
                      onPaste={(e) => handlePaste(e, idx, 'address')}
                      placeholder="주소"
                      className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500"
                    />
                  </td>
                  <td className="px-1 py-1">
                    <select
                      value={row.incomeBracketName}
                      onChange={(e) => updateCell(row.id, 'incomeBracketName', e.target.value)}
                      onPaste={(e) => handlePaste(e, idx, 'incomeBracketName')}
                      className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500"
                    >
                      <option value="">—</option>
                      {incomes.map((i) => (
                        <option key={i.id} value={i.name}>
                          {i.name}
                        </option>
                      ))}
                    </select>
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
            저장 가능 <span className="font-semibold text-surface-900 dark:text-surface-100">{savableCount}건</span>
            <span className="text-surface-400 dark:text-surface-500"> · 이름·생년월일 필수</span>
            {dupReasons.size > 0 && (
              <span className="ml-1.5 font-medium text-amber-700 dark:text-amber-300">
                중복 {dupReasons.size}건
              </span>
            )}
            {badBirthRowNumbers.length > 0 && (
              <span className="ml-1.5 font-medium text-red-600 dark:text-red-400">
                생년월일 확인 필요 {badBirthRowNumbers.length}건
              </span>
            )}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={requestClose}
              disabled={saving}
              className="px-4 py-2 text-sm font-medium rounded border border-surface-300 dark:border-surface-600 text-surface-700 dark:text-surface-200 hover:bg-surface-100 dark:hover:bg-surface-800 disabled:opacity-50"
            >
              취소
            </button>
            {/* 이름이 채워졌으면 누를 수 있게 둔다 — 생년월일 때문이라면 눌렀을 때 어느 행인지
                알려주는 게 이유 없이 죽은 버튼보다 낫다. */}
            <button
              type="button"
              onClick={handleSubmit}
              disabled={saving || namedRows.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:bg-surface-300 dark:disabled:bg-surface-700 disabled:text-surface-500 text-white text-sm font-medium rounded"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
              {saving ? '저장 중…' : `일괄 저장${savableCount > 0 ? ` (${savableCount}건)` : ''}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
