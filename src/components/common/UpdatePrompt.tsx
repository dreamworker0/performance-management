import { useEffect } from 'react';
import { registerSW } from 'virtual:pwa-register';
import { useUnsavedStore } from '../../hooks/useUnsavedGuard';

/** SW 업데이트 체크 간격 (10분) */
const SW_CHECK_INTERVAL = 10 * 60 * 1000;

export default function UpdatePrompt() {
    useEffect(() => {
        let intervalId: ReturnType<typeof setInterval> | undefined;
        let registration: ServiceWorkerRegistration | undefined;
        // 입력 중이라 적용을 미뤄 둔 상태면 그 구독 해제 함수
        let stopWaiting: (() => void) | undefined;

        const applyUpdate = () => {
            // updateSW(true)는 Promise를 반환 — .catch()로 비동기 에러도 처리
            Promise.resolve(updateSW(true)).catch(() => {
                // iOS Safari에서 newestWorker가 null인 경우
                // InvalidStateError 발생 — 페이지 새로고침으로 대체
                console.warn('[PWA] SW 업데이트 실패, 새로고침으로 대체');
                window.location.reload();
            });
        };

        // 적용하면 페이지가 새로고침된다. 상담 기록·실적을 쓰던 중이면 쓰던 내용이 사라지므로,
        // 입력 중인 화면(useUnsavedGuard 표시)이 있으면 그것이 모두 사라질 때까지 미룬다.
        const applyWhenIdle = () => {
            if (stopWaiting) return; // 이미 기다리는 중 — 한 번만 적용한다
            if (useUnsavedStore.getState().sources.size === 0) {
                applyUpdate();
                return;
            }
            console.debug('[PWA] 새 버전 감지 → 입력 중이라 저장·닫기 뒤 적용');
            stopWaiting = useUnsavedStore.subscribe((s) => {
                if (s.sources.size > 0) return;
                stopWaiting?.();
                stopWaiting = undefined;
                applyUpdate();
            });
        };

        const updateSW = registerSW({
            onNeedRefresh() {
                console.debug('[PWA] 새 버전 감지 → 자동 업데이트 적용');
                applyWhenIdle();
            },
            onOfflineReady() {
                console.debug('[PWA] 오프라인 사용 준비 완료');
            },
            onRegisteredSW(_swUrl, reg) {
                registration = reg;
                if (reg) {
                    // 10분마다 주기적 업데이트 체크
                    intervalId = setInterval(() => {
                        reg.update();
                    }, SW_CHECK_INTERVAL);
                }
            },
        });

        // 탭 복귀(visibility change) 시 즉시 SW 업데이트 체크
        const handleVisibilityChange = () => {
            if (document.visibilityState === 'visible' && registration) {
                console.debug('[PWA] 탭 복귀 → SW 업데이트 체크');
                registration.update();
            }
        };
        document.addEventListener('visibilitychange', handleVisibilityChange);

        return () => {
            stopWaiting?.();
            if (intervalId) clearInterval(intervalId);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
        };
    }, []);

    return null;
}
