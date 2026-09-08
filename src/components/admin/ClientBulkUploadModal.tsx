// xlsx는 사용 시점에 동적 import한다(초기 번들에서 제외 — excelExport.ts 패턴).
import { useRef } from 'react';
import type { useClientBulkUpload } from '../../hooks/useClientBulkUpload';
import { getClientsForExport } from '../../lib/api/clients';
import { toLocalDateStr } from '../../lib/dateUtils';
import type { ClientExtraFieldDef } from '../../types/client';
import { GENDER_LABEL } from '../../types/client';
import type { ClientNumberPolicy } from '../../lib/api/organizations';
import { useExcelDrop } from '../../hooks/useExcelDrop';
import { ID_COLUMN_HEADER } from '../../hooks/utils/clientBulkParse';
import Modal from '../common/Modal';
import { BulkPreviewView } from './ClientBulkUploadPreview';
import toast from 'react-hot-toast';

const TITLE_ID = 'client-bulk-upload-title';

type BulkUpload = ReturnType<typeof useClientBulkUpload>;

type Props = {
  bulkUpload: BulkUpload;
  policy: ClientNumberPolicy;
  /** 기관 커스텀 필드 정의 — 템플릿 열·안내에 반영 */
  extraFields: ClientExtraFieldDef[];
};

// 추가 필드 타입별 샘플 값 — 빈 틀에서 작성 형식을 보여준다.
function extraSample(def: ClientExtraFieldDef): string {
  if (def.type === 'select') return def.options?.[0] ?? '';
  if (def.type === 'number') return '0';
  if (def.type === 'date') return '2026-01-01';
  return '';
}

async function downloadTemplate(
  policy: ClientNumberPolicy,
  withExistingData: boolean,
  extraFields: ClientExtraFieldDef[],
) {
  const includeNumber = policy !== 'HIDDEN';
  const idHeader = withExistingData ? [ID_COLUMN_HEADER] : [];
  const header = [
    ...idHeader,
    '이름',
    ...(includeNumber ? ['이용자번호'] : []),
    '생년월일',
    '성별',
    '연락처',
    '주소',
    '소득구분',
    '메모',
    ...extraFields.map((f) => f.label),
  ];
  const baseSample = includeNumber
    ? [
        '홍길동',
        policy === 'MANUAL' ? '2026-001' : '',
        '1950-03-15',
        '남',
        '010-0000-0000',
        '서울특별시 강남구 …',
        '',
        '샘플 행 — 작성 후 삭제 가능',
      ]
    : ['홍길동', '1950-03-15', '남', '010-0000-0000', '서울특별시 강남구 …', '', '샘플 행 — 작성 후 삭제 가능'];
  const sampleRow = [...idHeader.map(() => ''), ...baseSample, ...extraFields.map(extraSample)];

  let aoa: (string | undefined)[][];
  let fileNameSuffix: string;
  if (withExistingData) {
    const data = await getClientsForExport();
    const existing = data.map((c) => [
      c.id,
      c.name,
      ...(includeNumber ? [c.clientNumber] : []),
      c.profile?.birthDate ? c.profile.birthDate.slice(0, 10) : '',
      c.profile?.gender ? GENDER_LABEL[c.profile.gender] : '',
      c.profile?.phone ?? '',
      c.profile?.address ?? '',
      c.profile?.incomeBracket?.name ?? '',
      c.profile?.note ?? '',
      ...extraFields.map((f) => {
        const v = c.profile?.extraValues?.[f.key];
        return v == null ? '' : String(v);
      }),
    ]);
    aoa = [header, ...existing, ...(existing.length === 0 ? [sampleRow] : [])];
    fileNameSuffix = '현재데이터포함';
  } else {
    aoa = [header, sampleRow];
    fileNameSuffix = '빈틀';
  }

  const XLSX = await import('xlsx');
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = header.map(() => ({ wch: 14 }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '이용자');
  const today = toLocalDateStr();
  XLSX.writeFile(wb, `이용자_일괄등록_${fileNameSuffix}_${today}.xlsx`);
}

export default function ClientBulkUploadModal({ bulkUpload, policy, extraFields }: Props) {
  const {
    showBulk,
    setShowBulk,
    bulkStep,
    setBulkStep,
    bulkUploading,
    bulkSubmitting,
    bulkProgress,
    bulkRows,
    bulkIssues,
    bulkPreview,
    bulkResult,
    dbDecisions,
    setDbDecisions,
    groupDecisions,
    setGroupDecisions,
    fileInputRef,
    resetBulk,
    handleBulkUpload,
    handleBulkConfirm,
  } = bulkUpload;

  // 업로드·저장 중에는 닫기를 막는다(배경 클릭·Escape·닫기 버튼 모두).
  const busy = bulkUploading || bulkSubmitting;
  const close = () => { if (!busy) { setShowBulk(false); resetBulk(); } };
  // 숨은 file input이 DOM상 먼저라 기본 자동 포커스 휴리스틱이 그쪽을 잡는다.
  // 사용자의 첫 동작은 빈 틀 내려받기다.
  const firstActionRef = useRef<HTMLButtonElement>(null);

  // 파일 첨부 영역에 엑셀을 끌어다 놓을 수 있게 한다.
  const { dragOver, dropProps } = useExcelDrop({
    onFile: (file) => { void handleBulkUpload(file); },
    disabled: bulkUploading,
    onInvalid: () => toast.error('엑셀 파일(.xlsx 또는 .xls)만 올릴 수 있습니다.'),
  });

  if (!showBulk) return null;

  return (
    <Modal
      open
      onClose={close}
      disableClose={busy}
      size={bulkStep === 'preview' ? '3xl' : 'xl'}
      // 헤더를 title로 넘기지 않는다 — 이 모달만 primary-600 색 헤더를 쓴다.
      // 대신 제목 id를 직접 연결한다.
      labelledById={TITLE_ID}
      initialFocusRef={firstActionRef}
    >
      <>
        <div className="flex items-center justify-between px-5 py-3 bg-primary-600 text-white">
          <h2 id={TITLE_ID} className="text-base font-semibold flex items-center gap-2">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            이용자 일괄 등록
            {bulkStep === 'preview' && <span className="text-xs font-normal opacity-80">· 중복 확인</span>}
            {bulkStep === 'result' && <span className="text-xs font-normal opacity-80">· 결과</span>}
          </h2>
          <button onClick={close} className="hover:bg-white/10 rounded p-1" disabled={busy} aria-label="닫기">
            ×
          </button>
        </div>

        {bulkStep === 'upload' && (
          <>
            <div className="overflow-y-auto p-5 space-y-5">
              <div className="flex gap-3">
                <span className="shrink-0 w-6 h-6 rounded-full bg-primary-600 text-white text-xs font-semibold flex items-center justify-center">1</span>
                <div className="flex-1 space-y-2">
                  <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">엑셀 파일 다운로드</p>
                  <p className="text-xs text-surface-500">처음 등록하면 <strong>빈 틀</strong>을, 기존 자료를 정리하려면 <strong>현재 데이터 포함</strong>을 받으세요.</p>
                  <p className="text-xs text-amber-600 dark:text-amber-400">
                    💡 <strong>현재 데이터 포함</strong> 파일의 맨 앞 <code className="px-1 rounded bg-surface-100 dark:bg-surface-800 text-surface-900 dark:text-surface-100">{ID_COLUMN_HEADER}</code> 열은 같은 사람을 정확히 알아보기 위한 식별값입니다. <strong>지우거나 바꾸지 마세요.</strong> 이 열이 있으면 이름·생년월일·연락처를 고쳐도 같은 이용자로 업데이트됩니다. 새 이용자는 이 칸을 비워두면 됩니다. 이 열이 채워진 행은 기존 이용자를 고치는 것이므로 생년월일이 비어 있어도 그대로 올라갑니다.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      ref={firstActionRef}
                      onClick={() => { void downloadTemplate(policy, false, extraFields); }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-primary-600 hover:bg-primary-700 text-white text-xs font-medium rounded"
                    >
                      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V3" />
                      </svg>
                      빈 틀 다운로드
                    </button>
                    <button
                      onClick={() => {
                        downloadTemplate(policy, true, extraFields).catch((err) => {
                          console.error('현재 데이터 다운로드 실패:', err);
                          toast.error('이용자 데이터를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.');
                        });
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-900 dark:text-surface-100 text-xs font-medium rounded border border-surface-300 dark:border-surface-600"
                    >
                      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V3" />
                      </svg>
                      현재 데이터 포함 다운로드
                    </button>
                  </div>
                </div>
              </div>

              <div className="border-t border-surface-200 dark:border-surface-700" />

              <div className="flex gap-3">
                <span className="shrink-0 w-6 h-6 rounded-full bg-primary-600 text-white text-xs font-semibold flex items-center justify-center">2</span>
                <div className="flex-1 space-y-2">
                  <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">엑셀에 이용자 정보 추가</p>
                  <p className="text-xs text-surface-500">각 열을 아래 형식에 맞게 작성하세요. <strong className="text-surface-900 dark:text-surface-100">이름과 생년월일은 필수</strong>입니다 — 같은 사람인지 가려내는 기준이라, 생년월일이 없는 새 이용자 행은 제외됩니다.</p>
                  <div className="overflow-x-auto border border-surface-200 dark:border-surface-700 rounded">
                    <table className="w-full text-xs">
                      <thead className="bg-surface-50 dark:bg-surface-800/50 text-surface-600 dark:text-surface-400">
                        <tr>
                          <th className="px-2 py-1.5 text-left font-medium">이름*</th>
                          <th className="px-2 py-1.5 text-left font-medium">생년월일*</th>
                          <th className="px-2 py-1.5 text-left font-medium">성별</th>
                          <th className="px-2 py-1.5 text-left font-medium">소득구분</th>
                        </tr>
                      </thead>
                      <tbody className="text-surface-700 dark:text-surface-300">
                        <tr>
                          <td className="px-2 py-1.5">홍길동</td>
                          <td className="px-2 py-1.5">1950-03-15</td>
                          <td className="px-2 py-1.5">남</td>
                          <td className="px-2 py-1.5">수급</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <p className="text-xs text-surface-500">
                    성별: <code className="px-1 rounded bg-surface-100 dark:bg-surface-800 text-surface-900 dark:text-surface-100">남</code> / <code className="px-1 rounded bg-surface-100 dark:bg-surface-800 text-surface-900 dark:text-surface-100">여</code> / <code className="px-1 rounded bg-surface-100 dark:bg-surface-800 text-surface-900 dark:text-surface-100">기타</code> · 소득구분은 마스터에 등록된 이름과 정확히 일치해야 매칭됩니다. 행정동은 주소를 입력하면 등록 후 개별 편집에서 보정합니다.
                  </p>
                  {extraFields.length > 0 && (
                    <p className="text-xs text-surface-500">
                      기관 추가 필드 열: {extraFields.map((f) => f.label).join(' · ')} — 맨 뒤에 추가되어 있습니다.
                      선택형 필드는 설정된 보기 값과 정확히 일치해야 저장됩니다
                      {(() => {
                        const sel = extraFields.find((f) => f.type === 'select' && f.options && f.options.length > 0);
                        return sel ? <> (예: {sel.label} → {sel.options!.join(' / ')})</> : null;
                      })()}
                      . 날짜는 <code className="px-1 rounded bg-surface-100 dark:bg-surface-800 text-surface-900 dark:text-surface-100">YYYY-MM-DD</code> 형식입니다.
                    </p>
                  )}
                  <p className="text-xs text-primary-700 dark:text-primary-300">
                    💡 <strong>이름 + 생년월일 + 연락처</strong>가 같으면 중복으로 묶입니다. 파일 첨부 후 직접 확인하고 등록 여부를 결정할 수 있습니다.
                  </p>
                  {policy === 'MANUAL' && (
                    <p className="text-xs text-amber-600 dark:text-amber-400">
                      현재 기관 정책: 이용자번호 <strong>수동 입력 필수</strong> — 이용자번호 칸이 비어있는 행은 건너뜁니다.
                    </p>
                  )}
                  {policy === 'HIDDEN' && (
                    <p className="text-xs text-surface-500">
                      현재 기관 정책: 이용자번호 <strong>사용 안 함</strong> — 엑셀에 이용자번호 열은 포함되지 않습니다.
                    </p>
                  )}
                </div>
              </div>

              <div className="border-t border-surface-200 dark:border-surface-700" />

              <div className="flex gap-3">
                <span className="shrink-0 w-6 h-6 rounded-full bg-primary-600 text-white text-xs font-semibold flex items-center justify-center">3</span>
                <div className="flex-1 space-y-2">
                  <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">엑셀 파일 업로드</p>
                  <label
                    data-testid="client-bulk-dropzone"
                    {...dropProps}
                    className={`block border-2 border-dashed rounded-lg p-6 text-center cursor-pointer transition-colors ${
                      bulkUploading
                        ? 'border-surface-300 dark:border-surface-700 opacity-50 cursor-not-allowed'
                        : dragOver
                          ? 'border-primary-500 bg-primary-50/60 dark:bg-primary-900/20'
                          : 'border-surface-300 dark:border-surface-600 hover:border-primary-500 hover:bg-primary-50/30 dark:hover:bg-primary-900/10'
                    }`}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".xlsx,.xls"
                      disabled={bulkUploading}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleBulkUpload(f);
                      }}
                      className="hidden"
                    />
                    {/* 파일을 읽는 동안에는 화살표 대신 스피너 — 진행 중임을 눈으로 알 수 있게. */}
                    {bulkUploading ? (
                      <span className="spinner w-8 h-8 mx-auto mb-2 block" aria-hidden="true" />
                    ) : (
                      <svg className="w-8 h-8 mx-auto text-surface-400 mb-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5-5m0 0l5 5m-5-5v12" />
                      </svg>
                    )}
                    <p className="text-sm font-medium text-surface-700 dark:text-surface-300">
                      {bulkUploading
                        ? bulkProgress
                          ? `미리보기 준비 중... ${bulkProgress.done}/${bulkProgress.total}`
                          : '미리보기 준비 중...'
                        : dragOver
                          ? '여기에 놓으세요'
                          : '파일 첨부하기'}
                    </p>
                    <p className="text-xs text-surface-500 mt-1">
                      {bulkUploading && bulkProgress
                        ? '인원이 많아 나눠서 확인하고 있습니다. 잠시만 기다려주세요.'
                        : '.xlsx 또는 .xls 파일을 끌어다 놓거나 클릭해서 선택하세요 (인원 제한 없음 · 대량은 자동 분할)'}
                    </p>
                  </label>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 px-5 py-3 border-t border-surface-200 dark:border-surface-700">
              <button
                onClick={() => { if (!bulkUploading) { setShowBulk(false); resetBulk(); } }}
                disabled={bulkUploading}
                className="px-4 py-2 bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 disabled:opacity-50 text-surface-900 dark:text-surface-100 text-sm font-medium rounded"
              >
                닫기
              </button>
            </div>
          </>
        )}

        {bulkStep === 'preview' && bulkPreview && (
          <BulkPreviewView
            preview={bulkPreview}
            rows={bulkRows}
            dbDecisions={dbDecisions}
            setDbDecisions={setDbDecisions}
            groupDecisions={groupDecisions}
            setGroupDecisions={setGroupDecisions}
            submitting={bulkSubmitting}
            progress={bulkProgress}
            issues={bulkIssues}
            onBack={() => setBulkStep('upload')}
            onConfirm={handleBulkConfirm}
          />
        )}

        {bulkStep === 'result' && bulkResult && (
          <>
            <div className="overflow-y-auto p-5 space-y-3">
              <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">등록 결과</p>
              <div className="grid grid-cols-3 gap-2">
                <div className="bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-300 rounded px-3 py-2">
                  <p className="text-xs">성공</p>
                  <p className="text-lg font-semibold">{bulkResult.successCount}명</p>
                </div>
                <div className="bg-surface-100 dark:bg-surface-800 text-surface-700 dark:text-surface-300 rounded px-3 py-2">
                  <p className="text-xs">건너뜀</p>
                  <p className="text-lg font-semibold">{bulkResult.skippedCount}건</p>
                </div>
                <div className="bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-300 rounded px-3 py-2">
                  <p className="text-xs">실패</p>
                  <p className="text-lg font-semibold">{bulkResult.failedCount}건</p>
                </div>
              </div>
              {bulkResult.success.length > 0 && (
                <div className="text-xs text-surface-600 dark:text-surface-400">
                  신규 {bulkResult.success.filter((s) => s.action === 'create').length}명 ·
                  정보 업데이트 {bulkResult.success.filter((s) => s.action === 'updateExisting').length}명
                </div>
              )}
              {bulkResult.failed.length > 0 && (
                <div className="max-h-40 overflow-y-auto bg-surface-50 dark:bg-surface-800/50 rounded p-2 text-xs space-y-1">
                  {bulkResult.failed.map((f, i) => (
                    <p key={i} className="text-red-700 dark:text-red-300">
                      행 {f.row} ({f.name || '이름 없음'}): {f.reason}
                    </p>
                  ))}
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 px-5 py-3 border-t border-surface-200 dark:border-surface-700">
              <button
                onClick={() => { setShowBulk(false); resetBulk(); }}
                className="px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium rounded"
              >
                닫기
              </button>
            </div>
          </>
        )}
      </>
    </Modal>
  );
}
