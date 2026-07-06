import { describe, it, expect, vi, beforeEach } from 'vitest';

// firebase auth 모킹 — 유효 토큰을 돌려주는 currentUser
const { getIdToken } = vi.hoisted(() => ({ getIdToken: vi.fn() }));
vi.mock('../../lib/firebase', () => ({
  auth: { currentUser: { getIdToken } },
}));

import { apiFetch, apiFetchBlob } from '../../lib/api/client';

beforeEach(() => {
  getIdToken.mockClear().mockResolvedValue('test-token');
  vi.restoreAllMocks();
});

describe('apiFetch — API 응답 캐시 금지', () => {
  it('GET 요청을 cache: "no-store"로 보낸다 (브라우저가 404 등 응답을 캐시·재생하지 못하게)', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ id: 'u1' }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    );

    await apiFetch('/users/me', { cachePolicy: 'network-only' });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const init = fetchSpy.mock.calls[0][1] as RequestInit;
    expect(init.cache).toBe('no-store');
  });

  it('blob 다운로드(apiFetchBlob)도 cache: "no-store"로 보낸다', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('csv', { status: 200 }),
    );

    await apiFetchBlob('/exports/sample.csv');

    const init = fetchSpy.mock.calls[0][1] as RequestInit;
    expect(init.cache).toBe('no-store');
  });
});

describe('apiFetch — SWR 캐시 무효화', () => {
  const json = (obj: unknown) =>
    new Response(JSON.stringify(obj), { status: 200, headers: { 'Content-Type': 'application/json' } });

  // 마이크로태스크 큐를 여러 번 비워 백그라운드 revalidate의 .then 체인을 흘려보낸다.
  const flush = async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  };

  it('mutation 무효화 진행 중 뒤늦게 끝난 revalidate가 삭제된 캐시를 stale 값으로 되살리지 않는다', async () => {
    const v1 = { list: ['old'] };
    const v2 = { list: ['old', 'new'] };

    // revalidate용(2번째 호출) fetch는 우리가 직접 resolve할 때까지 대기시킨다.
    let resolveRevalidate: (r: Response) => void = () => {};
    const revalidatePromise = new Promise<Response>((res) => { resolveRevalidate = res; });

    let call = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
      call++;
      if (call === 1) return Promise.resolve(json(v1)); // 최초 GET (cache miss)
      if (call === 2) return revalidatePromise;          // cache-hit이 띄운 revalidate (지연)
      if (call === 3) return Promise.resolve(json({ ok: true })); // POST (무효화)
      return Promise.resolve(json(v2));                  // 무효화 이후의 GET → fresh
    });

    // 1) 최초 GET → v1 캐시
    expect(await apiFetch('/things?y=1')).toEqual(v1);
    // 2) 캐시 히트 → v1 즉시 반환 + 백그라운드 revalidate(2번째 fetch) 시작
    expect(await apiFetch('/things?y=1')).toEqual(v1);
    // 3) mutation → '/things?y=1' 캐시 무효화(삭제)
    await apiFetch('/things', { method: 'POST', body: '{}' });
    // 4) 지연됐던 revalidate가 뒤늦게 (업로드 이전 스냅샷) v1으로 완료
    resolveRevalidate(json(v1));
    await flush();

    // 5) 무효화 이후의 GET은 네트워크에서 v2를 받아와야 한다.
    //    (revalidate가 삭제된 캐시를 v1으로 되살렸다면 cache-hit으로 stale v1이 반환된다 → 버그)
    expect(await apiFetch('/things?y=1')).toEqual(v2);
  });
});
