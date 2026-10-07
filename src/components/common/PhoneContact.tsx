/**
 * PhoneContact — 연락처 표시 + 전화·문자 바로가기.
 *
 * 현장 직원이 폰으로 상세 화면을 볼 때 번호를 복사하지 않고 바로 걸 수 있게 한다.
 * - 버튼은 터치 기기(pointer: coarse)에서만 보인다. PC에서 `tel:`을 누르면
 *   '휴대폰과 연결'·Skype 선택창이 떠서 오히려 방해가 된다.
 * - 문자 버튼은 휴대폰 번호일 때만 둔다(유선·대표번호는 문자를 못 받는다).
 * - `tel:`은 누르는 즉시 걸리지 않는다 — iOS는 확인창, Android는 다이얼러가 먼저 뜬다.
 */
import { PhoneIcon, ChatIcon } from '../icons';
import { toDialableNumber, isMobileNumber } from '../../lib/phone';

const ACTION_BASE =
  'inline-flex items-center justify-center min-w-12 min-h-12 rounded-xl transition-colors focus:outline-none focus:ring-2 focus:ring-offset-2 dark:focus:ring-offset-surface-900';

export default function PhoneContact({ phone }: { phone: string | null | undefined }) {
  const value = phone?.trim();
  if (!value) return <>-</>;

  const dialable = toDialableNumber(value);
  return (
    <div>
      <span>{value}</span>
      {dialable && (
        <div className="hidden pointer-coarse:flex gap-2 mt-1.5">
          <a
            href={`tel:${dialable}`}
            aria-label={`${value}로 전화 걸기`}
            className={`${ACTION_BASE} bg-primary-50 text-primary-700 hover:bg-primary-100 focus:ring-primary-500 dark:bg-primary-900/30 dark:text-primary-300 dark:hover:bg-primary-900/50`}
          >
            <PhoneIcon className="w-5 h-5" aria-hidden="true" />
          </a>
          {isMobileNumber(dialable) && (
            <a
              href={`sms:${dialable}`}
              aria-label={`${value}로 문자 보내기`}
              className={`${ACTION_BASE} bg-accent-50 text-accent-700 hover:bg-accent-100 focus:ring-accent-500 dark:bg-accent-900/30 dark:text-accent-300 dark:hover:bg-accent-900/50`}
            >
              <ChatIcon className="w-5 h-5" aria-hidden="true" />
            </a>
          )}
        </div>
      )}
    </div>
  );
}
