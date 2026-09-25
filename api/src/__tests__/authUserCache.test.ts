import { describe, it, expect, beforeEach } from 'vitest';
import {
  getCachedAuthUser,
  setCachedAuthUser,
  invalidateAuthUser,
  invalidateAuthOrganization,
  clearAuthUserCache,
  invalidateAuthCacheForWrite,
  AUTH_USER_CACHE_TTL_MS,
  AUTH_USER_CACHE_MAX,
  type CachedAuthUser,
} from '../lib/authUserCache.js';

function user(id: string, organizationId: string | null = 'org1'): CachedAuthUser {
  return {
    id,
    role: 'employee',
    organizationId,
    status: 'active',
    teamId: null,
    adminPagePermissions: null,
    organization: organizationId ? { status: 'approved', rolePermissionTemplates: null } : null,
  };
}

beforeEach(() => clearAuthUserCache());

describe('authUserCache — 인증 사용자 조회 캐시', () => {
  it('넣은 값을 TTL 안에서는 돌려준다', () => {
    setCachedAuthUser(user('u1'), 1_000);
    expect(getCachedAuthUser('u1', 1_000 + AUTH_USER_CACHE_TTL_MS - 1)?.id).toBe('u1');
  });

  it('TTL(30초)이 지나면 없는 것으로 본다', () => {
    expect(AUTH_USER_CACHE_TTL_MS).toBe(30_000);
    setCachedAuthUser(user('u1'), 1_000);
    expect(getCachedAuthUser('u1', 1_000 + AUTH_USER_CACHE_TTL_MS)).toBeUndefined();
  });

  it('차단(disabled·resigned) 사용자는 넣지 않는다', () => {
    setCachedAuthUser({ ...user('u1'), status: 'disabled' }, 0);
    setCachedAuthUser({ ...user('u2'), status: 'resigned' }, 0);
    expect(getCachedAuthUser('u1', 0)).toBeUndefined();
    expect(getCachedAuthUser('u2', 0)).toBeUndefined();
  });

  it('상한을 넘으면 가장 오래 넣은 것부터 버린다', () => {
    for (let i = 0; i <= AUTH_USER_CACHE_MAX; i++) setCachedAuthUser(user(`u${i}`), 0);
    expect(getCachedAuthUser('u0', 0)).toBeUndefined();
    expect(getCachedAuthUser(`u${AUTH_USER_CACHE_MAX}`, 0)).toBeDefined();
  });

  it('사용자 단위로 지운다', () => {
    setCachedAuthUser(user('u1'), 0);
    setCachedAuthUser(user('u2'), 0);
    invalidateAuthUser('u1');
    expect(getCachedAuthUser('u1', 0)).toBeUndefined();
    expect(getCachedAuthUser('u2', 0)).toBeDefined();
  });

  it('기관 단위로 그 기관 소속만 지운다', () => {
    setCachedAuthUser(user('a', 'orgA'), 0);
    setCachedAuthUser(user('b', 'orgB'), 0);
    invalidateAuthOrganization('orgA');
    expect(getCachedAuthUser('a', 0)).toBeUndefined();
    expect(getCachedAuthUser('b', 0)).toBeDefined();
  });
});

// lib/prisma.ts 확장이 모든 쓰기 뒤에 이 함수를 부른다 — 쓰기 지점을 하나하나 찾아
// 무효화를 붙이면 새 코드가 빠뜨린다. 모델 단위로 한 곳에서 지운다.
describe('invalidateAuthCacheForWrite — Prisma 쓰기 후 무효화', () => {
  beforeEach(() => {
    setCachedAuthUser(user('u1', 'orgA'), 0);
    setCachedAuthUser(user('u2', 'orgB'), 0);
  });

  it('User 를 id 로 고치면 그 사용자만 지운다', () => {
    invalidateAuthCacheForWrite('User', 'update', { where: { id: 'u1' }, data: { status: 'resigned' } });
    expect(getCachedAuthUser('u1', 0)).toBeUndefined();
    expect(getCachedAuthUser('u2', 0)).toBeDefined();
  });

  it.each(['upsert', 'delete'])('User %s 도 id 로 지운다', (op) => {
    invalidateAuthCacheForWrite('User', op, { where: { id: 'u2' } });
    expect(getCachedAuthUser('u2', 0)).toBeUndefined();
  });

  it('id 를 특정할 수 없는 User 일괄 쓰기는 전부 지운다', () => {
    invalidateAuthCacheForWrite('User', 'updateMany', { where: { organizationId: 'orgA' }, data: {} });
    expect(getCachedAuthUser('u1', 0)).toBeUndefined();
    expect(getCachedAuthUser('u2', 0)).toBeUndefined();
  });

  it('Organization 을 id 로 고치면 그 기관 소속만 지운다(상태·권한 템플릿)', () => {
    invalidateAuthCacheForWrite('Organization', 'update', { where: { id: 'orgA' }, data: { status: 'deleted' } });
    expect(getCachedAuthUser('u1', 0)).toBeUndefined();
    expect(getCachedAuthUser('u2', 0)).toBeDefined();
  });

  it('읽기와 다른 모델 쓰기는 건드리지 않는다', () => {
    invalidateAuthCacheForWrite('User', 'findUnique', { where: { id: 'u1' } });
    invalidateAuthCacheForWrite('Client', 'update', { where: { id: 'u1' } });
    expect(getCachedAuthUser('u1', 0)).toBeDefined();
  });
});
