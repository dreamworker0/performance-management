import type { ZodType } from 'zod';
import { auth } from '../firebase';

const API_BASE = import.meta.env.VITE_API_URL ?? '/api';

export interface FetchOptions<T = unknown> extends RequestInit {
  cachePolicy?: 'network-only' | 'cache-first' | 'stale-while-revalidate';
  /**
   * 주면 응답을 런타임 검증한다. 없으면 지금까지처럼 타입 단정만 한다.
   * 검증 실패 시 개발에서는 throw, 프로덕션에서는 보고 후 데이터를 그대로 흘려보낸다.
   */
  schema?: ZodType<T>;
}

interface CacheEntry<T> {
  data: T;
  timestamp: number;
}

// Stale-While-Revalidate를 위한 인메모리 캐시 스토어
const cacheStore = new Map<string, CacheEntry<unknown>>();
const CACHE_TTL = 5 * 60 * 1000; // 5분

// 진행 중인 GET 요청 — 같은 경로를 동시에 요청하면 하나로 합친다.
// 여러 컴포넌트가 마운트되며 같은 목록을 각자 요청하던 것(캐시가 아직 비어 있는 첫 렌더에서
// 캐시가 막아 주지 못하는 구간)을 제거한다. 응답이 오면 항상 지운다.
const inFlightGets = new Map<string, Promise<unknown>>();

// 무효화 시퀀스 — mutation이 캐시를 지울 때마다 증가한다.
// 진행 중이던 GET/revalidate가 자신이 시작된 뒤 일어난 무효화(삭제)를 stale 값으로
// 캐시에 채워 넣는 레이스를 막기 위해, 요청 시작 시점의 시퀀스와 해당 경로가 마지막으로
// 무효화된 시퀀스를 비교한다. 무효화는 base 세그먼트(`/categories` 등) 단위로 기록해,
// 아직 캐시에 올라오지 않은(네트워크 진행 중인) 키까지 커버한다.
let invalidationSeq = 0;
const invalidatedSeqByBase = new Map<string, number>();

// 경로의 base 세그먼트(`/categories?year=1` → `/categories`)를 뽑는다.
// 쿼리스트링은 먼저 떼어내야 `/categories?year=1`의 base가 `/categories`로 잡힌다.
function baseSegmentOf(path: string): string | null {
  const segments = path.split('?')[0]!.split('/');
  if (segments.length < 2) return null;
  return `/${segments[1]}`;
}

// 이 경로가 startSeq 이후에 무효화(또는 전체 파기)됐는지 — 그렇다면 지금 받은 응답은
// mutation 이전 스냅샷일 수 있으므로 캐시에 쓰면 안 된다.
function invalidatedSince(path: string, startSeq: number): boolean {
  if (lastClearSeq > startSeq) return true;
  const base = baseSegmentOf(path);
  if (!base) return false;
  return (invalidatedSeqByBase.get(base) ?? 0) > startSeq;
}

// 캐시 소유자(uid) — 계정이 바뀌면 이전 사용자의 응답이 새 계정에 재생되지 않도록
// 전체 캐시를 파기한다. useAuth의 로그아웃 정리와 별개로 apiFetch 진입 시에도
// 소유자를 대조해(자기 치유) 401 강제 signOut 등 훅이 놓친 경로까지 방어한다.
let cacheOwnerUid: string | null = null;
let lastClearSeq = 0;

// 로그아웃·계정 전환 시 API 응답 캐시를 전부 비운다.
export function clearApiCache() {
  cacheStore.clear();
  invalidatedSeqByBase.clear();
  inFlightGets.clear();
  // 진행 중이던 revalidate가 clear 이후 완료되며 이전 사용자의 데이터를
  // 캐시에 되살리지 못하도록 무효화 시퀀스를 올려 기록한다.
  lastClearSeq = ++invalidationSeq;
}

function ensureCacheOwner() {
  const currentUid = auth.currentUser?.uid ?? null;
  if (currentUid !== cacheOwnerUid) {
    clearApiCache();
    cacheOwnerUid = currentUid;
  }
}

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
    if (res.status === 403) notifyForbidden(path);
    throw new ApiError(res.status, body.error ?? '요청에 실패했습니다.', body);
  }

  if (res.status === 204) return undefined as unknown as T;
  return res.json() as Promise<T>;
}

/**
 * 403 알림 — useAuth 가 듣고 /users/me 를 다시 읽는다.
 *
 * 화면의 역할은 로그인할 때 한 번 읽는다. 그 뒤 다른 관리자가 이 계정의 역할을 낮추면
 * 열려 있던 탭은 옛 역할로 메뉴를 그리고, 서버(PG 정본)만 403을 낸다(Sentry JAVASCRIPT-REACT-6X).
 * 403을 계기로 역할을 다시 읽으면 AuthGuard 가 바뀐 역할의 화면으로 보낸다.
 * /users/me 자신의 403은 퇴사·차단 신호라 useAuth 가 로그아웃으로 따로 처리한다 — 알리면 되풀이된다.
 */
export const API_FORBIDDEN_EVENT = 'api:forbidden';

function notifyForbidden(path: string) {
  if (typeof window === 'undefined') return;
  if (path.split('?')[0] === '/users/me') return;
  window.dispatchEvent(new CustomEvent(API_FORBIDDEN_EVENT, { detail: { path } }));
}

// 백그라운드 비동기 캐시 재검증 수행 및 갱신 전파
async function revalidate<T>(path: string, options: RequestInit) {
  // revalidate 시작 시점의 무효화 시퀀스를 붙잡아 둔다.
  const startSeq = invalidationSeq;
  try {
    const freshData = await executeFetch<T>(path, options);

    // 이 revalidate가 진행되는 동안 mutation이 이 경로를 무효화했거나 전체 캐시가
    // 파기(로그아웃·계정 전환)됐다면, 지금 들고 있는 데이터는 이전 스냅샷일 수 있으므로
    // 캐시에 쓰지 않는다.
    // (삭제된 캐시를 stale 값으로 되살려 이후 GET이 cache-hit으로 옛 데이터를 받던 버그 방지)
    if (invalidatedSince(path, startSeq)) return;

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
  const baseSegment = baseSegmentOf(mutationPath);
  if (!baseSegment) return;

  // 무효화할 base 세그먼트 목록. 기본은 요청 경로의 base 하나.
  const bases = [baseSegment];
  // 임포트 계열(`/import/categories`, `/import/users`)은 실제로는 대상 도메인
  // (`/categories`, `/users`) 목록을 바꾼다. 자기 base(`/import`)만 지우면 대상 도메인
  // 목록 캐시가 남아 일괄 업로드가 뒤늦게 반영되므로, 대상 도메인 base도 함께 무효화한다.
  if (baseSegment === '/import') {
    const target = mutationPath.split('?')[0]!.split('/')[2];
    if (target) bases.push(`/${target}`);
  }

  // 이 쓰기가 바꾸는 집계 캐시. 통계 화면 훅은 백그라운드 재검증을 다시 그리지 않으므로
  // 여기서 지우지 않으면 화면을 다시 열기 전까지(TTL 5분 안이면 그 뒤에도) 옛 숫자가 남는다.
  const aggregates = new Set<string>();
  for (const base of bases) {
    if (AGGREGATE_SOURCES.has(base)) aggregates.add('/statistics');
    if (RECORD_SOURCES.has(base)) aggregates.add('/categories');
  }

  const seq = ++invalidationSeq;
  for (const base of bases) {
    // base 세그먼트 단위로 무효화 시점을 기록한다. 이렇게 해야 아직 캐시에 올라오지
    // 않은(네트워크 진행 중인) 같은 base의 GET 응답까지 stale 판정으로 걸러낼 수 있다.
    invalidatedSeqByBase.set(base, seq);
    for (const key of cacheStore.keys()) {
      if (key === base || key.startsWith(base + '/') || key.startsWith(base + '?')) {
        cacheStore.delete(key);
      }
    }
  }
  for (const base of aggregates) {
    if (bases.includes(base)) continue; // 위에서 이미 통째로 지웠다
    invalidatedSeqByBase.set(base, seq);
    for (const key of cacheStore.keys()) {
      if (base === '/statistics'
        ? key === base || key.startsWith(base + '/') || key.startsWith(base + '?')
        : isCategoryRecordAggregate(key)) {
        cacheStore.delete(key);
      }
    }
  }
}

// 통계(`/statistics/*`)는 실적·이용자·사업·단체·명단으로 계산된다 — 이 base의 쓰기는 통계 캐시도 지운다.
const AGGREGATE_SOURCES = new Set(['/performance-records', '/clients', '/categories', '/partners', '/enrollments']);
// 사업별 진행률·출석 매트릭스(`/categories/:id/progress`·`/attendance-matrix`)는 실적·명단으로 계산된다.
// 사업 트리 캐시까지 버리지 않도록 `/categories` 아래에서는 이 두 경로만 지운다.
const RECORD_SOURCES = new Set(['/performance-records', '/enrollments']);
function isCategoryRecordAggregate(key: string): boolean {
  const pathOnly = key.split('?')[0]!;
  return pathOnly.startsWith('/categories/')
    && (pathOnly.endsWith('/progress') || pathOnly.endsWith('/attendance-matrix'));
}

/**
 * 특정 경로의 캐시를 버린다 — 훅의 refresh() 구현용.
 *
 * 진행 중이던 GET/revalidate가 이 시점 이후에 응답해도 캐시에 쓰지 못하도록
 * 무효화 시퀀스를 함께 올린다(mutation 경로와 동일한 보호).
 */
export function invalidateApiPath(path: string): void {
  const seq = ++invalidationSeq;
  const base = baseSegmentOf(path);
  if (base) invalidatedSeqByBase.set(base, seq);
  cacheStore.delete(path);
  inFlightGets.delete(path);
}

/**
 * 응답이 스키마와 어긋날 때의 처리.
 *
 * 사용자 화면을 깨뜨리지 않는 쪽을 우선한다 — 프로덕션에서는 보고만 하고 데이터를
 * 그대로 돌려준다. 개발에서는 즉시 throw해서 계약 변화를 바로 드러낸다.
 *
 * Sentry는 동적 import한다. 정적으로 끌어오면 비인증 경량 엔트리(lightEntry)
 * 번들에 SDK가 통째로 딸려 온다.
 */
async function reportSchemaMismatch(path: string, issues: unknown[]): Promise<void> {
  const endpoint = path.split('?')[0];
  const message = `[apiFetch] 응답 형식이 스키마와 다릅니다: ${endpoint}`;

  if (import.meta.env.DEV) {
    throw new Error(`${message} ${JSON.stringify(issues)}`);
  }

  const { captureError } = await import('../sentry');
  captureError(new Error(message), { endpoint, issues });
}

export async function apiFetch<T>(
  path: string,
  options: FetchOptions<T> = {},
): Promise<T> {
  const method = options.method ?? 'GET';
  const policy = options.cachePolicy ?? (method === 'GET' ? 'stale-while-revalidate' : 'network-only');

  // 캐시 소유자가 바뀌었으면(계정 전환) 이전 사용자의 캐시를 먼저 파기한다.
  ensureCacheOwner();

  if (method === 'GET' && (policy === 'stale-while-revalidate' || policy === 'cache-first')) {
    const cached = cacheStore.get(path);
    if (cached && (Date.now() - cached.timestamp < CACHE_TTL)) {
      if (policy === 'stale-while-revalidate') {
        revalidate<T>(path, options).catch(() => {});
      }
      return cached.data as T;
    }
  }

  // 이 요청이 시작된 시점의 무효화 시퀀스를 붙잡아 둔다. 요청이 네트워크에 머무는
  // 동안 다른 mutation이 이 경로를 무효화(seq 증가)했다면, 지금 받은 응답은
  // mutation 이전 스냅샷일 수 있으므로 캐시에 쓰지 않는다.
  const startSeq = invalidationSeq;

  let freshData: T;
  // network-only는 "지금 서버 값을 다시 받아라"는 뜻이므로 합치지 않는다 —
  // mutation 직후의 refresh가 mutation 이전에 시작된 요청에 합쳐지면 옛 데이터를 받는다.
  //
  // signal을 준 요청도 합치기에서 뺀다. 합쳐 놓으면 한 호출자의 abort가 같이 기다리던
  // 다른 호출자의 약속까지 거부시킨다 — 검색창의 취소가 남의 조회를 죽이는 셈이다.
  if (method === 'GET' && policy !== 'network-only' && !options.signal) {
    // 같은 경로의 GET이 이미 날아가 있으면 그 약속을 함께 기다린다(중복 요청 제거).
    // 캐시가 아직 비어 있는 첫 렌더에서 여러 컴포넌트가 같은 목록을 각자 요청하던 구간을 없앤다.
    const pending = inFlightGets.get(path) as Promise<T> | undefined;
    if (pending) {
      return await pending;
    }
    const p = executeFetch<T>(path, options).finally(() => {
      inFlightGets.delete(path);
    });
    inFlightGets.set(path, p as Promise<unknown>);
    freshData = await p;
  } else {
    freshData = await executeFetch<T>(path, options);
  }

  // 캐시에 넣기 전에 검증한다 — 어긋난 응답을 캐시에 눌러앉히지 않기 위해서다.
  if (options.schema) {
    const parsed = options.schema.safeParse(freshData);
    if (!parsed.success) {
      await reportSchemaMismatch(path, parsed.error.issues);
    }
  }

  if (method !== 'GET') {
    // mutation은 성공한 뒤에 관련 캐시를 무효화한다. (성공 전에 지우면 그 사이 진행 중이던
    // GET이 mutation 이전 데이터를 다시 캐시에 채워 넣어, 등록/수정이 뒤늦게 반영되던 버그)
    invalidateRelatedCache(path);
  } else if (policy !== 'network-only') {
    if (!invalidatedSince(path, startSeq)) {
      cacheStore.set(path, { data: freshData, timestamp: Date.now() });
    }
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
