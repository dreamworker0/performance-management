import type { ReactNode } from 'react';

interface Props {
    loading: boolean;
    /** 실패 사유 한 문장. 없으면 null. getApiErrorMessage로 만든다. */
    error: string | null;
    isEmpty: boolean;
    emptyMessage: string;
    /** 주면 실패 화면에 "다시 시도" 버튼이 붙는다. */
    onRetry?: () => void;
    children: ReactNode;
}

/**
 * 목록 화면의 네 상태(에러·로딩·빈 목록·정상)를 한 곳에서 가른다.
 *
 * 지금까지 목록들은 `loading ? 스피너 : length === 0 ? 빈 문구` 두 갈래뿐이라,
 * 페칭이 실패하면 "조회된 데이터가 없습니다"로 보였다. 사용자는 실패를 정상으로
 * 오해했고 재시도할 방법도 없었다.
 *
 * 에러를 로딩보다 먼저 본다 — 자동 재조회가 도는 동안에도 실패 사실이 사라지면
 * 안 되기 때문이다.
 */
export default function ListStateView({
    loading,
    error,
    isEmpty,
    emptyMessage,
    onRetry,
    children,
}: Props) {
    if (error) {
        return (
            <div
                aria-live="polite"
                className="flex flex-col items-center gap-3 rounded-xl border border-danger-200 bg-danger-50 px-4 py-8 text-center dark:border-danger-900/60 dark:bg-danger-950/30"
            >
                <p className="text-sm font-medium text-danger-700 dark:text-danger-300">{error}</p>
                {onRetry && (
                    <button
                        type="button"
                        onClick={onRetry}
                        className="rounded-lg border border-danger-300 px-3 py-1.5 text-sm font-medium text-danger-700 transition-colors hover:bg-danger-100 dark:border-danger-800 dark:text-danger-300 dark:hover:bg-danger-900/40"
                    >
                        다시 시도
                    </button>
                )}
            </div>
        );
    }

    if (loading) {
        return (
            <div role="status" aria-live="polite" className="flex items-center justify-center py-8">
                <span className="w-6 h-6 spinner" />
                <span className="sr-only">불러오는 중</span>
            </div>
        );
    }

    if (isEmpty) {
        return (
            <p aria-live="polite" className="py-8 text-center text-sm text-surface-500 dark:text-surface-400">
                {emptyMessage}
            </p>
        );
    }

    return <>{children}</>;
}
