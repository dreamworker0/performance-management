import { lazy } from 'react';
import type { ComponentType, LazyExoticComponent } from 'react';

// sessionStorage는 프라이빗 브라우징·스토리지 차단·일부 인앱 브라우저(WebView)에서
// 접근만으로 SecurityError/DOMException을 던질 수 있다. 예외를 삼켜 앱 크래시를 막는다.
// (특히 로드 성공 경로의 removeItem이 던지면 멀쩡한 청크 로드까지 실패로 뒤집힌다.)
const safeSessionStorage = {
    getItem(key: string): string | null {
        try { return sessionStorage.getItem(key); } catch { return null; }
    },
    setItem(key: string, value: string): void {
        try { sessionStorage.setItem(key, value); } catch { /* 스토리지 차단 환경 — 무시 */ }
    },
    removeItem(key: string): void {
        try { sessionStorage.removeItem(key); } catch { /* 스토리지 차단 환경 — 무시 */ }
    },
};

/**
 * 새 배포 후 구버전 해시 청크를 요청할 때 발생하는
 * "Failed to fetch dynamically imported module" 에러를 방지하는 lazy 래퍼.
 *
 * 청크 로드 실패 시 sessionStorage 플래그를 이용해
 * 한 번만 강제 새로고침하고, 두 번째 실패 시에는 에러를 그대로 전파한다.
 *
 * 컴포넌트 타입 T를 그대로 보존한다. React.lazy와 동일하게 `ComponentType<any>`를
 * 제약으로 두어(그래야 lazy 내부 시그니처와 변성이 맞는다) props 유무와 무관하게
 * 어떤 컴포넌트든 받는다 — 라우트(props 없음), 필수 props 컴포넌트, named-export 매핑 모두.
 * T는 각 호출부에서 구체 타입으로 추론되므로 JSX 사용 시 props 타입 검사는 유지된다.
 */
export function lazyWithRetry<
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    T extends ComponentType<any>,
>(
    importFn: () => Promise<{ default: T }>,
): LazyExoticComponent<T> {
    return lazy<T>(() =>
        importFn()
            .then((mod) => {
                // 로드 성공 시 플래그를 정리한다. 그래야 같은 탭 세션에서
                // 이후 다른 배포가 나 청크가 다시 어긋나도 새로고침 재시도가 동작한다.
                safeSessionStorage.removeItem('chunk-reload-retried');
                return mod;
            })
            .catch((err) => {
                const retried = safeSessionStorage.getItem('chunk-reload-retried');
                if (!retried) {
                    safeSessionStorage.setItem('chunk-reload-retried', '1');
                    window.location.reload();
                    // reload 될 때까지 resolve되지 않도록 pending Promise 반환
                    return new Promise<{ default: T }>(() => { });
                }
                // 두 번째도 실패하면 에러를 그대로 throw (ErrorBoundary가 잡음)
                throw err;
            })
    );
}
