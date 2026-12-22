/**
 * 프론트 Sentry 노이즈 필터 — ignoreErrors가 무엇을 막고 무엇을 남기는지.
 *
 * Firebase Analytics의 dynamic config 요청(firebase.googleapis.com)이 네트워크 문제로 실패하면
 * SDK 내부 promise가 unhandledrejection으로 새어 나온다. Safari는 "Load failed", Chromium은
 * "Failed to fetch"라고 적는데, 앞의 것만 막혀 있어 KakaoTalk 인앱 브라우저(Android)에서
 * JAVASCRIPT-REACT-6Q가 열렸다.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { initMock } = vi.hoisted(() => ({ initMock: vi.fn() }));

vi.mock('@sentry/react', () => ({
    init: initMock,
    browserTracingIntegration: vi.fn(() => ({ name: 'BrowserTracing' })),
    setUser: vi.fn(),
    setTag: vi.fn(),
    captureException: vi.fn(),
    setMeasurement: vi.fn(),
}));

/** Sentry의 ignoreErrors 매칭과 같은 규칙: 문자열은 부분 포함, 정규식은 test. */
function isIgnored(patterns: Array<string | RegExp>, message: string): boolean {
    return patterns.some((p) => (typeof p === 'string' ? message.includes(p) : p.test(message)));
}

async function loadIgnoreErrors(): Promise<Array<string | RegExp>> {
    vi.resetModules();
    const { initSentry } = await import('../../lib/sentry');
    initSentry();
    return (initMock.mock.calls[0][0] as { ignoreErrors: Array<string | RegExp> }).ignoreErrors;
}

describe('Sentry ignoreErrors — Firebase Analytics config fetch 실패', () => {
    beforeEach(() => {
        initMock.mockClear();
        vi.stubEnv('VITE_SENTRY_DSN', 'https://examplePublicKey@o0.ingest.sentry.io/0');
    });

    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it('Chromium 계열(KakaoTalk 인앱 등)의 "Failed to fetch (firebase.googleapis.com)"을 막는다', async () => {
        const patterns = await loadIgnoreErrors();
        expect(isIgnored(patterns, 'Failed to fetch (firebase.googleapis.com)')).toBe(true);
    });

    it('Safari의 "Load failed (firebase.googleapis.com)"도 계속 막는다', async () => {
        const patterns = await loadIgnoreErrors();
        expect(isIgnored(patterns, 'Load failed (firebase.googleapis.com)')).toBe(true);
    });

    it('우리 API 등 다른 호스트의 "Failed to fetch"는 남긴다', async () => {
        const patterns = await loadIgnoreErrors();
        expect(isIgnored(patterns, 'Failed to fetch (performance-management-e52ed.web.app)')).toBe(false);
        expect(isIgnored(patterns, 'Failed to fetch')).toBe(false);
    });
});
