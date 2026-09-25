// ── 인증 사용자 조회 캐시 ─────────────────────────────────────────────
// authenticate 는 매 요청 PG 에서 사용자(역할·기관·상태·권한)를 읽는다. DB 가 ap-southeast-1,
// Cloud Run 이 asia-northeast3 라 이 조회 하나가 모든 API 요청에 왕복 한 번을 더한다.
// 짧은 TTL 로 인스턴스 메모리에 담아 그 왕복을 줄인다.
//
// ⚠️ 보안과 맞바꾼 부분 — 결정: 2026-09-25, TTL 30초.
//   Cloud Run 은 최대 20 인스턴스까지 뜨고 이 캐시는 인스턴스마다 따로다. 쓰기가 일어난
//   인스턴스는 곧바로 지우지만(lib/prisma.ts 확장 → invalidateAuthCacheForWrite),
//   다른 인스턴스에는 최대 TTL 동안 옛 값이 남는다. 즉 퇴사·강등이 API 에 **최대 30초**
//   늦게 반영될 수 있다. Firestore·Storage 규칙 쪽은 ID 토큰 수명 때문에 이미 최대 1시간이다.
//   TTL 을 늘리기 전에 이 창을 다시 판단한다.
//
// 차단(disabled·resigned) 사용자와 미등록 사용자는 담지 않는다 — 거절 응답은 매번 DB 로 확인한다.

export const AUTH_USER_CACHE_TTL_MS = 30_000;
export const AUTH_USER_CACHE_MAX = 5_000;

/** authenticate 가 읽는 모양 그대로. */
export interface CachedAuthUser {
  id: string;
  role: string;
  organizationId: string | null;
  status: string;
  teamId: string | null;
  adminPagePermissions: unknown;
  organization: { status: string; rolePermissionTemplates: unknown } | null;
}

interface Entry {
  value: CachedAuthUser;
  expiresAt: number;
}

// Map 은 넣은 순서를 지키므로 첫 키가 가장 오래된 항목이다.
const cache = new Map<string, Entry>();

export function getCachedAuthUser(uid: string, now = Date.now()): CachedAuthUser | undefined {
  const entry = cache.get(uid);
  if (!entry) return undefined;
  if (now >= entry.expiresAt) {
    cache.delete(uid);
    return undefined;
  }
  return entry.value;
}

export function setCachedAuthUser(user: CachedAuthUser, now = Date.now()): void {
  if (user.status === 'disabled' || user.status === 'resigned') return;
  cache.delete(user.id);
  cache.set(user.id, { value: user, expiresAt: now + AUTH_USER_CACHE_TTL_MS });
  while (cache.size > AUTH_USER_CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

export function invalidateAuthUser(uid: string): void {
  cache.delete(uid);
}

export function invalidateAuthOrganization(organizationId: string): void {
  for (const [uid, entry] of cache) {
    if (entry.value.organizationId === organizationId) cache.delete(uid);
  }
}

export function clearAuthUserCache(): void {
  cache.clear();
}

const WRITE_OPS = new Set([
  'create', 'createMany', 'createManyAndReturn',
  'update', 'updateMany', 'updateManyAndReturn',
  'upsert', 'delete', 'deleteMany',
]);

/**
 * Prisma 쓰기 뒤에 부른다(lib/prisma.ts 확장). 캐시 내용에 닿는 모델은 User·Organization 둘뿐이다.
 * id 로 특정되면 그것만, 특정되지 않는 일괄 쓰기는 전부 지운다 — 쓰기는 드물어 비용이 작다.
 */
export function invalidateAuthCacheForWrite(model: string | undefined, operation: string, args: unknown): void {
  if (!WRITE_OPS.has(operation)) return;
  if (model !== 'User' && model !== 'Organization') return;

  const where = (args as { where?: { id?: unknown } } | undefined)?.where;
  const id = typeof where?.id === 'string' ? where.id : undefined;

  if (!id) {
    clearAuthUserCache();
  } else if (model === 'User') {
    invalidateAuthUser(id);
  } else {
    invalidateAuthOrganization(id);
  }
}
