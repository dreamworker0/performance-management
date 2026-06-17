import { auth } from '../firebase';

const API_BASE = import.meta.env.VITE_API_URL ?? '/api';

export interface FetchOptions extends RequestInit {
  cachePolicy?: 'network-only' | 'cache-first' | 'stale-while-revalidate';
}

interface CacheEntry<T> {
  data: T;
  timestamp: number;
}

// Stale-While-Revalidate를 위한 인메모리 캐시 스토어
const cacheStore = new Map<string, CacheEntry<unknown>>();
const CACHE_TTL = 5 * 60 * 1000; // 5분

async function getToken(forceRefresh = false): Promise<string> {
  const token = await auth.currentUser?.getIdToken(forceRefresh);
  if (!token) throw new Error('로그인이 필요합니다.');
  return token;
}

async function fetchWithToken<T>(
  path: string,
  options: RequestInit,
  token: string,
): Promise<Response> {
  const saTestRole = typeof window !== 'undefined' ? localStorage.getItem('sa-test-role') : null;
  const saHeaders: Record<string, string> = {};
  if (saTestRole) {
    saHeaders['x-sa-test-role'] = saTestRole;
  }

  return fetch(`${API_BASE}${path}`, {
    // 인증 API 응답(특히 /users/me)은 절대 브라우저 캐시에 저장·재생되면 안 된다.
    // (미가입 시점의 404가 가입 후에도 캐시에서 재생돼 로그인이 막히던 버그 방지)
    cache: 'no-store',
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...saHeaders,
      ...options.headers,
    },
  });
}

// 실제 fetch를 실행하여 fresh 데이터를 리턴하는 헬퍼 함수
async function executeFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = await getToken();
  let res = await fetchWithToken<T>(path, options, token);

  if (res.status === 401 && auth.currentUser) {
    try {
      const freshToken = await getToken(true);
      res = await fetchWithToken<T>(path, options, freshToken);
    } catch {
      auth.signOut().catch(() => {});
      throw new ApiError(401, '세션이 만료되었습니다. 다시 로그인해주세요.');
    }
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    if (res.status === 401) {
      auth.signOut().catch(() => {});
    }
    throw new ApiError(res.status, body.error ?? '요청에 실패했습니다.', body);
  }

  if (res.status === 204) return undefined as unknown as T;
  return res.json() as Promise<T>;
}

// 백그라운드 비동기 캐시 재검증 수행 및 갱신 전파
async function revalidate<T>(path: string, options: RequestInit) {
  try {
    const freshData = await executeFetch<T>(path, options);
    const cached = cacheStore.get(path);

    if (JSON.stringify(cached?.data) !== JSON.stringify(freshData)) {
      cacheStore.set(path, { data: freshData, timestamp: Date.now() });
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('api-cache-updated', {
          detail: { path, data: freshData }
        }));
      }
    }
  } catch (err) {
    console.warn('[apiClient] Revalidation failed quietly:', err);
  }
}

// POST/PUT/DELETE 등의 요청이 들어왔을 때 연관 캐시 무효화
function invalidateRelatedCache(mutationPath: string) {
  const segments = mutationPath.split('/');
  if (segments.length < 2) return;
  const baseSegment = `/${segments[1]}`;

  for (const key of cacheStore.keys()) {
    if (key === baseSegment || key.startsWith(baseSegment + '/') || key.startsWith(baseSegment + '?')) {
      cacheStore.delete(key);
    }
  }
}

export async function apiFetch<T>(
  path: string,
  options: FetchOptions = {},
): Promise<T> {
  const method = options.method ?? 'GET';
  const policy = options.cachePolicy ?? (method === 'GET' ? 'stale-while-revalidate' : 'network-only');

  if (method !== 'GET') {
    invalidateRelatedCache(path);
  }

  if (method === 'GET' && (policy === 'stale-while-revalidate' || policy === 'cache-first')) {
    const cached = cacheStore.get(path);
    if (cached && (Date.now() - cached.timestamp < CACHE_TTL)) {
      if (policy === 'stale-while-revalidate') {
        revalidate<T>(path, options).catch(() => {});
      }
      return cached.data as T;
    }
  }

  const freshData = await executeFetch<T>(path, options);

  if (method === 'GET' && policy !== 'network-only') {
    cacheStore.set(path, { data: freshData, timestamp: Date.now() });
  }

  return freshData;
}

/**
 * blob 다운로드용 래퍼 (apiFetch와 동일한 인증·재시도 로직).
 * Content-Type을 JSON으로 강제하지 않으므로 CSV/PDF 다운로드에 사용한다.
 */
export async function apiFetchBlob(
  path: string,
  options: RequestInit = {},
): Promise<Blob> {
  const token = await getToken();

  const saTestRole = typeof window !== 'undefined' ? localStorage.getItem('sa-test-role') : null;
  const saHeaders: Record<string, string> = {};
  if (saTestRole) saHeaders['x-sa-test-role'] = saTestRole;

  const doFetch = (t: string) =>
    fetch(`${API_BASE}${path}`, {
      cache: 'no-store',
      ...options,
      headers: {
        Authorization: `Bearer ${t}`,
        ...saHeaders,
        ...options.headers,
      },
    });

  let res = await doFetch(token);

  if (res.status === 401 && auth.currentUser) {
    try {
      const freshToken = await getToken(true);
      res = await doFetch(freshToken);
    } catch {
      auth.signOut().catch(() => {});
      throw new ApiError(401, '세션이 만료되었습니다. 다시 로그인해주세요.');
    }
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    if (res.status === 401) auth.signOut().catch(() => {});
    throw new ApiError(res.status, body.error ?? '요청에 실패했습니다.', body);
  }

  return res.blob();
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly body?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}
