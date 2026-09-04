/**
 * CategoryTreeHeader — 사업 관리 화면 제목줄
 *
 * 제목·범위 뱃지·회계연도 선택과 관리자 전용 버튼 셋(일괄 업로드 / 일괄 등록 /
 * 사업 목록 추가). 화면 본문과 섞여 있을 이유가 없어 떼어 냈다.
 */
interface Props {
  /** 현재 탭에 맞춘 뱃지 — '사업 단위' · '내 담당' · '담당 없음' */
  badgeLabel: string;
  badgeCount: number;
  year: number;
  availableYears: number[];
  onYearChange: (year: number) => void;
  /** 트리 골격을 바꾸는 버튼 셋은 관리자에게만 보인다 */
  isAdmin: boolean;
  onOpenBulkUpload: () => void;
  onOpenBulkRegister: () => void;
  onOpenCreate: () => void;
}

export default function CategoryTreeHeader({
  badgeLabel,
  badgeCount,
  year,
  availableYears,
  onYearChange,
  isAdmin,
  onOpenBulkUpload,
  onOpenBulkRegister,
  onOpenCreate,
}: Props) {
  return (
  <div className="flex items-center justify-between flex-wrap gap-2">
    <div className="flex items-center gap-2">
      <h1 className="text-xl font-semibold text-surface-900 dark:text-surface-100">사업 관리</h1>
      <span className="text-xs px-2 py-0.5 rounded-full bg-primary-100 text-primary-700 dark:bg-primary-900/30 dark:text-primary-300">
        {badgeLabel}: {badgeCount}개
      </span>
      <span className="text-xs text-surface-500">· {year}년도 기준</span>
    </div>
    <div className="flex items-center gap-2">
      <select
        value={year}
        onChange={(e) => onYearChange(Number(e.target.value))}
        className="px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
        aria-label="회계연도 선택"
      >
        {availableYears.map((y) => (
          <option key={y} value={y}>{y}년</option>
        ))}
      </select>
      {isAdmin && (
        <>
          <button
            onClick={onOpenBulkUpload}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-900 dark:text-surface-100 text-sm font-medium rounded border border-surface-300 dark:border-surface-600"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5-5m0 0l5 5m-5-5v12" />
            </svg>
            일괄 업로드
          </button>
          <button
            onClick={onOpenBulkRegister}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-900 dark:text-surface-100 text-sm font-medium rounded border border-surface-300 dark:border-surface-600"
            title="표에 직접 입력하거나 엑셀에서 셀 단위로 붙여넣기"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            일괄 등록
          </button>
          <button
            onClick={onOpenCreate}
            className="px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium rounded"
          >
            + 사업 목록 추가
          </button>
        </>
      )}
    </div>
  </div>
  );
}
