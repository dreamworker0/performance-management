import { auth } from '../firebase';

const API_BASE = import.meta.env.VITE_API_URL ?? '/api';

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
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...saHeaders,
      ...options.headers,
    },
  });
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const token = await getToken();
  let res = await fetchWithToken<T>(path, options, token);

  // 401 첫 번째 응답: 로그인 직후 타이밍 이슈(checkRevoked 동기화 지연) 대응.
  // 토큰을 강제 갱신(forceRefresh=true) 후 1회 재시도한다.
  // 재시도 후에도 401이면 계정이 실제로 무효이므로 로그아웃 처리한다.
  if (res.status === 401 && auth.currentUser) {
    try {
      const freshToken = await getToken(true); // 강제 갱신
      res = await fetchWithToken<T>(path, options, freshToken);
    } catch {
      // 토큰 갱신 자체가 실패하면(계정 삭제 등) 로그아웃
      auth.signOut().catch(() => {});
      throw new ApiError(401, '세션이 만료되었습니다. 다시 로그인해주세요.');
    }
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    // 재시도 후에도 401이면 계정이 무효이므로 로컬 세션도 파기
    if (res.status === 401) {
      auth.signOut().catch(() => {});
    }
    throw new ApiError(res.status, body.error ?? '요청에 실패했습니다.', body);
  }

  if (res.status === 204) return undefined as unknown as T;
  return res.json() as Promise<T>;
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

  // Content-Type을 주입하지 않아야 multipart/form-data 등 바이너리 응답이 깨지지 않는다.
  const saTestRole = typeof window !== 'undefined' ? localStorage.getItem('sa-test-role') : null;
  const saHeaders: Record<string, string> = {};
  if (saTestRole) saHeaders['x-sa-test-role'] = saTestRole;

  const doFetch = (t: string) =>
    fetch(`${API_BASE}${path}`, {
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
    // 응답 본문 전체 보존 — 진단용 추가 필드(kakaoDetail, keyLength 등) 접근에 사용
    public readonly body?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}
