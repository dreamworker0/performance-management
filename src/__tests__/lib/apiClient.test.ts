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

import { apiFetch, apiFetchBlob, clearApiCache, API_FORBIDDEN_EVENT } from '../../lib/api/client';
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

  it('mutation 진행 중 시작돼 있던 최초 GET이, 무효화 이후 stale 데이터를 캐시에 남기지 않는다', async () => {
    // 재현 시나리오(신규 사업 등록이 나중에야 반영되던 버그):
    //  - 목록 GET이 네트워크에 떠 있는 동안(mutation 이전 스냅샷을 읽는 중)
    //  - 사용자가 사업을 등록(POST)하면 목록 캐시가 무효화된다
    //  - 그런데 뒤늦게 끝난 GET이 "등록 이전" 목록을 캐시에 채워 넣으면
    //    이후 조회가 cache-hit으로 옛 목록을 돌려줘 새 사업이 안 보인다.
    const v1 = { list: ['old'] };
    const v2 = { list: ['old', 'new'] };

    // 진행 중이던 최초 GET(1번째 fetch)은 우리가 직접 resolve할 때까지 대기시킨다.
    let resolveGet1: (r: Response) => void = () => {};
    const get1Promise = new Promise<Response>((res) => { resolveGet1 = res; });

    let call = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
      call++;
      if (call === 1) return get1Promise;                        // 진행 중이던 최초 GET (지연)
      if (call === 2) return Promise.resolve(json({ ok: true })); // POST (무효화)
      return Promise.resolve(json(v2));                          // 이후 GET → fresh
    });

    // 1) 최초 GET 시작 (cache miss) — 응답은 아직 오지 않음
    const getInFlight = apiFetch('/things?y=1');
    // 2) 그 사이 사업 등록(POST) 완료 → '/things?y=1' 캐시 무효화
    await apiFetch('/things', { method: 'POST', body: '{}' });
    // 3) 지연됐던 최초 GET이 뒤늦게 등록-이전(v1) 데이터로 완료
    resolveGet1(json(v1));
    expect(await getInFlight).toEqual(v1); // 이 요청 자체는 자신이 받은 값을 반환
    await flush();

    // 4) 이후 GET은 stale v1이 아니라 네트워크의 v2를 받아야 한다.
    expect(await apiFetch('/things?y=1')).toEqual(v2);
  });

  it('임포트(POST /import/categories)는 대상 도메인(/categories) 목록 캐시도 무효화한다', async () => {
    const v1 = { list: ['old'] };
    const v2 = { list: ['old', 'imported'] };

    let call = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
      call++;
      if (call === 1) return Promise.resolve(json(v1));          // 최초 목록 GET (cache miss)
      if (call === 2) return Promise.resolve(json({ ok: true })); // POST /import/categories
      return Promise.resolve(json(v2));                          // 임포트 이후 목록 GET → fresh
    });

    // 1) 사업 목록 조회 → v1 캐시
    expect(await apiFetch('/categories?year=1')).toEqual(v1);
    // 2) CSV 임포트(대상 도메인이 /import가 아니라 /categories인 요청)
    await apiFetch('/import/categories', { method: 'POST', body: '{}' });
    // 3) 이후 목록 조회는 stale v1이 아니라 임포트가 반영된 v2를 받아야 한다.
    expect(await apiFetch('/categories?year=1')).toEqual(v2);
  });

  // 실적을 입력한 뒤 통계·진행률 화면으로 가면, 5분 TTL 안에서는 입력 전 숫자가 그대로 나왔다.
  // 통계 화면 훅(useAsyncData)은 백그라운드 재검증 결과를 다시 그리지 않아 그 화면을 다시
  // 열기 전까지 옛 숫자가 남는다. 실적을 바꾸는 쓰기는 실적을 집계하는 캐시도 지워야 한다.
  it.each([
    ['/performance-records', '/statistics/by-category?year=2026'],
    ['/performance-records/bulk', '/statistics/performance-overview?year=2026'],
    ['/performance-records', '/categories/cat-1/progress?year=2026'],
    ['/performance-records', '/categories/cat-1/attendance-matrix?year=2026&month=11'],
    ['/enrollments', '/categories/cat-1/attendance-matrix?year=2026&month=11'],
    ['/clients', '/statistics/by-age?year=2026'],
    ['/categories', '/statistics/by-category?year=2026'],
    ['/import/performance-records', '/statistics/by-category?year=2026'],
  ])('%s 쓰기는 %s 캐시도 무효화한다', async (mutationPath, aggregatePath) => {
    let call = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
      call++;
      if (call === 1) return Promise.resolve(json({ total: 1 })); // 집계 조회 (cache miss)
      if (call === 2) return Promise.resolve(json({ ok: true })); // 실적 쓰기
      return Promise.resolve(json({ total: 2 }));                 // 쓰기 이후 집계 조회
    });

    expect(await apiFetch(aggregatePath)).toEqual({ total: 1 });
    await apiFetch(mutationPath, { method: 'POST', body: '{}' });
    expect(await apiFetch(aggregatePath)).toEqual({ total: 2 });
  });

  it('실적과 무관한 쓰기는 통계 캐시를 건드리지 않는다', async () => {
    let call = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
      call++;
      if (call === 1) return Promise.resolve(json({ total: 1 }));
      if (call === 2) return Promise.resolve(json({ ok: true }));
      return Promise.resolve(json({ total: 2 }));
    });

    await apiFetch('/statistics/by-category?year=2026');
    await apiFetch('/notifications/read-all', { method: 'POST', body: '{}' });
    // 캐시 적중 — 백그라운드 재검증은 돌지만 반환값은 캐시의 것이다.
    expect(await apiFetch('/statistics/by-category?year=2026')).toEqual({ total: 1 });
  });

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

// 다른 관리자가 이 계정의 역할을 낮추면 열려 있던 탭은 옛 역할로 화면을 그린 채 403을 받는다
// (Sentry JAVASCRIPT-REACT-6X). 403을 알려 useAuth가 /users/me를 다시 읽게 한다.
describe('apiFetch — 403 알림 (역할 변경 따라잡기)', () => {
  const forbidden = () =>
    new Response(JSON.stringify({ error: '권한이 없습니다.' }), { status: 403, headers: { 'Content-Type': 'application/json' } });

  function listen() {
    const paths: string[] = [];
    const handler = (e: Event) => paths.push((e as CustomEvent<{ path: string }>).detail.path);
    window.addEventListener(API_FORBIDDEN_EVENT, handler);
    return { paths, stop: () => window.removeEventListener(API_FORBIDDEN_EVENT, handler) };
  }

  it('403을 받으면 ApiError를 그대로 던지고 api:forbidden 이벤트를 알린다', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(forbidden());
    const l = listen();
    await expect(apiFetch('/users/pre-registered', { cachePolicy: 'network-only' }))
      .rejects.toMatchObject({ status: 403, message: '권한이 없습니다.' });
    l.stop();
    expect(l.paths).toEqual(['/users/pre-registered']);
  });

  it('/users/me 의 403(퇴사·차단)은 알리지 않는다 — useAuth가 따로 로그아웃 처리한다', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(forbidden());
    const l = listen();
    await expect(getMe()).rejects.toMatchObject({ status: 403 });
    l.stop();
    expect(l.paths).toEqual([]);
  });

  it('403이 아닌 실패는 알리지 않는다', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: 'x' }), { status: 400, headers: { 'Content-Type': 'application/json' } }),
    );
    const l = listen();
    await expect(apiFetch('/users', { cachePolicy: 'network-only' })).rejects.toMatchObject({ status: 400 });
    l.stop();
    expect(l.paths).toEqual([]);
  });
});
