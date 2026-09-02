import { describe, it, expect, vi } from 'vitest';

// 테스트 환경에서 analytics가 초기화되면 실제 dynamic config 요청이 나가고
// (테스트 API 키라 400), 그 프라미스가 jsdom teardown 이후 resolve되면서
// findGtagScriptOnPage가 window를 참조해 터진다 — unhandled rejection
// "ReferenceError: window is not defined"로 테스트 런 전체가 exit 1이 됐다.
// 응답 타이밍에 따라 재현이 갈리는 플레이크였으므로, lib/firebase.ts가
// test 모드에서 analytics를 아예 스케줄하지 않는다는 계약으로 고정한다.
const mockGetAnalytics = vi.fn();
vi.mock('firebase/analytics', () => ({
    getAnalytics: (...args: unknown[]) => mockGetAnalytics(...args),
    logEvent: vi.fn(),
}));

// lib/firebase.ts는 import만으로 Firebase 전체를 초기화한다.
// 관심사는 analytics 스케줄링뿐이므로 나머지 SDK는 no-op으로 막는다.
vi.mock('firebase/app', () => ({ initializeApp: () => ({ name: 'test-app' }) }));
vi.mock('firebase/auth', () => ({
    getAuth: () => ({}),
    GoogleAuthProvider: class {},
    connectAuthEmulator: vi.fn(),
}));
vi.mock('firebase/firestore', () => ({
    initializeFirestore: () => ({}),
    getFirestore: () => ({}),
    persistentLocalCache: vi.fn(),
    persistentMultipleTabManager: vi.fn(),
    memoryLocalCache: vi.fn(),
    clearIndexedDbPersistence: vi.fn(),
    connectFirestoreEmulator: vi.fn(),
}));
vi.mock('firebase/storage', () => ({ getStorage: () => ({}), connectStorageEmulator: vi.fn() }));
vi.mock('firebase/functions', () => ({ getFunctions: () => ({}), connectFunctionsEmulator: vi.fn() }));
vi.mock('firebase/app-check', () => ({
    initializeAppCheck: () => ({}),
    ReCaptchaV3Provider: class {},
    onTokenChanged: vi.fn(),
}));
vi.mock('../../lib/firebaseAuth', () => ({ authReady: Promise.resolve(null) }));

describe('lib/firebase — 테스트 환경 analytics 차단', () => {
    it('모듈 로드 후 유휴 타이머가 지나도 analytics를 초기화하지 않는다', async () => {
        const { getAnalyticsInstance } = await import('../../lib/firebase');

        // scheduleIdle 폴백(setTimeout 100ms) + 동적 import 프라미스 소진 대기
        await new Promise(resolve => setTimeout(resolve, 300));

        expect(mockGetAnalytics).not.toHaveBeenCalled();
        expect(getAnalyticsInstance()).toBeNull();
    });
});
