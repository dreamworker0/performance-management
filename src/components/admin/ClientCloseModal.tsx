import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import Modal from '../common/Modal';

type Props = {
  open: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void>;
  /** 일괄 종결 등 대상이 여러 명일 때 제목·안내를 바꿔 쓴다. */
  title?: string;
  description?: string;
};

export default function ClientCloseModal({
  open,
  onClose,
  onConfirm,
  title = '이용자 종결',
  description = '종결된 이용자는 새 출석부에 노출되지 않지만, 과거 실적은 그대로 보존됩니다.',
}: Props) {
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // 모달이 열릴 때마다 사유 입력값을 초기화한다.
  useEffect(() => {
    if (open) setReason('');
  }, [open]);

  function close() {
    setReason('');
    onClose();
  }

  async function handleConfirm() {
    const trimmed = reason.trim();
    if (!trimmed) {
      toast.error('종결 사유를 입력해주세요.');
      return;
    }
    setSubmitting(true);
    try {
      await onConfirm(trimmed);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal open={open} onClose={close} title={title} size="md" disableClose={submitting}>
      <div className="p-6">
        <p className="text-sm text-surface-600 dark:text-surface-400 mb-4">{description}</p>
        <div>
          <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">
            종결 사유 *
          </label>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            autoFocus
            maxLength={200}
            placeholder="예: 타지역 전출, 사망, 본인 요청 등"
            className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-surface-900 dark:text-surface-100"
          />
        </div>
        <div className="flex gap-2 justify-end pt-4">
          <button
            onClick={close}
            disabled={submitting}
            className="px-4 py-2 bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 disabled:opacity-50 text-sm font-medium rounded"
          >
            취소
          </button>
          <button
            onClick={handleConfirm}
            disabled={submitting}
            className="px-4 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-sm font-medium rounded"
          >
            {submitting ? '처리 중...' : '종결 처리'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
