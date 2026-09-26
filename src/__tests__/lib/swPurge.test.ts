/**
 * public/sw-purge.js — 구버전 서비스 워커·캐시 강제 퍼지.
 *
 * 퍼지할 것이 없는 첫 방문자까지 1초 뒤 새로고침하고 있었다(2026-09-26, E2E 흔들림 추적 중 발견).
 * 새로고침은 실제로 무언가를 지웠을 때만 한다.
 *
 * 스크립트는 번들되지 않는 정적 파일이라 원문을 읽어, 전역(window·navigator·caches 등)을
 * 매개변수로 가린 함수로 실행한다.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const SRC = readFileSync(resolve(__dirname, '../../../public/sw-purge.js'), 'utf8');
const VER = SRC.match(/PURGE_VER\s*=\s*'([^']+)'/)?.[1];

interface Env {
    registrations?: number;
    cacheNames?: string[];
    stored?: string | null;
}

async function run({ registrations = 0, cacheNames = [], stored = null }: Env) {
    const unregister = vi.fn();
    const deleteCache = vi.fn();
    const reload = vi.fn();
    const store = new Map<string, string>();
    if (stored !== null) store.set('sw_purge_v', stored);

    const navigator = {
        serviceWorker: {
            getRegistrations: () => Promise.resolve(Array.from({ length: registrations }, () => ({ unregister }))),
        },
    };
    const caches = { keys: () => Promise.resolve(cacheNames), delete: deleteCache };
    const window = { caches };
    const localStorage = {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => { store.set(k, v); },
    };
    const location = { reload };
    const indexedDB = { databases: () => Promise.resolve([]), deleteDatabase: vi.fn() };
    const setTimeout = (fn: () => void) => fn();

    new Function('window', 'navigator', 'caches', 'localStorage', 'location', 'indexedDB', 'setTimeout', SRC)(
        window, navigator, caches, localStorage, location, indexedDB, setTimeout,
    );
    // 스크립트 안의 Promise 체인이 끝나기를 기다린다
    await new Promise((r) => globalThis.setTimeout(r, 0));
    return { unregister, deleteCache, reload, store };
}

describe('sw-purge.js', () => {
    beforeEach(() => {
        expect(VER, 'PURGE_VER 를 찾지 못했다(playwright.config.js 도 이 값을 읽는다)').toBeTruthy();
    });

    it('지울 것이 없는 첫 방문자는 새로고침하지 않는다', async () => {
        const { reload, store } = await run({});
        expect(reload).not.toHaveBeenCalled();
        // 표식은 남겨 다음 방문에 다시 검사하지 않는다
        expect(store.get('sw_purge_v')).toBe(VER);
    });

    it('남아 있던 서비스 워커를 지웠으면 새로고침한다', async () => {
        const { unregister, reload } = await run({ registrations: 2 });
        expect(unregister).toHaveBeenCalledTimes(2);
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('남아 있던 캐시를 지웠으면 새로고침한다', async () => {
        const { deleteCache, reload } = await run({ cacheNames: ['workbox-precache-v2'] });
        expect(deleteCache).toHaveBeenCalledWith('workbox-precache-v2');
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('이미 이 버전으로 퍼지했으면 아무것도 하지 않는다', async () => {
        const { unregister, reload } = await run({ registrations: 1, stored: VER! });
        expect(unregister).not.toHaveBeenCalled();
        expect(reload).not.toHaveBeenCalled();
    });
});
