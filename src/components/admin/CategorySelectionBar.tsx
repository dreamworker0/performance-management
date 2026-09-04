/**
 * CategorySelectionBar — 사업을 다중 선택했을 때 뜨는 액션 바
 *
 * 선택 해제 · 선택 수정 · 선택 삭제. 관리자만 본다(호출부가 판단).
 */
interface Props {
  count: number;
  deleting: boolean;
  /** 삭제 또는 수정이 진행 중이면 세 버튼 모두 잠근다 */
  busy: boolean;
  onClear: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

export default function CategorySelectionBar({ count, deleting, busy, onClear, onEdit, onDelete }: Props) {
  return (
  <div className="flex items-center justify-between gap-3 flex-wrap px-4 py-2.5 rounded-lg border border-primary-200 dark:border-primary-800 bg-primary-50 dark:bg-primary-900/20">
    <span className="text-sm font-medium text-primary-700 dark:text-primary-300">
      {count}개 사업 선택됨
    </span>
    <div className="flex items-center gap-2">
      <button
        onClick={onClear}
        disabled={busy}
        className="px-3 py-1.5 text-sm font-medium rounded border border-surface-300 dark:border-surface-600 text-surface-700 dark:text-surface-200 hover:bg-surface-100 dark:hover:bg-surface-800 disabled:opacity-50"
      >
        선택 해제
      </button>
      <button
        onClick={onEdit}
        disabled={busy}
        className="inline-flex items-center gap-1.5 px-4 py-1.5 text-sm font-medium rounded border border-primary-300 dark:border-primary-700 text-primary-700 dark:text-primary-300 bg-white dark:bg-surface-900 hover:bg-primary-50 dark:hover:bg-primary-900/20 disabled:opacity-50"
      >
        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
        </svg>
        선택 수정
      </button>
      <button
        onClick={onDelete}
        disabled={busy}
        className="inline-flex items-center gap-1.5 px-4 py-1.5 text-sm font-medium rounded bg-red-600 hover:bg-red-700 text-white disabled:opacity-50"
      >
        {deleting ? (
          <>
            <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
            </svg>
            삭제 중...
          </>
        ) : (
          <>
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
            </svg>
            선택 삭제
          </>
        )}
      </button>
    </div>
  </div>
  );
}
