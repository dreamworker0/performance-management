/**
 * 실적 일괄 업로드 — "같은 사람인가요?" 확인.
 *
 * 엑셀의 이름만으로 사람이 정해지지 않을 때(같은 이름이 여럿이거나 '홍길동A'처럼 끝글자만 다를 때)
 * 이름당 한 번 후보를 보여 주고 고르게 한다. 고른 답은 그 이름의 모든 행에 적용된다.
 * 연락처는 끝 4자리만 보여 준다 — 이 화면은 직원 권한도 쓴다.
 */
import { NONE_OF_THESE, type NameQuestionSet } from '../../hooks/utils/recordBulkNameConfirm';

interface Props {
  set: NameQuestionSet;
  answers: Record<string, string>;
  onAnswer: (key: string, clientNumber: string) => void;
  disabled?: boolean;
}

export default function RecordBulkNameConfirm({ set, answers, onAnswer, disabled }: Props) {
  if (set.questions.length === 0) return null;
  const unanswered = set.questions.filter((q) => !answers[q.key]).length;

  return (
    <section
      data-testid="record-bulk-name-confirm"
      className="border border-amber-300 dark:border-amber-700/60 rounded overflow-hidden"
    >
      <div className="px-3 py-2 bg-amber-50 dark:bg-amber-900/20 border-b border-amber-200 dark:border-amber-800/50">
        <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
          같은 사람인지 확인해 주세요 ({set.questions.length}명)
        </p>
        <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5">
          이름이 같거나 끝글자(A·B·숫자)만 다른 이용자가 있습니다. 이름마다 한 번 고르면 그 이름의 모든 행에 적용됩니다.
          {unanswered > 0 && <strong> 아직 {unanswered}명을 고르지 않았습니다.</strong>}
        </p>
      </div>

      <ul className="max-h-80 overflow-auto divide-y divide-surface-100 dark:divide-surface-800">
        {set.questions.map((q) => {
          const groupName = `name-confirm-${q.key}`;
          return (
            <li key={q.key} className="px-3 py-3">
              <p className="text-sm text-surface-900 dark:text-surface-100">
                엑셀의 <strong>{q.name}</strong>
                {q.birthDate && <span className="text-surface-500"> ({q.birthDate})</span>}
                <span className="text-xs text-surface-500"> · {q.rowIndexes.length}행 ({q.rowIndexes.slice(0, 5).join(', ')}{q.rowIndexes.length > 5 ? ' …' : ''}행)</span>
              </p>
              <div role="radiogroup" aria-label={`${q.name} — 누구인가요?`} className="mt-2 grid gap-1.5">
                {q.candidates.map((c) => (
                  <label
                    key={c.clientNumber}
                    className={`flex items-center gap-3 min-h-[48px] px-3 py-2 rounded border cursor-pointer text-sm ${
                      answers[q.key] === c.clientNumber
                        ? 'border-primary-500 bg-primary-50 dark:bg-primary-900/20'
                        : 'border-surface-200 dark:border-surface-700 hover:border-primary-300 dark:hover:border-primary-700'
                    }`}
                  >
                    <input
                      type="radio"
                      name={groupName}
                      value={c.clientNumber}
                      checked={answers[q.key] === c.clientNumber}
                      onChange={() => onAnswer(q.key, c.clientNumber)}
                      disabled={disabled}
                      className="shrink-0"
                    />
                    <span className="font-medium text-surface-900 dark:text-surface-100">{c.name}</span>
                    <span className="text-xs text-surface-600 dark:text-surface-400 flex flex-wrap gap-x-2">
                      <span className="font-mono">번호 {c.clientNumber}</span>
                      <span>{c.birthDate ?? '생년월일 없음'}</span>
                      <span>{c.phoneLast4 ? `연락처 끝 ${c.phoneLast4}` : '연락처 없음'}</span>
                      {c.district && <span>{c.district}</span>}
                      {c.status !== 'active' && <span className="text-rose-600 dark:text-rose-400">종결·비활성</span>}
                    </span>
                  </label>
                ))}
                <label
                  className={`flex items-center gap-3 min-h-[48px] px-3 py-2 rounded border cursor-pointer text-sm ${
                    answers[q.key] === NONE_OF_THESE
                      ? 'border-rose-400 bg-rose-50 dark:bg-rose-900/20'
                      : 'border-surface-200 dark:border-surface-700 hover:border-rose-300 dark:hover:border-rose-700'
                  }`}
                >
                  <input
                    type="radio"
                    name={groupName}
                    value={NONE_OF_THESE}
                    checked={answers[q.key] === NONE_OF_THESE}
                    onChange={() => onAnswer(q.key, NONE_OF_THESE)}
                    disabled={disabled}
                    className="shrink-0"
                  />
                  <span className="text-surface-700 dark:text-surface-300">
                    이 중에 없음 — 이 {q.rowIndexes.length}행은 빼고 등록
                  </span>
                </label>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
