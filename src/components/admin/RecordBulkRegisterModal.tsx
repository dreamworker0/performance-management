/**
 * 실적 일괄 등록 모달 (인라인 표 입력)
 *
 * 이용자 일괄 등록(ClientBulkRegisterModal)과 동일한 UX. 차이점은:
 *   - 상단에 개별 / 인원·건수 / 단체 유형 토글이 있고, 유형에 따라 표 컬럼이 달라진다.
 *   - 세부사업명은 leaf 카테고리(현재 회계연도 활성 leaf) 드롭다운에서 선택.
 *   - 같은 백엔드 bulk 엔드포인트(/bulk-individual, /bulk-aggregate, /bulk-partner)로 전송.
 *
 * 행 1건당 한 실적이며, 세부사업명이 비어 있으면 저장 대상에서 자동 제외.
 * 표 상태·검증·제출은 useRecordBulkRegister가 맡는다 — 이 파일은 그리기만 한다.
 */
import { memo, useCallback, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import Modal from '../common/Modal';
import RecordBulkSkippedNotice from './RecordBulkSkippedNotice';
import { useRecordBulkRegister, normalizePaidText, rowHasInput, type Row, type UploadType } from '../../hooks/useRecordBulkRegister';
import { useUnsavedGuard, confirmDiscardInput } from '../../hooks/useUnsavedGuard';
import type { CategoryNode } from '../../types/category';
import type { ClientListItem } from '../../types/client';
import { useClientSearch } from '../../hooks/useClientSearch';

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


/**
 * 표의 한 줄.
 *
 * memo로 감싼 이유: 1,600행을 붙여넣은 표에서 한 글자 칠 때마다 모든 행이 다시 그려졌다.
 * updateCell은 건드린 행만 새 객체로 만들므로(나머지는 그대로), 콜백만 안정적이면
 * 바뀐 행 하나만 다시 그린다. 그래서 훅의 updateCell·deleteRow·handlePaste가
 * useCallback으로 고정돼 있어야 이 memo가 의미를 갖는다.
 */
const BulkRow = memo(function BulkRow({
  row,
  idx,
  uploadType,
  updateCell,
  deleteRow,
  handlePaste,
  // 이름 자동완성 — 지금 입력 중인 행에만 내려온다. 나머지 행에는 undefined가
  // 그대로 유지돼(참조가 변하지 않아) memo가 계속 건너뛴다.
  suggestions,
  suggestIndex,
  onNameTerm,
  onNameKeyDown,
  onNameBlur,
  onPickClient,
}: {
  row: Row;
  idx: number;
  uploadType: UploadType;
  updateCell: ReturnType<typeof useRecordBulkRegister>['updateCell'];
  deleteRow: ReturnType<typeof useRecordBulkRegister>['deleteRow'];
  handlePaste: ReturnType<typeof useRecordBulkRegister>['handlePaste'];
  suggestions?: ClientListItem[];
  suggestIndex?: number;
  onNameTerm: (rowId: string, term: string) => void;
  onNameKeyDown: (e: KeyboardEvent<HTMLInputElement>, rowId: string) => void;
  onNameBlur: () => void;
  onPickClient: (rowId: string, client: ClientListItem) => void;
}) {
  const listId = `record-bulk-client-suggest-${row.id}`;
  const open = !!suggestions && suggestions.length > 0;
  return (
      <tr className="border-b border-surface-100 dark:border-surface-800">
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
          <td className="px-1 py-1 relative">
            <input type="text" value={row.clientName}
              onChange={(e) => {
                updateCell(row.id, 'clientName', e.target.value);
                onNameTerm(row.id, e.target.value);
              }}
              onFocus={(e) => onNameTerm(row.id, e.target.value)}
              onKeyDown={(e) => onNameKeyDown(e, row.id)}
              onBlur={onNameBlur}
              onPaste={(e) => handlePaste(e, idx, 'clientName')}
              placeholder="이름"
              role="combobox"
              aria-expanded={open}
              aria-controls={listId}
              aria-autocomplete="list"
              autoComplete="off"
              className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500"
            />
            {open && (
              <ul
                id={listId}
                role="listbox"
                className="absolute left-1 right-1 top-full z-30 mt-0.5 max-h-56 overflow-auto rounded border border-surface-200 dark:border-surface-600 bg-white dark:bg-surface-800 shadow-lg"
              >
                {suggestions!.map((c, i) => (
                  <li
                    key={c.id}
                    role="option"
                    aria-selected={i === suggestIndex}
                    // mousedown에서 고른다 — click까지 기다리면 blur가 먼저 목록을 닫는다.
                    onMouseDown={(e) => { e.preventDefault(); onPickClient(row.id, c); }}
                    className={`px-2 py-1.5 text-xs cursor-pointer flex items-baseline gap-1.5 ${
                      i === suggestIndex
                        ? 'bg-primary-50 dark:bg-primary-900/30'
                        : 'hover:bg-surface-50 dark:hover:bg-surface-700/50'
                    }`}
                  >
                    <span className="text-surface-900 dark:text-surface-100">{c.name}</span>
                    {c.profile?.birthDate && (
                      <span className="text-surface-500 dark:text-surface-400">
                        {c.profile.birthDate.slice(0, 10)}
                      </span>
                    )}
                    {c.clientNumber && (
                      <span className="ml-auto font-mono text-surface-400">{c.clientNumber}</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </td>
          <td className="px-1 py-1">
            <input type="date" value={row.clientBirthDate}
              onChange={(e) => updateCell(row.id, 'clientBirthDate', e.target.value)}
              onPaste={(e) => handlePaste(e, idx, 'clientBirthDate')}
              className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500"
            />
          </td>
          <td className="px-1 py-1">
            <input type="text"
              list="record-bulk-paid-options"
              value={row.isPaid}
              onChange={(e) => updateCell(row.id, 'isPaid', e.target.value)}
              onBlur={(e) => updateCell(row.id, 'isPaid', normalizePaidText(e.target.value))}
              onPaste={(e) => handlePaste(e, idx, 'isPaid')}
              placeholder="유료/무료"
              aria-label="유료/무료"
              className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500"
            />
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
            <input type="text"
              list="record-bulk-paid-options"
              value={row.isPaid}
              onChange={(e) => updateCell(row.id, 'isPaid', e.target.value)}
              onBlur={(e) => updateCell(row.id, 'isPaid', normalizePaidText(e.target.value))}
              onPaste={(e) => handlePaste(e, idx, 'isPaid')}
              placeholder="유료/무료"
              aria-label="유료/무료"
              className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500"
            />
          </td>
        </>)}
        <td className="px-1 py-1">
          <input type="text" value={row.note}
            onChange={(e) => updateCell(row.id, 'note', e.target.value)}
            onPaste={(e) => handlePaste(e, idx, 'note')}
            placeholder="활동"
            className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500"
          />
        </td>
        {uploadType === 'AGGREGATE' && (<>
          {(['freeUnknown', 'paidUnknown'] as const).map((k) => (
            <td key={k} className="px-1 py-1">
              <input type="number" min={0} value={row[k]}
                aria-label={k === 'freeUnknown' ? '무료 미상' : '유료 미상'}
                onChange={(e) => updateCell(row.id, k, e.target.value)}
                onPaste={(e) => handlePaste(e, idx, k)}
                className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-hidden focus:border-primary-500 text-right"
              />
            </td>
          ))}
        </>)}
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
});

export default function RecordBulkRegisterModal({ open, onClose, categories, onCompleted }: Props) {
  const {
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
  } = useRecordBulkRegister({ categories, onClose, onCompleted });

  /**
   * 표에 쳐 놓은 것이 있으면 메뉴 이동·창 닫기 전에 한 번 묻는다.
   *
   * 이 표는 1,600행을 붙여넣는 곳이다. 바깥을 한 번 잘못 클릭하면 그게 통째로
   * 사라졌다 — 메뉴를 누른 것과 같은 손실이라 같은 방식으로 막는다.
   * 등록 뒤 중복 안내가 떠 있는 동안(skipResult)은 이미 저장된 내용이므로 세지 않는다.
   */
  const hasInput = !skipResult && rows.some(rowHasInput);
  useUnsavedGuard(open && hasInput, '실적 일괄 등록');
  const requestClose = () => {
    if (!hasInput) { close(); return; }
    void confirmDiscardInput('실적 일괄 등록').then((ok) => { if (ok) close(); });
  };

  /**
   * 이름 칸 자동완성.
   *
   * 동명이인이면 이름만으로는 서버가 누구인지 가리지 못해 저장이 통째로 막혔다
   * ("이용자 \"김영자\"가 3명입니다"). 등록된 이용자를 띄워 고르게 하고, 고르면
   * 이용자번호·생년월일까지 그 행에 채운다.
   *
   * 검색은 지금 입력 중인 한 칸에 대해서만 돈다(행마다 훅을 둘 수는 없다).
   * 목록·선택 위치도 그 행에만 내려보내, 1,600행짜리 표에서도 다시 그려지는 건
   * 그 행 하나다.
   */
  const [activeName, setActiveName] = useState<{ rowId: string; term: string } | null>(null);
  const [suggestIndex, setSuggestIndex] = useState(-1);
  const { results } = useClientSearch(activeName?.term ?? '', { limit: 8 });
  // 방금 고른 이름으로 곧장 다시 검색해 목록이 다시 뜨는 것을 막는다.
  const justPickedRef = useRef(false);

  const onNameTerm = useCallback((rowId: string, term: string) => {
    if (justPickedRef.current) { justPickedRef.current = false; return; }
    setSuggestIndex(-1);
    setActiveName(term.trim() ? { rowId, term } : null);
  }, []);

  // 목록을 띄운 채 다른 칸으로 가면 닫는다. 목록 항목은 mousedown에서 고르고
  // 기본 동작을 막으므로, 그 클릭으로는 blur가 나지 않는다.
  const onNameBlur = useCallback(() => {
    setActiveName(null);
    setSuggestIndex(-1);
  }, []);

  const onPickClient = useCallback((rowId: string, client: ClientListItem) => {
    justPickedRef.current = true;
    fillClient(rowId, client);
    setActiveName(null);
    setSuggestIndex(-1);
  }, [fillClient]);

  const onNameKeyDown = useCallback((e: KeyboardEvent<HTMLInputElement>, rowId: string) => {
    if (activeName?.rowId !== rowId || results.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSuggestIndex((i) => (i + 1) % results.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSuggestIndex((i) => (i <= 0 ? results.length - 1 : i - 1));
    } else if (e.key === 'Enter') {
      // 아직 아무것도 고르지 않았으면 Enter를 가로채지 않는다 — 그냥 다음 칸으로 간다.
      if (suggestIndex < 0) return;
      e.preventDefault();
      onPickClient(rowId, results[suggestIndex]!);
    } else if (e.key === 'Escape') {
      // 창만 닫는다. 모달까지 닫히면 적던 표가 통째로 날아간다.
      e.stopPropagation();
      setActiveName(null);
      setSuggestIndex(-1);
    }
  }, [activeName, results, suggestIndex, onPickClient]);

  if (!open) return null;

  return (
    <Modal
      open={open}
      onClose={requestClose}
      disableClose={saving}
      size="7xl"
      className="border border-surface-200 dark:border-surface-700"
      title={
        <span className="flex items-center gap-1.5">
          <svg className="w-5 h-5 text-primary-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
          </svg>
          실적 일괄 등록
          <span className="text-xs font-normal text-surface-500">· 엑셀 붙여넣기 지원</span>
        </span>
      }
    >
      <>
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
            {uploadType === 'INDIVIDUAL' && (<>
              <p>3. 이용자번호가 있으면 그것만으로 식별합니다. 없으면 이름(+ 동명이인일 때 생년월일)로 매칭합니다.</p>
              <p>4. 이름 칸에 글자를 치면 등록된 이용자가 뜹니다. 고르면 이용자번호·생년월일이 함께 채워집니다.</p>
            </>)}
            {uploadType === 'PARTNER' && (
              <p>3. 단체명은 단체 관리에 등록된 이름과 정확히 일치해야 합니다.</p>
            )}
            {uploadType === 'AGGREGATE' && (
              <p>3. 인원 칸 중 최소 하나에 숫자를 입력하거나, 활동만 채워도 1건으로 저장됩니다. 성별을 모르는 인원은 맨 뒤 <strong>무료미상</strong>·<strong>유료미상</strong>에 적습니다.</p>
            )}
          </div>
        </div>

        {/* 표 */}
        <div className="flex-1 overflow-auto px-5 mt-3">
          <table className={`w-full text-sm border-collapse ${uploadType === 'AGGREGATE' ? 'min-w-[900px]' : ''}`}>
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
                  <th className="text-right px-1 py-2 w-16 whitespace-nowrap">무료남</th>
                  <th className="text-right px-1 py-2 w-16 whitespace-nowrap">무료여</th>
                  <th className="text-right px-1 py-2 w-16 whitespace-nowrap">유료남</th>
                  <th className="text-right px-1 py-2 w-16 whitespace-nowrap">유료여</th>
                </>)}
                {uploadType === 'PARTNER' && (<>
                  <th className="text-left px-2 py-2 w-44">단체명</th>
                  <th className="text-right px-2 py-2 w-20">참여인원</th>
                  <th className="text-left px-2 py-2 w-24">유료/무료</th>
                </>)}
                <th className="text-left px-2 py-2">활동</th>
                {uploadType === 'AGGREGATE' && (<>
                  <th className="text-right px-1 py-2 w-16 whitespace-nowrap">무료미상</th>
                  <th className="text-right px-1 py-2 w-16 whitespace-nowrap">유료미상</th>
                </>)}
                <th className="text-center px-2 py-2 w-10"> </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, idx) => (
                <BulkRow
                  key={row.id}
                  row={row}
                  idx={idx}
                  uploadType={uploadType}
                  updateCell={updateCell}
                  deleteRow={deleteRow}
                  handlePaste={handlePaste}
                  suggestions={activeName?.rowId === row.id ? results : undefined}
                  suggestIndex={activeName?.rowId === row.id ? suggestIndex : undefined}
                  onNameTerm={onNameTerm}
                  onNameKeyDown={onNameKeyDown}
                  onNameBlur={onNameBlur}
                  onPickClient={onPickClient}
                />
              ))}
            </tbody>
          </table>

          <datalist id="record-bulk-leaf-options">
            {leaves.map((c) => <option key={c.id} value={c.name} />)}
          </datalist>
          {/* 드롭다운(select)은 붙여넣기가 닿지 않아 목록 달린 입력칸으로 둔다.
              엑셀에서 유료여부 열만 복사해 그대로 붙여넣을 수 있어야 한다. */}
          <datalist id="record-bulk-paid-options">
            <option value="유료" />
            <option value="무료" />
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
              onClick={requestClose}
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
              {saving
                ? savedProgress
                  ? `저장 중… ${savedProgress.done.toLocaleString('ko-KR')}/${savedProgress.total.toLocaleString('ko-KR')}`
                  : '저장 중…'
                : `일괄 저장${validCount > 0 ? ` (${validCount}건)` : ''}`}
            </button>
          </div>
        </div>
      </>
    </Modal>
  );
}
