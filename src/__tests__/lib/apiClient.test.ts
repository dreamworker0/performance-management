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
