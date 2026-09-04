/**
 * CategoryBulkDeleteResultModal — 일괄 삭제에서 건너뛴 사업을 사유와 함께 보여준다
 *
 * 전부 지워졌으면 띄우지 않는다(호출부가 skippedCount로 판단). 삭제가 "조용히
 * 일부만" 되는 것이 가장 나쁜 결과라, 남은 것과 그 이유를 반드시 화면에 남긴다.
 */
import { Modal } from './CategoryTreeHelpers';
import type { BulkDeleteCategoriesResult } from '../../lib/api/categories';

interface Props {
  result: BulkDeleteCategoriesResult;
  onClose: () => void;
}

export default function CategoryBulkDeleteResultModal({ result: bulkDeleteResult, onClose: resetBulkDeleteResult }: Props) {
  return (
      <Modal
        title="일괄 삭제 결과"
        subtitle={`${bulkDeleteResult.deletedCount}건 삭제 · ${bulkDeleteResult.skippedCount}건 건너뜀`}
        maxWidth="max-w-lg"
        onClose={resetBulkDeleteResult}
      >
        <div className="space-y-3">
          <p className="text-sm text-surface-600 dark:text-surface-400">
            아래 사업은 삭제되지 않았습니다. 실적·출석부 등록 명단·하위 항목이 있는 사업은 자료 보호를 위해 삭제할 수 없습니다.
          </p>
          <ul className="text-xs space-y-1.5 max-h-72 overflow-y-auto border border-surface-200 dark:border-surface-700 rounded-md p-2.5">
            {bulkDeleteResult.skipped.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3">
                <span className="font-medium text-surface-800 dark:text-surface-200 truncate">{s.name}</span>
                <span className="text-surface-500 dark:text-surface-400 shrink-0">{s.reason}</span>
              </li>
            ))}
          </ul>
          <div className="flex justify-end pt-1">
            <button
              onClick={resetBulkDeleteResult}
              className="px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium rounded"
            >
              확인
            </button>
          </div>
        </div>
      </Modal>
  );
}
