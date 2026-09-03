/**
 * apiFetch의 요청 취소(AbortSignal) 취급.
 *
 * 저장소에 AbortController 사용이 0건이었다 — 타이핑마다 날아간 검색 요청이 전부
 * 살아 있다가 순서가 뒤바뀌면 옛 결과가 최신 결과를 덮어썼다(2026-09-03 전수 감사).
 *
 * 위험한 지점은 in-flight 합치기다. 같은 경로의 GET을 하나로 합치는 최적화가 있는데,
 * 그 상태에서 한 호출자가 취소하면 같이 기다리던 다른 호출자까지 함께 죽는다.
 * signal을 준 요청은 합치기에 넣지도, 붙지도 않는다.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { getIdToken, authState } = vi.hoisted(() => {
    const getIdToken = vi.fn();
    return { getIdToken, authState: { currentUser: { uid: 'u', getIdToken } } };
});
vi.mock('../../lib/firebase', () => ({ auth: authState }));

import { apiFetch, clearApiCache } from '../../lib/api/client';

function jsonOnce(body: unknown) {
    return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
    });
}

beforeEach(() => {
    getIdToken.mockClear().mockResolvedValue('t');
    vi.restoreAllMocks();
    clearApiCache();
});

describe('signal 전달', () => {
    it('signal을 fetch로 그대로 넘긴다', async () => {
        // Response 본문은 한 번만 읽을 수 있다 — 호출마다 새로 만든다.
        const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonOnce([]));
        const controller = new AbortController();

        await apiFetch('/clients?search=김', { signal: controller.signal });

        const init = spy.mock.calls[0][1] as RequestInit;
        expect(init.signal).toBe(controller.signal);
    });

    it('취소하면 호출자에게 거부가 전달된다', async () => {
        // 실제 fetch처럼 — 이미 취소된 채로 불리면 즉시 거부한다.
        // (토큰 조회를 await하는 동안 abort가 먼저 일어날 수 있어 리스너만으로는 놓친다)
        vi.spyOn(globalThis, 'fetch').mockImplementation((_url, init) => {
            const signal = (init as RequestInit).signal;
            if (signal?.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
            return new Promise((_resolve, reject) => {
                signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
            });
        });
        const controller = new AbortController();

        const p = apiFetch('/clients?search=김', { signal: controller.signal });
        controller.abort();

        await expect(p).rejects.toThrow(/Abort/i);
    });
});

describe('in-flight 합치기와의 관계', () => {
    it('signal 없는 같은 경로 GET 둘은 하나로 합쳐진다 (기존 동작)', async () => {
        const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonOnce([{ id: 'a' }]));

        const [a, b] = await Promise.all([apiFetch('/clients'), apiFetch('/clients')]);

        expect(spy).toHaveBeenCalledTimes(1);
        expect(a).toEqual(b);
    });

    it('signal을 준 요청은 합치기에 붙지 않는다 — 취소가 남의 요청을 죽이면 안 된다', async () => {
        // Response 본문은 한 번만 읽을 수 있다 — 호출마다 새로 만든다.
        const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonOnce([]));
        const controller = new AbortController();

        await Promise.all([
            apiFetch('/clients?search=김'),
            apiFetch('/clients?search=김', { signal: controller.signal }),
        ]);

        // 합쳐졌다면 1회였을 것 — 각자 나가야 한다.
        expect(spy).toHaveBeenCalledTimes(2);
    });

    it('취소 가능한 요청이 남의 in-flight를 오염시키지 않는다', async () => {
        vi.spyOn(globalThis, 'fetch').mockImplementation((_url, init) => {
            const signal = (init as RequestInit).signal;
            if (!signal) return Promise.resolve(jsonOnce([{ id: 'plain' }]));
            if (signal.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
            return new Promise((_res, rej) => {
                signal.addEventListener('abort', () => rej(new DOMException('Aborted', 'AbortError')));
            });
        });

        const controller = new AbortController();
        const cancellable = apiFetch('/clients?search=김', { signal: controller.signal });
        const plain = apiFetch<{ id: string }[]>('/clients?search=김');

        controller.abort();

        await expect(cancellable).rejects.toThrow();
        // 취소와 무관한 요청은 멀쩡히 결과를 받아야 한다.
        await expect(plain).resolves.toEqual([{ id: 'plain' }]);
    });
});
