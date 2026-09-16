/**
 * 내보내기 사유를 받는 모달.
 *
 * 이용자 이름·이용자번호가 담긴 파일이 기관 밖으로 나가는 경로에는 사유가 남아야 한다.
 * 나중에 유출 의심이 있어도 "누가 언제 왜"가 없으면 경위를 되짚을 수 없다.
 * 사유 검사는 서버도 한다 — 화면에서만 물으면 요청을 직접 불러 건너뛸 수 있다.
 *
 * 통계 머리글의 실적 엑셀과 사업별 참여자 명단이 같은 창을 쓴다.
 */
import { useState } from 'react';
import Modal from '../common/Modal';

const MIN_REASON = 2;

export default function ExportReasonModal({
  open,
  title,
  description,
  footnote,
  busy = false,
  onClose,
  onSubmit,
}: {
  open: boolean;
  title: string;
  /** 무엇이 내려가는지 한 줄. */
  description: string;
  /** 기간·보관 위치 같은 부가 설명. */
  footnote?: string;
  busy?: boolean;
  onClose: () => void;
  onSubmit: (reason: string) => void;
}) {
  const [reason, setReason] = useState('');

  function close() {
    if (busy) return;
    setReason('');
    onClose();
  }

  return (
    <Modal open={open} onClose={close} disableClose={busy} size="md" title={title}>
      <div className="p-5 space-y-3">
        <p className="text-sm text-surface-600 dark:text-surface-300">{description}</p>
        <label className="block">
          <span className="text-xs font-semibold text-surface-500 dark:text-surface-400">
            사유 <span className="text-red-500">*</span>
          </span>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={200}
            rows={3}
            placeholder="예) 구청 분기 보고 제출, 본인 요청 자료 제공"
            aria-label="내보내기 사유"
            className="mt-1 w-full px-2 py-1.5 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          />
        </label>
        {footnote && (
          <p className="text-xs text-surface-500 dark:text-surface-400">{footnote}</p>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={close}
            disabled={busy}
            className="px-4 py-2 text-sm font-medium rounded border border-surface-300 dark:border-surface-600 text-surface-700 dark:text-surface-200 hover:bg-surface-100 dark:hover:bg-surface-800 disabled:opacity-50"
          >
            취소
          </button>
          <button
            type="button"
            onClick={() => onSubmit(reason.trim())}
            disabled={busy || reason.trim().length < MIN_REASON}
            className="px-4 py-2 text-sm font-medium rounded bg-primary-600 hover:bg-primary-700 disabled:bg-surface-300 dark:disabled:bg-surface-700 disabled:text-surface-500 text-white"
          >
            {busy ? '내보내는 중…' : '내보내기'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
