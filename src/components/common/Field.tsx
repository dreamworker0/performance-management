import { useId, type ReactNode } from 'react';

interface Props {
    label: string;
    required?: boolean;
    /** 입력 아래 보조 설명. aria-describedby로 이어진다. */
    hint?: string;
    /** 검증 실패 메시지. role="alert"로 즉시 읽힌다. */
    error?: string;
    className?: string;
    /**
     * 입력 엘리먼트를 만든다. 받은 id를 반드시 input에 걸어야 label이 이어진다.
     * describedBy는 hint·error가 있을 때만 값이 들어온다.
     */
    children: (id: string, describedBy: string | undefined) => ReactNode;
}

/**
 * label과 입력을 id로 확실히 잇는 폼 필드 래퍼.
 *
 * 저장소의 <label> 111개 중 htmlFor가 붙은 것은 9개뿐이었다. 나머지는 입력 옆에
 * 나란히 놓여 있을 뿐이라 스크린 리더가 필드 이름을 읽지 못한다 — 이용자 등록 폼
 * 8개 필드가 전부 그랬다. 사람이 매번 id를 지어 붙이는 방식은 또 빠뜨리므로
 * useId로 자동 연결한다.
 *
 * 필수 표시(*)는 label 텍스트 밖에 둔다. 안에 넣으면 접근 이름이 "이름 *"이 되어
 * getByLabelText('이름')으로 찾을 수 없고, 스크린 리더도 "이름 별표"로 읽는다.
 */
export default function Field({ label, required, hint, error, className, children }: Props) {
    const id = useId();
    const hintId = `${id}-hint`;
    const errorId = `${id}-error`;

    const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined;

    return (
        <div className={className}>
            {/* 별표는 label 밖에 둔다. 안에 넣으면 label의 텍스트가 "이름*"이 되어
                getByLabelText('이름')으로 찾을 수 없다(aria-hidden은 textContent를 바꾸지 않는다). */}
            <div className="mb-1 flex items-center gap-0.5">
                <label
                    htmlFor={id}
                    className="block text-xs font-medium text-surface-600 dark:text-surface-400"
                >
                    {label}
                </label>
                {required && (
                    <span aria-hidden="true" title="필수 항목" className="text-danger-500">
                        *
                    </span>
                )}
            </div>

            {children(id, describedBy)}

            {hint && (
                <p id={hintId} className="mt-1 text-xs text-surface-500 dark:text-surface-400">
                    {hint}
                </p>
            )}
            {error && (
                <p id={errorId} role="alert" className="mt-1 text-xs text-danger-600 dark:text-danger-400">
                    {error}
                </p>
            )}
        </div>
    );
}
