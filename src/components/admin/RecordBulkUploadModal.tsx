/**
 * 실적 일괄 업로드 모달 (Excel)
 *
 * 3가지 실적 유형을 엑셀(.xlsx)로 일괄 등록한다.
 *   - 개별(INDIVIDUAL)   : 이용자번호 또는 이름으로 식별
 *   - 인원·건수(AGGREGATE): 무료·유료별 남·여·미상 6칸
 *   - 단체(PARTNER)      : 단체명 + 참여인원
 *
 * UI는 이용자 일괄 업로드와 동일한 3단계 (템플릿 다운로드 → 정보 추가 → 파일 업로드).
 * 유형별로 컬럼 구성과 템플릿 파일이 다르다.
 */
import { dateInFiscalYear, toLocalDateStr } from '../../lib/dateUtils';
import type { CategoryNode } from '../../types/category';
import { type UploadType } from '../../hooks/utils/recordBulkParse';
import { useRecordBulkUpload } from '../../hooks/useRecordBulkUpload';
import { useExcelDrop } from '../../hooks/useExcelDrop';
import toast from 'react-hot-toast';
import RecordBulkSkippedNotice from './RecordBulkSkippedNotice';
import RecordBulkNameConfirm from './RecordBulkNameConfirm';
import { useDialog } from '../../hooks/useDialog';

interface Props {
  open: boolean;
  onClose: () => void;
  categories: CategoryNode[];
  onCompleted?: (added: number) => void;
}

const TYPE_META: Record<UploadType, { label: string; sub: string; headers: string[]; sample: (sampleLeafName: string, today: string) => Array<string | number>; }> = {
  INDIVIDUAL: {
    label: '개별',
    sub: '이용자 1명씩 등록. 이용자번호 또는 이름으로 식별합니다.',
    headers: ['세부사업명', '날짜', '회차', '이용자번호', '이름', '생년월일', '유료여부', '활동'],
    sample: (sampleLeafName, today) => [sampleLeafName, today, 1, '', '홍길동', '1950-03-15', '무료', '예시 메모 (필수 아님)'],
  },
  AGGREGATE: {
    label: '인원·건수',
    sub: '후원·홍보·캠페인 등 대상자 식별이 없는 집계형 실적.',
    headers: ['세부사업명', '날짜', '회차', '무료남', '무료여', '유료남', '유료여', '활동', '무료미상', '유료미상'],
    sample: (sampleLeafName, today) => [sampleLeafName, today, 1, 5, 3, 0, 0, '예시 메모 (필수 아님)', 0, 0],
  },
  PARTNER: {
    label: '단체',
    sub: '단체 협력 실적. 단체는 단체 관리에 미리 등록되어 있어야 합니다.',
    headers: ['세부사업명', '날짜', '회차', '단체명', '참여인원', '유료여부', '활동'],
    sample: (sampleLeafName, today) => [sampleLeafName, today, 1, '나눔의집', 10, '무료', '예시 메모 (필수 아님)'],
  },
};

function todayStr(): string {
  return toLocalDateStr();
}

export default function RecordBulkUploadModal({ open, onClose, categories, onCompleted }: Props) {
  const {
    uploadType,
    rows,
    fileName,
    parsing,
    saving,
    savedProgress,
    skipResult,
    leaves,
    errorCount,
    validCount,
    nameSet,
    nameAnswers,
    setNameAnswer,
    checkingNames,
    nameUnanswered,
    nameExcluded,
    reset,
    close,
    switchType,
    handleFile,
    parseFile,
    submit,
  } = useRecordBulkUpload({ categories, onClose, onCompleted });

  // 파일 첨부 영역에 엑셀을 끌어다 놓을 수 있게 한다.
  const { dragOver, dropProps } = useExcelDrop({
    onFile: (file) => { void parseFile(file); },
    disabled: parsing || saving,
    onInvalid: () => toast.error('엑셀 파일(.xlsx 또는 .xls)만 올릴 수 있습니다.'),
  });

  // 예시 행의 날짜 — 사업의 회계연도를 벗어나면 그대로 올렸을 때 서버가 400으로 막는다.
  const sampleDate = leaves[0] ? dateInFiscalYear(leaves[0].fiscalYear) : todayStr();

  async function downloadTemplate() {
    const meta = TYPE_META[uploadType];
    const sample = leaves[0]?.name ?? '세부사업명-예시';
    const data: Array<Array<string | number>> = [
      meta.headers,
      meta.sample(sample, sampleDate),
    ];
    const XLSX = await import('xlsx');
    const ws = XLSX.utils.aoa_to_sheet(data);
    ws['!cols'] = meta.headers.map((h) => ({ wch: Math.max(10, h.length * 2) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '실적');
    XLSX.writeFile(wb, `실적_${meta.label}_일괄업로드_${todayStr()}.xlsx`);
  }

  // 접근성 동작(Escape·포커스 트랩·포커스 복원·배경 스크롤 잠금)은 useDialog 가 맡는다.
  // early return 보다 위에 있어야 한다 — 훅 호출은 조건부일 수 없다.
  const { dialogProps, titleId, requestClose } = useDialog({
    open,
    onClose: close,
    disableClose: parsing || saving,
  });

  if (!open) return null;

  const meta = TYPE_META[uploadType];

  return (
    <div
      className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
      role="presentation"
      onClick={requestClose}
    >
      <div
        {...dialogProps}
        className={`bg-white dark:bg-surface-900 rounded-lg shadow-xl w-full ${rows.length > 0 ? 'max-w-4xl' : 'max-w-2xl'} max-h-[90vh] overflow-hidden flex flex-col`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 헤더 */}
        <div className="flex items-center justify-between px-5 py-3 bg-primary-600 text-white">
          <h2 id={titleId} className="text-base font-semibold flex items-center gap-2">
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
          {/* 중복으로 빠진 행 — 등록 직후 한 번 보여주고, 확인하면 닫는다 */}
          {skipResult && (
            <RecordBulkSkippedNotice
              added={skipResult.added}
              requested={skipResult.requested}
              skipped={skipResult.skipped}
              onClose={close}
            />
          )}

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
                      {meta.sample(leaves[0]?.name ?? '세부사업명-예시', sampleDate).map((v, i) => (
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
                  <strong>이용자번호</strong>가 있으면 그것만으로 식별됩니다. 없을 때는 <strong>이름</strong>만 입력해도 됩니다. 이름이 같거나 끝글자(A·B·숫자)만 다른 이용자가 있으면 올린 뒤 누구인지 한 번 묻습니다(<strong>생년월일</strong>을 채우면 묻지 않고 가려집니다). 유료여부는 <code className="px-1 rounded bg-surface-100 dark:bg-surface-800">유료</code>·<code className="px-1 rounded bg-surface-100 dark:bg-surface-800">무료</code>·공란(무관).
                </p>
              )}
              {uploadType === 'AGGREGATE' && (
                <p className="text-xs text-surface-500">
                  인원 칸 중 최소 1개에 숫자를 넣거나, 활동만 채워도 행 1건으로 등록됩니다. 성별을 모르는 인원은 <strong>무료미상</strong>·<strong>유료미상</strong>에 적습니다. 이 두 칸이 없는 예전 양식도 그대로 올릴 수 있습니다.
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
                data-testid="record-bulk-dropzone"
                {...dropProps}
                className={`block border-2 border-dashed rounded-lg p-6 text-center cursor-pointer transition-colors ${
                  parsing || saving
                    ? 'border-surface-300 dark:border-surface-700 opacity-50 cursor-not-allowed'
                    : dragOver
                      ? 'border-primary-500 bg-primary-50/60 dark:bg-primary-900/20'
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
                  {parsing ? '미리보기 준비 중...' : dragOver ? '여기에 놓으세요' : '파일 첨부하기'}
                </p>
                <p className="text-xs text-surface-500 mt-1">
                  .xlsx 또는 .xls 파일을 끌어다 놓거나 클릭해서 선택하세요
                  {fileName && <span className="block mt-1 text-surface-700 dark:text-surface-300">{fileName} · {rows.length}행</span>}
                </p>
              </label>
            </div>
          </div>

          {/* 동명이인 확인 — 이름만으로 사람이 정해지지 않을 때 */}
          {checkingNames && (
            <p className="text-xs text-surface-500" role="status">같은 이름의 이용자를 확인하는 중...</p>
          )}
          {nameSet && (
            <RecordBulkNameConfirm set={nameSet} answers={nameAnswers} onAnswer={setNameAnswer} disabled={saving} />
          )}

          {/* 미리보기 */}
          {rows.length > 0 && (
            <div className="border border-surface-200 dark:border-surface-700 rounded overflow-hidden">
              <div className="px-3 py-2 bg-surface-50 dark:bg-surface-800/50 border-b border-surface-200 dark:border-surface-700 flex items-center justify-between">
                <p className="text-xs text-surface-600 dark:text-surface-400">
                  정상 <strong className="text-emerald-600 dark:text-emerald-400">{validCount}</strong>행 · 오류{' '}
                  <strong className={errorCount > 0 ? 'text-rose-600 dark:text-rose-400' : ''}>{errorCount}</strong>행
                  {nameExcluded > 0 && <> · 제외 <strong>{nameExcluded}</strong>행(이 중에 없음)</>}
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
                        <th className="px-2 py-1.5 font-medium text-right">무료미상</th>
                        <th className="px-2 py-1.5 font-medium text-right">유료미상</th>
                      </>)}
                      {uploadType === 'PARTNER' && (<>
                        <th className="px-2 py-1.5 font-medium">단체명</th>
                        <th className="px-2 py-1.5 font-medium text-right">인원</th>
                        <th className="px-2 py-1.5 font-medium">유료</th>
                      </>)}
                      <th className="px-2 py-1.5 font-medium">활동</th>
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
                          <td className="px-2 py-1.5 text-right text-surface-700 dark:text-surface-300">{r.freeUnknown}</td>
                          <td className="px-2 py-1.5 text-right text-surface-700 dark:text-surface-300">{r.paidUnknown}</td>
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
                    오류가 있는 행 {errorCount}건 때문에 등록할 수 없습니다. 아래 행을 모두 고친 뒤 다시 업로드하세요.
                  </p>
                  {/* 첫 건만 보여주면 한 줄씩 고쳐 반복 업로드하게 된다 — 전부 나열한다 */}
                  <ul
                    data-testid="record-bulk-error-list"
                    className="mt-1 max-h-32 overflow-auto space-y-0.5 text-xs text-rose-600 dark:text-rose-400"
                  >
                    {rows.filter((r) => r.error).map((r) => (
                      <li key={r.rowIndex}>
                        <span className="font-mono">{r.rowIndex}행</span>: {r.error}
                      </li>
                    ))}
                  </ul>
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
            disabled={saving || rows.length === 0 || errorCount > 0 || checkingNames || nameUnanswered > 0}
            className="px-4 py-2 text-sm font-medium rounded bg-primary-600 hover:bg-primary-700 disabled:opacity-50 disabled:cursor-not-allowed text-white"
          >
            {saving
              ? savedProgress
                ? `등록 중... ${savedProgress.done.toLocaleString('ko-KR')}/${savedProgress.total.toLocaleString('ko-KR')}`
                : '등록 중...'
              : nameUnanswered > 0
                ? `누구인지 ${nameUnanswered}명 더 골라 주세요`
                : `${validCount}건 등록`}
          </button>
        </div>
      </div>
    </div>
  );
}
