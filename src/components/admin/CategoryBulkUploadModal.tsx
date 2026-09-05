/**
 * CategoryBulkUploadModal — 사업 엑셀 일괄 업로드 창
 *
 * CategoryTreeManager 안에 235줄짜리 JSX로 들어 있던 것을 그대로 옮겼다.
 * 3단계 안내(템플릿 내려받기 → 작성 → 업로드)와 결과 요약이 한 흐름이라
 * 화면 쪽에는 열림 여부만 남는다.
 *
 * 이 모달은 common/Modal 프리미티브를 쓰지 않는다 — 배경·애니메이션이 달라 갈아끼우면
 * 눈에 보이는 디자인이 바뀐다. 대신 접근성 동작만 useDialog 로 가져온다(2026-09-05).
 */
import CategoryBulkAssignSection from './CategoryBulkAssignSection';
import { useDialog } from '../../hooks/useDialog';
import type { useCategoryBulkUpload } from '../../hooks/useCategoryBulkUpload';
import type { useCategoryBulkAssign } from '../../hooks/useCategoryBulkAssign';

interface Props {
  year: number;
  levelLabels: string[];
  maxLevel: number;
  labelOf: (level: number) => string;
  bulkUpload: ReturnType<typeof useCategoryBulkUpload>;
  bulkAssign: ReturnType<typeof useCategoryBulkAssign>;
  onDownloadTemplate: (withExistingData: boolean) => void;
}

export default function CategoryBulkUploadModal({
  year,
  levelLabels,
  maxLevel,
  labelOf,
  bulkUpload,
  bulkAssign,
  onDownloadTemplate,
}: Props) {
  const {
    showBulkUpload,
    setShowBulkUpload,
    bulkUploading,
    bulkResult,
    fileInputRef,
    resetBulkUpload,
    handleBulkUploadFile,
    overwriteExisting,
    setOverwriteExisting,
  } = bulkUpload;

  const closeAll = () => { setShowBulkUpload(false); resetBulkUpload(); bulkAssign.reset(); };

  // 훅은 아래 early return 보다 위에 있어야 한다 — 훅 호출은 조건부일 수 없다.
  const { dialogProps, titleId, requestClose } = useDialog({
    open: showBulkUpload,
    onClose: closeAll,
    disableClose: bulkUploading,
  });

  if (!showBulkUpload) return null;

  return (
    <div
      className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
      role="presentation"
      onClick={requestClose}
    >
      <div
        {...dialogProps}
        className="relative bg-white dark:bg-surface-900 rounded-lg shadow-xl w-full max-w-xl max-h-[90vh] overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 업로드 중 오버레이 */}
        {bulkUploading && (
          <div
            className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-white/70 dark:bg-surface-900/70 backdrop-blur-sm"
            role="status"
            aria-live="polite"
          >
            <svg className="w-10 h-10 text-primary-600 dark:text-primary-400 animate-spin" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
            </svg>
            <p className="text-sm font-medium text-surface-900 dark:text-surface-100">엑셀 파일 처리 중…</p>
            <p className="text-xs text-surface-500">건수가 많으면 시간이 다소 걸릴 수 있습니다.</p>
          </div>
        )}

        <div className="flex items-center justify-between px-5 py-3 bg-primary-600 text-white">
          <h2 id={titleId} className="text-base font-semibold flex items-center gap-2">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5-5m0 0l5 5m-5-5v12" />
            </svg>
            사업 일괄 업로드 · {year}년도
            {bulkResult && <span className="text-xs font-normal opacity-80">· 결과</span>}
          </h2>
          <button
            onClick={() => { if (!bulkUploading) { setShowBulkUpload(false); resetBulkUpload(); bulkAssign.reset(); } }}
            className="hover:bg-white/10 rounded p-1"
            disabled={bulkUploading}
            aria-label="닫기"
          >
            ×
          </button>
        </div>

        {!bulkResult ? (
          <div className="overflow-y-auto p-5 space-y-5">
            <div className="flex gap-3">
              <span className="shrink-0 w-6 h-6 rounded-full bg-primary-600 text-white text-xs font-semibold flex items-center justify-center">1</span>
              <div className="flex-1 space-y-2">
                <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">엑셀 파일 다운로드</p>
                <p className="text-xs text-surface-500">처음 등록하면 <strong>빈 틀</strong>을, 기존 자료를 정리하려면 <strong>현재 데이터 포함</strong>을 받으세요.</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => onDownloadTemplate(false)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-primary-600 hover:bg-primary-700 text-white text-xs font-medium rounded"
                  >
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V3" />
                    </svg>
                    빈 틀 다운로드
                  </button>
                  <button
                    onClick={() => onDownloadTemplate(true)}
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
                <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">엑셀에 사업 정보 추가</p>
                <p className="text-xs text-surface-500">
                  <strong className="text-surface-900 dark:text-surface-100">{labelOf(1)}은(는) 필수</strong>입니다. 같은 경로의 사업이 이미 있으면 건너뜁니다(아래 3단계에서 <strong>덮어쓰기</strong>를 켜면 기존 값 수정).
                </p>
                <div className="overflow-x-auto border border-surface-200 dark:border-surface-700 rounded">
                  <table className="w-full text-xs">
                    <thead className="bg-surface-50 dark:bg-surface-800/50 text-surface-600 dark:text-surface-400">
                      <tr>
                        {levelLabels.map((l, i) => (
                          <th key={i} className="px-2 py-1.5 text-left font-medium">
                            {l}{i === 0 && '*'}
                          </th>
                        ))}
                        <th className="px-2 py-1.5 text-left font-medium">무료/유료</th>
                        <th className="px-2 py-1.5 text-left font-medium">목표 회수</th>
                        <th className="px-2 py-1.5 text-left font-medium">목표 실인원</th>
                        <th className="px-2 py-1.5 text-left font-medium">목표 연인원</th>
                        <th className="px-2 py-1.5 text-left font-medium">상태</th>
                      </tr>
                    </thead>
                    <tbody className="text-surface-700 dark:text-surface-300">
                      <tr>
                        {['교육사업', '평생교육', '어학교실', '한글교실', '기초반'].slice(0, maxLevel).map((v, i) => (
                          <td key={i} className="px-2 py-1.5">{v}</td>
                        ))}
                        <td className="px-2 py-1.5">무료</td>
                        <td className="px-2 py-1.5">50</td>
                        <td className="px-2 py-1.5">20</td>
                        <td className="px-2 py-1.5">600</td>
                        <td className="px-2 py-1.5">활성</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <p className="text-xs text-surface-500">
                  목표 회수·실인원·연인원 열은 숫자만 입력하세요 (비워두면 미설정).
                </p>
                <p className="text-xs text-surface-500">
                  무료/유료 열에는 <strong>무료</strong> 또는 <strong>유료</strong>를 입력하세요 (비워두면 무관).
                </p>
                <p className="text-xs text-surface-500">
                  상태 열에는 <strong>활성</strong> 또는 <strong>비활성</strong>을 입력하세요 (비워두면 활성).
                </p>
              </div>
            </div>

            <div className="border-t border-surface-200 dark:border-surface-700" />

            <div className="flex gap-3">
              <span className="shrink-0 w-6 h-6 rounded-full bg-primary-600 text-white text-xs font-semibold flex items-center justify-center">3</span>
              <div className="flex-1 space-y-2">
                <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">엑셀 파일 업로드</p>

                {/* 담당 지정 — 등록하면서 담당팀·담당자를 같이 넣는다 */}
                <CategoryBulkAssignSection
                  assign={bulkAssign}
                  levelLabel={labelOf(1)}
                  disabled={bulkUploading}
                />

                {/* 추경 등 기존 사업 값 수정용 — upsert 모드 토글 */}
                <label className="flex items-start gap-2.5 p-3 rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/20 cursor-pointer">
                  <input
                    type="checkbox"
                    className="mt-0.5 w-4 h-4 rounded border-surface-300 dark:border-surface-600 text-primary-600 focus:ring-primary-500"
                    checked={overwriteExisting}
                    disabled={bulkUploading}
                    onChange={(e) => setOverwriteExisting(e.target.checked)}
                  />
                  <span className="text-xs text-surface-700 dark:text-surface-300">
                    <strong className="text-surface-900 dark:text-surface-100">기존 사업 값도 함께 수정(덮어쓰기)</strong>
                    <br />
                    추경처럼 이미 등록된 사업의 목표치·무료유료·상태를 바꿀 때 체크하세요. 체크하면 같은 경로의 기존 사업은 건너뛰지 않고 <strong>값이 채워진 칸으로 덮어씁니다</strong> (빈 칸은 그대로 유지). 이름(단계) 열은 사업을 찾는 기준이라 바뀌지 않습니다.
                  </span>
                </label>

                <label
                  className={`block border-2 border-dashed rounded-lg p-6 text-center cursor-pointer transition-colors ${
                    bulkUploading
                      ? 'border-surface-300 dark:border-surface-700 opacity-50 cursor-not-allowed'
                      : 'border-surface-300 dark:border-surface-600 hover:border-primary-500 hover:bg-primary-50/30 dark:hover:bg-primary-900/10'
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls"
                    disabled={bulkUploading}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void handleBulkUploadFile(file);
                    }}
                    className="sr-only"
                  />
                  <svg className="w-8 h-8 text-surface-400 mx-auto mb-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
                  </svg>
                  <p className="text-sm font-medium text-surface-700 dark:text-surface-300">
                    {bulkUploading ? '업로드 중...' : '클릭하여 엑셀 파일 선택'}
                  </p>
                  <p className="text-xs text-surface-500 mt-1">.xlsx 또는 .xls</p>
                </label>
              </div>
            </div>
          </div>
        ) : (
          <div className="overflow-y-auto p-5 space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-lg border border-surface-200 dark:border-surface-700 p-3 text-center">
                <p className="text-xs text-surface-500">신규 등록</p>
                <p className="text-2xl font-semibold text-primary-600 dark:text-primary-400">
                  {bulkResult.success.filter((s) => s.action === 'create').length}
                </p>
              </div>
              <div className="rounded-lg border border-surface-200 dark:border-surface-700 p-3 text-center">
                <p className="text-xs text-surface-500">수정</p>
                <p className={`text-2xl font-semibold ${bulkResult.updatedCount > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-surface-400'}`}>
                  {bulkResult.updatedCount}
                </p>
              </div>
              <div className="rounded-lg border border-surface-200 dark:border-surface-700 p-3 text-center">
                <p className="text-xs text-surface-500">건너뜀</p>
                <p className="text-2xl font-semibold text-surface-600 dark:text-surface-300">{bulkResult.skippedCount}</p>
              </div>
              <div className="rounded-lg border border-surface-200 dark:border-surface-700 p-3 text-center">
                <p className="text-xs text-surface-500">실패</p>
                <p className={`text-2xl font-semibold ${bulkResult.failedCount > 0 ? 'text-red-600 dark:text-red-400' : 'text-surface-400'}`}>
                  {bulkResult.failedCount}
                </p>
              </div>
            </div>

            {bulkResult.failed.length > 0 && (
              <div className="border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/20 rounded-md p-3">
                <p className="text-xs font-semibold text-red-700 dark:text-red-300 mb-2">실패한 행</p>
                <ul className="text-xs text-red-700 dark:text-red-300 space-y-1 max-h-48 overflow-y-auto">
                  {bulkResult.failed.map((f) => (
                    <li key={f.row}>
                      행 {f.row} · {f.name} — {f.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex gap-2 justify-end pt-2">
              <button
                onClick={() => { setShowBulkUpload(false); resetBulkUpload(); bulkAssign.reset(); }}
                className="px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium rounded"
              >
                닫기
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
