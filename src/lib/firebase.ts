import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, connectAuthEmulator } from 'firebase/auth';
import { authReady as _authReady } from './firebaseAuth';
import { getStorage, connectStorageEmulator } from 'firebase/storage';
import { getFunctions, connectFunctionsEmulator } from 'firebase/functions';
import { initializeAppCheck, ReCaptchaV3Provider, onTokenChanged } from 'firebase/app-check';
// firebase/analytics, firebase/messaging은 동적 import (번들 최적화)

const firebaseConfig = {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: import.meta.env.VITE_FIREBASE_APP_ID,
    measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID,
};

const app = initializeApp(firebaseConfig);

// === App Check 초기화 (initializeApp 직후, 다른 서비스보다 먼저) ===
// 개발 환경: VITE_APPCHECK_DEBUG_TOKEN으로 에뮬레이터/로컬 통과
// 프로덕션: reCAPTCHA v3 토큰 자동 발급
if (typeof window !== 'undefined') {
    // @firebase/app-check / @firebase/auth SDK 내부 logger가 토큰 교환 500/throttle 시
    // console.warn을 N회 직접 호출한다 (per-component setLogLevel 미제공). 우리 쪽
    // onTokenChanged 핸들러에서 이미 60초 dedup으로 1회 안내하므로, 동일한 의미의
    // SDK 내부 경고만 좁게 필터링한다. 전역 setLogLevel은 다른 진단 경고까지 막아 부적합.
    const origWarn = console.warn.bind(console);
    const appCheckNoisePatterns = [
        '@firebase/app-check',
        'Error while retrieving App Check token',
    ];
    const appCheckNoiseCodes = [
        'appCheck/throttled',
        'appCheck/initial-throttle',
        'AppCheck: 500 error',
        'Requests throttled due to previous',
    ];
    console.warn = (...args: unknown[]) => {
        // @firebase/logger는 prefix("[ts]  @firebase/xxx:")를 args[0]에,
        // 실제 메시지(코드 포함)를 args[1]+에 넣어 호출한다. 따라서 두 패턴을
        // 같은 인자에서 찾으면 안 되고, args 전체를 합쳐서 본다.
        const combined = args.map(a => (typeof a === 'string' ? a : '')).join(' ');
        if (
            appCheckNoisePatterns.some(p => combined.includes(p)) &&
            appCheckNoiseCodes.some(c => combined.includes(c))
        ) {
            return;
        }
        origWarn(...args);
    };
    const debugToken = import.meta.env.VITE_APPCHECK_DEBUG_TOKEN;
    const isLocalhost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    if (debugToken && isLocalhost) {
        // @ts-expect-error -- 글로벌 디버그 토큰 설정 (firebase 공식 방법)
        self.FIREBASE_APPCHECK_DEBUG_TOKEN = debugToken;
    }
    
    let appCheck;
    // @ts-expect-error -- HMR 및 중복 실행 시 reCAPTCHA 중복 렌더링 에러 방지
    if (!window.__APP_CHECK_INITIALIZED__) {
        appCheck = initializeAppCheck(app, {
            provider: new ReCaptchaV3Provider(import.meta.env.VITE_RECAPTCHA_SITE_KEY),
            isTokenAutoRefreshEnabled: true,
        });
        // @ts-expect-error -- window.__APP_CHECK_INITIALIZED__ 속성 할당 허용
        window.__APP_CHECK_INITIALIZED__ = appCheck;
    } else {
        // @ts-expect-error -- window.__APP_CHECK_INITIALIZED__ 속성 참조 허용
        appCheck = window.__APP_CHECK_INITIALIZED__;
    }

    // App Check 내부 에러(500 에러 등) — 동일 errorCode 기준 60초 윈도우에 1회만 출력
    const appCheckWarnDedup = new Map<string, number>();
    onTokenChanged(appCheck, {
        next: () => { /* 정상 토큰 발급 시 무시 */ },
        error: (err) => {
            const code = (err as { code?: string })?.code || 'unknown';
            const now = Date.now();
            const last = appCheckWarnDedup.get(code) ?? 0;
            if (now - last < 60_000) return;
            appCheckWarnDedup.set(code, now);
            const isLocalhost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
            console.warn(
                `[App Check] 토큰 발급 실패 (${code}) — ${isLocalhost ? '로컬' : '인프라/네트워크'} 이슈로 간주:`,
                err
            );
        }
    });
}

// === Analytics 지연 초기화 (초기 번들에서 ~20KB 제외) ===
let _analytics: ReturnType<typeof import('firebase/analytics').getAnalytics> | null = null;
function initAnalyticsLazy() {
    if (typeof window === 'undefined') return;
    // 테스트 환경에서는 초기화하지 않는다. getAnalytics()가 실제 dynamic config
    // 요청을 보내는데, 그 프라미스가 jsdom 환경 teardown 이후에 resolve되면
    // SDK 내부에서 window를 참조하다 "window is not defined"로 터진다.
    // 응답 타이밍에 따라 갈리는 플레이크로 배포 CI를 랜덤하게 죽였다.
    if (import.meta.env.MODE === 'test') return;
    import('firebase/analytics').then(({ getAnalytics }) => {
        _analytics = getAnalytics(app);
    }).catch(() => { /* Analytics 로드 실패 무시 */ });
}

// 브라우저 유휴 시점에 Analytics 초기화 (메인 스레드 미차단)
const scheduleIdle = typeof requestIdleCallback === 'function'
    ? requestIdleCallback
    : (cb: () => void) => setTimeout(cb, 100);
scheduleIdle(() => {
    initAnalyticsLazy();
});

export const auth = getAuth(app);
// main.tsx → firebaseAuth.ts에서 이미 setPersistence 완료.
// 중복 호출 대신 기존 Promise를 재수출하여 ~200-500ms 절감.
export const authReady = _authReady;

// === 예전 Firestore 로컬 캐시 정리 ===
// 2026-10-16 Firestore 종결 A5 — 화면이 Firestore 를 더는 쓰지 않아 SDK 와 초기화(영속 캐시·IndexedDB
// 오류 억제·캐시 꼬임 자동 복구)를 걷어냈다. 예전 SDK 가 기기에 남긴 영속 캐시(IndexedDB, 최대 25MB)는
// 아무도 지우지 않으므로 유휴 시점에 지운다. 없으면 아무 일도 없고, 실패해도 앱 동작과 무관하다.
function clearLegacyFirestoreCache() {
    if (typeof window === 'undefined' || !window.indexedDB || import.meta.env.MODE === 'test') return;
    try {
        window.indexedDB.deleteDatabase(`firestore/[DEFAULT]/${firebaseConfig.projectId}/main`);
    } catch { /* 지우지 못해도 무관 */ }
}
scheduleIdle(clearLegacyFirestoreCache);

export const storage = getStorage(app);
export const googleProvider = new GoogleAuthProvider();
export const firebaseFunctions = getFunctions(app, 'asia-northeast3');

// === 로컬 에뮬레이터 연결 스위치 ===
// HMR 중복 실행으로 인한 "Emulator has already been connected" 크래시 에러를 전역 플래그로 차단한다.
const isLocalhost = typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

const useEmulator = import.meta.env.VITE_USE_EMULATOR === 'true';

if (isLocalhost && useEmulator) {
    // @ts-expect-error -- window.__FIREBASE_EMULATORS_CONNECTED__ 글로벌 바인딩 허용
    if (!window.__FIREBASE_EMULATORS_CONNECTED__) {
        try {
            connectAuthEmulator(auth, 'http://localhost:9099');
            connectStorageEmulator(storage, 'localhost', 9199);
            connectFunctionsEmulator(firebaseFunctions, 'localhost', 5001);
            // @ts-expect-error -- window.__FIREBASE_EMULATORS_CONNECTED__ 글로벌 바인딩 허용
            window.__FIREBASE_EMULATORS_CONNECTED__ = true;
            console.log('[Firebase] 🚀 로컬 에뮬레이터 환경에 성공적으로 연결되었습니다.');
        } catch (err) {
            console.warn('[Firebase] 로컬 에뮬레이터 연결 중 오류 발생:', err);
        }
    }
}

// FCM은 브라우저 지원 시에만 초기화 (동적 import로 번들 최적화)
let _messaging: ReturnType<typeof import('firebase/messaging').getMessaging> | null = null;
let _messagingInit = false;

export async function getMessagingInstance() {
    if (_messagingInit) return _messaging;
    _messagingInit = true;
    try {
        const { getMessaging, isSupported } = await import('firebase/messaging');
        const supported = await isSupported();
        _messaging = supported ? getMessaging(app) : null;
    } catch {
        _messaging = null;
    }
    return _messaging;
}

export function getAnalyticsInstance() { return _analytics; }
export default app;
