/**
 * apiFetch 응답의 런타임 검증.
 *
 * client.ts는 `res.json() as Promise<T>`로 타입을 단정할 뿐 검증이 없었다.
 * 서버 응답 형태가 바뀌면 화면 깊은 곳에서 undefined 접근으로 터지고, 원인이
 * API 계약 변화라는 사실이 드러나지 않는다(2026-09-03 전수 감사).
 *
 * 사용자 화면을 깨뜨리지 않는 것이 우선이라, 프로덕션에서는 보고만 하고 데이터를
 * 그대로 흘려보낸다. 개발에서는 즉시 throw해서 눈에 띄게 한다.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { z } from 'zod';

const { getIdToken, authState } = vi.hoisted(() => {
    const getIdToken = vi.fn();
    return {
        getIdToken,
        authState: { currentUser: { uid: 'user-a', getIdToken } },
    };
});
vi.mock('../../lib/firebase', () => ({ auth: authState }));

const captureError = vi.fn();
vi.mock('../../lib/sentry', () => ({ captureError: (...a: unknown[]) => captureError(...a) }));

import { apiFetch, clearApiCache } from '../../lib/api/client';

const Schema = z.object({ id: z.string(), name: z.string() });

function respondWith(body: unknown) {
    return vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response(JSON.stringify(body), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
        }),
    );
}

beforeEach(() => {
    getIdToken.mockClear().mockResolvedValue('test-token');
    captureError.mockClear();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    clearApiCache();
});

describe('apiFetch — 스키마 검증', () => {
    it('스키마를 주지 않으면 지금까지처럼 그대로 통과한다', async () => {
        respondWith({ 아무거나: true });

        await expect(apiFetch('/x', { cachePolicy: 'network-only' })).resolves.toEqual({ 아무거나: true });
        expect(captureError).not.toHaveBeenCalled();
    });

    it('스키마에 맞으면 데이터를 그대로 돌려준다', async () => {
        respondWith({ id: 'a', name: '홍길동' });

        const data = await apiFetch('/x', { cachePolicy: 'network-only', schema: Schema });

        expect(data).toEqual({ id: 'a', name: '홍길동' });
        expect(captureError).not.toHaveBeenCalled();
    });

    it('개발 모드에서 불일치는 즉시 throw한다', async () => {
        vi.stubEnv('DEV', true);
        respondWith({ id: 'a' });

        await expect(apiFetch('/x', { cachePolicy: 'network-only', schema: Schema })).rejects.toThrow(/응답 형식/);
    });

    it('프로덕션에서 불일치는 보고만 하고 데이터를 그대로 흘려보낸다', async () => {
        vi.stubEnv('DEV', false);
        respondWith({ id: 'a' });

        const data = await apiFetch('/x', { cachePolicy: 'network-only', schema: Schema });

        // 사용자 화면을 깨뜨리지 않는 쪽을 택한다
        expect(data).toEqual({ id: 'a' });
        expect(captureError).toHaveBeenCalledTimes(1);
    });

    it('보고에 엔드포인트와 어긋난 필드가 담긴다', async () => {
        vi.stubEnv('DEV', false);
        respondWith({ id: 'a' });

        await apiFetch('/clients?page=1', { cachePolicy: 'network-only', schema: Schema });

        const [err, context] = captureError.mock.calls[0] as [Error, Record<string, unknown>];
        expect(String(err.message)).toContain('/clients');
        expect(JSON.stringify(context)).toContain('name');
    });
});
