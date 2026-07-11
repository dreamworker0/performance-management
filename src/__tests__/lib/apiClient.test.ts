import { describe, it, expect, vi, beforeEach } from 'vitest';

// firebase auth 모킹 — 유효 토큰을 돌려주는 currentUser (계정 전환 테스트를 위해 교체 가능)
const { getIdToken, authState } = vi.hoisted(() => {
  const getIdToken = vi.fn();
  return {
    getIdToken,
    authState: {
      currentUser: { uid: 'user-a', getIdToken } as { uid: string; getIdToken: typeof getIdToken } | null,
    },
  };
});
vi.mock('../../lib/firebase', () => ({
  auth: authState,
}));

import { apiFetch, apiFetchBlob, clearApiCache } from '../../lib/api/client';
import { getMe } from '../../lib/api/users';

beforeEach(() => {
  getIdToken.mockClear().mockResolvedValue('test-token');
  vi.restoreAllMocks();
  authState.currentUser = { uid: 'user-a', getIdToken };
  clearApiCache();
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

describe('apiFetch — 계정별 캐시 격리', () => {
  const json = (obj: unknown) =>
    new Response(JSON.stringify(obj), { status: 200, headers: { 'Content-Type': 'application/json' } });

  const flush = async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  };

  it('clearApiCache() 호출 후에는 캐시 히트 없이 네트워크로 다시 요청한다', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
      .mockImplementation(() => Promise.resolve(json({ v: 1 })));

    await apiFetch('/clients', { cachePolicy: 'cache-first' });
    await apiFetch('/clients', { cachePolicy: 'cache-first' }); // 캐시 히트
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    clearApiCache();

    await apiFetch('/clients', { cachePolicy: 'cache-first' });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('A 계정의 캐시가 B 계정에게 반환되지 않는다 (소유자 가드)', async () => {
    const dataA = { name: 'A기관 사용자' };
    const dataB = { name: 'B기관 사용자' };

    const fetchSpy = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json(dataA))
      .mockResolvedValueOnce(json(dataB));

    // A 계정으로 조회 → 캐시 적재
    expect(await apiFetch('/organizations/me', { cachePolicy: 'cache-first' })).toEqual(dataA);
    expect(await apiFetch('/organizations/me', { cachePolicy: 'cache-first' })).toEqual(dataA);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // 로그아웃 정리(clearApiCache)가 누락됐다고 가정하고 B 계정으로 전환
    authState.currentUser = { uid: 'user-b', getIdToken };

    // 같은 경로 조회 — A의 캐시가 아니라 네트워크의 B 데이터가 와야 한다.
    expect(await apiFetch('/organizations/me', { cachePolicy: 'cache-first' })).toEqual(dataB);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('진행 중이던 revalidate가 clearApiCache() 이후 이전 사용자의 데이터를 캐시에 되살리지 않는다', async () => {
    const vA = { list: ['A 데이터'] };
    const vB = { list: ['B 데이터'] };

    let resolveRevalidate: (r: Response) => void = () => {};
    const revalidatePromise = new Promise<Response>((res) => { resolveRevalidate = res; });

    let call = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
      call++;
      if (call === 1) return Promise.resolve(json(vA)); // 최초 GET (cache miss)
      if (call === 2) return revalidatePromise;          // cache-hit이 띄운 revalidate (지연)
      return Promise.resolve(json(vB));                  // clear 이후의 GET → fresh
    });

    // 1) A 계정 GET → 캐시 적재
    expect(await apiFetch('/records?x=1')).toEqual(vA);
    // 2) 캐시 히트 → 백그라운드 revalidate 시작 (지연 상태)
    expect(await apiFetch('/records?x=1')).toEqual(vA);
    // 3) 로그아웃 → 캐시 전체 파기
    clearApiCache();
    // 4) 지연됐던 A의 revalidate가 뒤늦게 완료
    resolveRevalidate(json(vA));
    await flush();

    // 5) 이후 GET은 A의 되살아난 캐시가 아니라 네트워크 데이터를 받아야 한다.
    expect(await apiFetch('/records?x=1')).toEqual(vB);
  });

  it('getMe()는 항상 네트워크로 요청한다 (network-only)', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
      .mockImplementation(() => Promise.resolve(json({ id: 'u1' })));

    await getMe();
    await getMe();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });
});
