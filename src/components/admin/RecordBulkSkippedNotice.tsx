import type { BulkSkippedRow } from '../../lib/api/performance';

/**
 * 일괄 등록에서 중복이라 빠진 행을 알려주는 안내.
 *
 * 예전에는 60행을 올려 55건만 등록돼도 화면에는 "55건 등록"만 떠서, 어느 5건이
 * 왜 빠졌는지 알 수 없었다. 무엇이 왜 빠졌는지 행 단위로 보여준다.
 */
export default function RecordBulkSkippedNotice({
  added,
  requested,
  skipped,
  onClose,
}: {
  added: number;
  requested: number;
  skipped: BulkSkippedRow[];
  onClose: () => void;
}) {
  return (
    <div className="border border-amber-200 dark:border-amber-800/50 rounded-lg bg-amber-50/60 dark:bg-amber-900/15 p-4 space-y-2">
      <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">
        {requested}건 중 {added}건 등록 · {skipped.length}건은 중복이라 제외했습니다
      </p>
      <p className="text-xs text-amber-800/80 dark:text-amber-300/80">
        같은 이용자·단체가 같은 사업·날짜·회차로 이미 등록돼 있으면 다시 등록하지 않습니다.
        다시 넣어야 한다면 회차를 다르게 하거나, 실적 입력에서 기존 건을 지운 뒤 등록하세요.
      </p>
      <ul className="max-h-48 overflow-y-auto space-y-0.5 text-xs text-surface-700 dark:text-surface-300">
        {skipped.map((s) => (
          <li key={`${s.index}-${s.reason}`}>
            <span className="font-medium">{s.rowNo}행</span> · {s.label}
            <span className="ml-1 text-amber-700 dark:text-amber-400">({s.reason})</span>
          </li>
        ))}
      </ul>
      <div className="flex justify-end pt-1">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 text-sm font-medium rounded bg-primary-600 hover:bg-primary-700 text-white"
        >
          확인
        </button>
      </div>
    </div>
  );
}
