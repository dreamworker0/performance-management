/**
 * 프론트 Sentry 릴리스 주입 계약.
 *
 * 배포 파이프라인은 Cloud Run 리비전에 SENTRY_RELEASE로 커밋 SHA를 새기는데
 * 프론트 번들은 그 값을 받지 않았다. 브라우저 에러를 배포 리비전에 묶을 수 없어
 * 같은 이슈(JAVASCRIPT-REACT-67)를 두 번에 걸쳐 잡은 원인이다.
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

const TEST_DSN = 'https://examplePublicKey@o0.ingest.sentry.io/0';

/** 모듈 최상위에서 DSN을 읽으므로 스텁 이후에 새로 import 한다. */
async function loadSentry() {
    vi.resetModules();
    return import('../../lib/sentry');
}

function lastInitOptions(): Record<string, unknown> {
    expect(initMock).toHaveBeenCalledTimes(1);
    return initMock.mock.calls[0][0] as Record<string, unknown>;
}

describe('프론트 Sentry 릴리스 주입', () => {
    beforeEach(() => {
        initMock.mockClear();
        vi.stubEnv('VITE_SENTRY_DSN', TEST_DSN);
    });

    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it('VITE_SENTRY_RELEASE가 있으면 Sentry.init 옵션 release로 전달된다', async () => {
        vi.stubEnv('VITE_SENTRY_RELEASE', 'bd4c5e3aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');

        const { initSentry } = await loadSentry();
        initSentry();

        expect(lastInitOptions().release).toBe('bd4c5e3aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    });

    it('VITE_SENTRY_RELEASE가 없으면 release를 undefined로 남긴다', async () => {
        vi.stubEnv('VITE_SENTRY_RELEASE', '');

        const { initSentry } = await loadSentry();
        initSentry();

        expect(lastInitOptions().release).toBeUndefined();
    });

    it('DSN이 없으면 init을 호출하지 않는다', async () => {
        vi.stubEnv('VITE_SENTRY_DSN', '');
        vi.stubEnv('VITE_SENTRY_RELEASE', 'deadbeef');

        const { initSentry } = await loadSentry();
        initSentry();

        expect(initMock).not.toHaveBeenCalled();
    });

    it('기존 init 옵션(environment·샘플링·노이즈 필터)을 유지한다', async () => {
        vi.stubEnv('VITE_SENTRY_RELEASE', 'deadbeef');

        const { initSentry } = await loadSentry();
        initSentry();

        const options = lastInitOptions();
        expect(options.dsn).toBe(TEST_DSN);
        expect(options.environment).toBe('test');
        expect(Array.isArray(options.ignoreErrors)).toBe(true);
        expect(typeof options.beforeSend).toBe('function');
    });
});
