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
import Modal from '../common/Modal';
import RecordBulkSkippedNotice from './RecordBulkSkippedNotice';
import { useRecordBulkRegister, normalizePaidText, type UploadType } from '../../hooks/useRecordBulkRegister';
import type { CategoryNode } from '../../types/category';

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
    deleteRow,
    addRows,
    handlePaste,
    handleSubmit,
    close,
  } = useRecordBulkRegister({ categories, onClose, onCompleted });

  if (!open) return null;

  return (
    <Modal
      open={open}
      onClose={close}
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
