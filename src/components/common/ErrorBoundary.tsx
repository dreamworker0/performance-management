import { Component, ReactNode, ErrorInfo } from 'react';
import { captureError } from '../../lib/sentry';

interface Props {
    children: ReactNode;
    /** true면 콘텐츠 영역 안에 맞는 컴팩트 폴백(사이드바·헤더 유지). 기본은 전체 화면. */
    inline?: boolean;
    /** 값이 바뀌면 에러 상태를 초기화한다. 라우트 이동 시 location.pathname을 넘겨
     *  한 페이지의 크래시가 다른 페이지로 이동해도 남지 않도록(부분 격리) 한다. */
    resetKey?: string;
}

interface State {
    hasError: boolean;
    error: Error | null;
}

export default class ErrorBoundary extends Component<Props, State> {
    constructor(props: Props) {
        super(props);
        this.state = { hasError: false, error: null };
    }

    /** DOM NotFoundError(code 8)인지 확인 — 브라우저별 메시지가 다르므로 이름+코드로 판별 */
    private static isDomNotFoundError(error: Error): boolean {
        return (
            error.name === 'NotFoundError' ||
            ('code' in error && (error as DOMException).code === 8)
        );
    }

    static getDerivedStateFromError(error: Error): State {
        // DOM NotFoundError는 렌더링에 영향 없으므로 에러 페이지를 보여줄 필요 없음
        if (ErrorBoundary.isDomNotFoundError(error)) {
            return { hasError: false, error: null };
        }
        return { hasError: true, error };
    }

    override componentDidCatch(error: Error, errorInfo: ErrorInfo) {
        // DOM NotFoundError는 Sentry에도 보내지 않음 (sentry.ts에서도 필터링하지만 이중 방어)
        if (ErrorBoundary.isDomNotFoundError(error)) return;
        captureError(error, { componentStack: errorInfo?.componentStack });
    }

    override componentDidUpdate(prevProps: Props) {
        // 라우트 이동 등으로 resetKey가 바뀌면 에러를 해제해 새 화면이 정상 렌더되도록 한다.
        // (subtree를 remount하지 않으므로 이미 로드된 청크의 Suspense 폴백 깜빡임이 없다)
        if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
            this.setState({ hasError: false, error: null });
        }
    }

    handleReset = () => {
        this.setState({ hasError: false, error: null });
        window.location.reload();
    };

    override render() {
        if (this.state.hasError) {
            const { inline } = this.props;
            const container = inline
                ? 'flex items-center justify-center py-20 px-6'
                : 'min-h-dvh flex items-center justify-center bg-gray-50 dark:bg-surface-950 p-6';
            return (
                <div className={container}>
                    <div className="text-center max-w-md">
                        <div className="text-6xl mb-4">😥</div>
                        <h2 className="text-xl font-bold text-gray-800 dark:text-surface-100 mb-2">
                            {inline ? '이 화면을 불러오지 못했습니다' : '문제가 발생했습니다'}
                        </h2>
                        <p className="text-gray-500 dark:text-surface-400 mb-6 text-sm">
                            {inline
                                ? '다른 메뉴로 이동하면 계속 사용할 수 있습니다. 문제가 반복되면 새로고침해 주세요.'
                                : '일시적인 오류가 발생했습니다. 새로고침하면 해결될 수 있습니다.'}
                        </p>
                        <button
                            onClick={this.handleReset}
                            className="px-6 py-2.5 bg-blue-600 dark:bg-blue-700 text-white rounded-lg
                                       hover:bg-blue-700 dark:hover:bg-blue-500 transition-colors font-medium"
                        >
                            🔄 새로고침
                        </button>
                    </div>
                </div>
            );
        }

        return this.props.children;
    }
}
