/**
 * 브라우저 Sentry가 이용자 검색어(이름·전화번호)를 외부로 보내지 않는지 — 2026-12-13 보안 점검 #5.
 *
 * 이용자 검색은 `/api/clients?search=01012345678`처럼 검색어가 주소에 실린다. Sentry는 에러 직전의
 * 요청 주소(빵부스러기)와 성능 기록(span)에 이 주소를 그대로 담는다. 경로는 남기고 `?` 뒤만 지운다.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Breadcrumb, ErrorEvent, Event } from '@sentry/react';

const { initMock } = vi.hoisted(() => ({ initMock: vi.fn() }));

vi.mock('@sentry/react', () => ({
    init: initMock,
    browserTracingIntegration: vi.fn(() => ({ name: 'BrowserTracing' })),
    setUser: vi.fn(),
    setTag: vi.fn(),
    captureException: vi.fn(),
    setMeasurement: vi.fn(),
}));

const SEARCH_URL = 'https://performance-management.web.app/api/clients?search=01012345678&page=1';
const PATH_ONLY = 'https://performance-management.web.app/api/clients';

async function loadOptions() {
    vi.resetModules();
    vi.stubEnv('VITE_SENTRY_DSN', 'https://public@example.ingest.sentry.io/1');
    vi.stubEnv('DEV', false);
    initMock.mockClear();
    const { initSentry } = await import('../../lib/sentry');
    initSentry();
    return initMock.mock.calls[0][0] as {
        beforeBreadcrumb: (b: Breadcrumb) => Breadcrumb | null;
        beforeSend: (e: ErrorEvent) => ErrorEvent | null;
        beforeSendTransaction: (e: Event) => Event | null;
    };
}

describe('Sentry 주소 검색어 지우기', () => {
    // beforeSend는 호출 시점에 DEV를 읽으므로 테스트가 끝날 때 되돌린다
    afterEach(() => vi.unstubAllEnvs());

    it('fetch 빵부스러기의 요청 주소에서 검색어를 지우고 경로는 남긴다', async () => {
        const { beforeBreadcrumb } = await loadOptions();
        const out = beforeBreadcrumb({ category: 'fetch', data: { method: 'GET', url: SEARCH_URL, status_code: 500 } });
        expect(out?.data?.url).toBe(PATH_ONLY);
        expect(out?.data?.status_code).toBe(500);
    });

    it('화면 이동 빵부스러기의 from·to에서도 지운다', async () => {
        const { beforeBreadcrumb } = await loadOptions();
        const out = beforeBreadcrumb({ category: 'navigation', data: { from: '/clients?search=홍길동', to: '/clients/1#memo' } });
        expect(out?.data).toEqual({ from: '/clients', to: '/clients/1' });
    });

    it('에러 이벤트의 페이지 주소·query_string·담긴 빵부스러기에서 지운다', async () => {
        const { beforeSend } = await loadOptions();
        const out = beforeSend({
            type: undefined,
            exception: { values: [{ type: 'Error', value: '이용자 조회 실패' }] },
            request: { url: 'https://performance-management.web.app/admin/clients?search=홍길동', query_string: 'search=홍길동' },
            breadcrumbs: [{ category: 'xhr', data: { url: SEARCH_URL } }],
        });
        expect(out?.request?.url).toBe('https://performance-management.web.app/admin/clients');
        expect(out?.request?.query_string).toBeUndefined();
        expect(out?.breadcrumbs?.[0].data?.url).toBe(PATH_ONLY);
        expect(JSON.stringify(out)).not.toContain('01012345678');
        expect(JSON.stringify(out)).not.toContain('홍길동');
    });

    it('성능 기록(span)의 설명·주소·http.query에서 지운다', async () => {
        const { beforeSendTransaction } = await loadOptions();
        const out = beforeSendTransaction({
            type: 'transaction',
            spans: [{
                span_id: 's1', trace_id: 't1', start_timestamp: 0,
                description: `GET ${SEARCH_URL}`,
                data: { url: SEARCH_URL, 'http.url': SEARCH_URL, 'http.query': '?search=01012345678' },
            }],
        } as Event);
        const span = out?.spans?.[0];
        expect(span?.description).toBe(`GET ${PATH_ONLY}`);
        expect(span?.data?.url).toBe(PATH_ONLY);
        expect(span?.data?.['http.url']).toBe(PATH_ONLY);
        expect(span?.data?.['http.query']).toBeUndefined();
    });
});
