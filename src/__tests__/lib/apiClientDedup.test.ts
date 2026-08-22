/**
 * apiFetch의 동시 GET 합치기(in-flight dedup) 검증.
 *
 * 배경: TanStack Query를 걷어내면서 그쪽이 해 주던 in-flight 중복 제거를 수제 캐시로 옮겼다.
 * 캐시는 "응답이 온 뒤"부터 효과가 있어서, 첫 렌더에 여러 컴포넌트가 같은 목록을 각자
 * 요청하는 구간은 막아 주지 못했다. 그 구간을 합쳐서 요청 수를 줄인다.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { getIdToken, authState } = vi.hoisted(() => {
  const getIdToken = vi.fn();
  return {
    getIdToken,
    authState: { currentUser: { uid: 'user-a', getIdToken } as { uid: string; getIdToken: typeof getIdToken } | null },
  };
});
vi.mock('../../lib/firebase', () => ({ auth: authState }));

import { apiFetch, clearApiCache, invalidateApiPath } from '../../lib/api/client';

beforeEach(() => {
  getIdToken.mockClear().mockResolvedValue('test-token');
  vi.restoreAllMocks();
  authState.currentUser = { uid: 'user-a', getIdToken };
  clearApiCache();
});

/** 응답을 수동으로 풀 수 있는 fetch 스텁. */
function deferredFetch(body: unknown) {
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
    await gate;
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  return { spy, release };
}

describe('apiFetch — 동시 GET 합치기', () => {
  it('같은 경로를 동시에 요청하면 네트워크 요청은 1건이다', async () => {
    const { spy, release } = deferredFetch({ id: 'org-1' });

    const p1 = apiFetch('/organizations/me');
    const p2 = apiFetch('/organizations/me');
    const p3 = apiFetch('/organizations/me');
    release();

    const [a, b, c] = await Promise.all([p1, p2, p3]);

    expect(spy).toHaveBeenCalledTimes(1);
    expect(a).toEqual({ id: 'org-1' });
    expect(b).toEqual({ id: 'org-1' });
    expect(c).toEqual({ id: 'org-1' });
  });

  it('다른 경로는 합치지 않는다', async () => {
    const { spy, release } = deferredFetch({ ok: true });

    const p1 = apiFetch('/organizations/me');
    const p2 = apiFetch('/clients');
    release();
    await Promise.all([p1, p2]);

    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('응답이 끝난 뒤의 요청은 캐시가 받는다 (합치기 항목이 남지 않는다)', async () => {
    const { spy, release } = deferredFetch({ id: 'org-1' });
    const first = apiFetch('/organizations/me');
    release();
    await first;

    await apiFetch('/organizations/me', { cachePolicy: 'cache-first' });
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('network-only는 진행 중인 요청에 합치지 않는다 (mutation 직후 refresh가 옛 값을 받지 않도록)', async () => {
    const { spy, release } = deferredFetch({ id: 'org-1' });

    const stale = apiFetch('/organizations/me');            // 진행 중
    const forced = apiFetch('/organizations/me', { cachePolicy: 'network-only' });
    release();
    await Promise.all([stale, forced]);

    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('요청이 실패해도 합치기 항목이 남지 않는다 (다음 요청이 재시도된다)', async () => {
    // Response는 본문을 한 번만 읽을 수 있어 호출마다 새로 만든다
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () => new Response(JSON.stringify({ error: '서버 오류' }), { status: 500 }),
    );

    await expect(apiFetch('/clients')).rejects.toThrow();
    await expect(apiFetch('/clients')).rejects.toThrow();

    expect(spy).toHaveBeenCalledTimes(2);
  });
});

describe('invalidateApiPath', () => {
  it('해당 경로의 캐시를 버려 다음 요청이 네트워크를 탄다', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () => new Response(JSON.stringify({ id: 'org-1' }), {
        status: 200, headers: { 'Content-Type': 'application/json' },
      }),
    );

    await apiFetch('/organizations/me', { cachePolicy: 'cache-first' });
    await apiFetch('/organizations/me', { cachePolicy: 'cache-first' });
    expect(spy).toHaveBeenCalledTimes(1); // 두 번째는 캐시 히트

    invalidateApiPath('/organizations/me');
    await apiFetch('/organizations/me', { cachePolicy: 'cache-first' });
    expect(spy).toHaveBeenCalledTimes(2);
  });
});
