import { Component, type ReactNode } from 'react';

interface Props {
    children: ReactNode;
}

interface State {
    hasError: boolean;
}

/**
 * 비인증 경로(lightEntry) 전용 에러 경계.
 *
 * 공통 ErrorBoundary는 lib/sentry의 captureError를 부르는데, 그러면 경량
 * 엔트리에 Sentry SDK가 통째로 딸려 온다 — 랜딩·로그인 화면을 가볍게 두려고
 * 만든 엔트리의 존재 이유가 사라진다. 그래서 보고 없이 폴백만 그리는 경계를
 * 따로 둔다. 지금까지는 경계 자체가 없어 렌더 예외가 백지 화면이 됐다.
 *
 * 여기서 잡히는 예외는 로그인 전 화면에서만 발생하고, 로그인 후에는 appEntry의
 * Sentry가 정상 동작한다.
 */
export default class LightErrorBoundary extends Component<Props, State> {
    override state: State = { hasError: false };

    static getDerivedStateFromError(): State {
        return { hasError: true };
    }

    private handleReload = () => {
        window.location.reload();
    };

    override render() {
        if (!this.state.hasError) return this.props.children;

        return (
            <div className="min-h-dvh flex items-center justify-center bg-gray-50 dark:bg-surface-950 p-6">
                <div className="text-center max-w-md">
                    <div className="text-6xl mb-4">😥</div>
                    <h2 className="text-xl font-bold text-gray-800 dark:text-surface-100 mb-2">
                        화면을 불러오지 못했습니다
                    </h2>
                    <p className="text-gray-500 dark:text-surface-400 mb-6 text-sm">
                        일시적인 오류일 수 있습니다. 새로고침하면 해결되는 경우가 많습니다.
                    </p>
                    <button
                        type="button"
                        onClick={this.handleReload}
                        className="px-6 py-2.5 bg-blue-600 dark:bg-blue-700 text-white rounded-lg
                                   hover:bg-blue-700 dark:hover:bg-blue-500 transition-colors font-medium"
                    >
                        새로고침
                    </button>
                </div>
            </div>
        );
    }
}
