/**
 * 관리자 화면 페이지 권한(none/read/write)의 서버 측 해석.
 *
 * 프론트 src/types/user.ts의 resolveRolePermissions와 동일한 로직을 유지해야 한다.
 * (프론트와 API가 별도 패키지라 코드를 공유할 수 없어 포팅 — 동기화는
 *  __tests__/pagePermissions.test.ts의 매트릭스 테스트로 검증한다.)
 */
import type { Role } from '../middleware/auth.js';

/** 관리자 화면 페이지 키 목록 */
export const ADMIN_PAGE_KEYS = [
  'dashboard',
  'employees',
  'clients',
  'partners',
  'categories',
  'records',
  'enrollments',
  'progress',
  'master',
] as const;

export type AdminPageKey = (typeof ADMIN_PAGE_KEYS)[number];

export type AdminPagePermissionLevel = 'none' | 'read' | 'write';

/** 직원 개인별 관리자 메뉴 접근 권한 맵. 키가 없는 페이지는 'none'으로 취급한다. */
export type AdminPagePermissions = Partial<Record<AdminPageKey, AdminPagePermissionLevel>>;

export type OverridableRole = 'employee' | 'instructor' | 'teamLeader' | 'nutritionist';
export type RolePermissionTemplates = Partial<Record<OverridableRole, AdminPagePermissions>>;

/** 역할별 시스템 기본 허용 페이지 (마지막 폴백). */
export const ROLE_ADMIN_PAGES: Partial<Record<Role, readonly AdminPageKey[]>> = {
  employee: ['dashboard', 'records'],
  instructor: ['dashboard', 'records', 'enrollments'],
  nutritionist: ['dashboard'],
  teamLeader: ['dashboard', 'employees', 'clients', 'partners', 'categories', 'records', 'enrollments', 'progress', 'master'],
};

/** 관리자 전용 페이지 — 비관리자(teamLeader 제외)에게는 항상 'none'. */
export const FULL_ACCESS_ONLY_PAGES: readonly AdminPageKey[] = ['employees'];

/** 시스템 기본값(ROLE_ADMIN_PAGES)을 기반으로 한 권한 맵을 만든다. */
export function getSystemDefaultPermissions(role: Role): AdminPagePermissions {
  const pages = ROLE_ADMIN_PAGES[role] ?? [];
  const out: AdminPagePermissions = {};
  for (const k of ADMIN_PAGE_KEYS) {
    out[k] = (pages as readonly string[]).includes(k) ? 'write' : 'none';
  }
  return out;
}

/**
 * 직책 권한 해석: user override → org template → system default.
 * superAdmin/admin은 항상 전체 write. 비관리자(teamLeader 제외)는
 * FULL_ACCESS_ONLY_PAGES를 강제 'none' 처리한다.
 */
export function resolveRolePermissions(
  role: Role,
  userOverride: AdminPagePermissions | null | undefined,
  orgTemplates: RolePermissionTemplates | null | undefined,
): AdminPagePermissions {
  if (role === 'superAdmin' || role === 'admin') {
    const all: AdminPagePermissions = {};
    for (const k of ADMIN_PAGE_KEYS) all[k] = 'write';
    return all;
  }

  let resolved: AdminPagePermissions;
  if (userOverride && Object.keys(userOverride).length > 0) {
    resolved = userOverride;
  } else {
    const tpl = orgTemplates?.[role as OverridableRole];
    resolved = tpl ?? getSystemDefaultPermissions(role);
  }

  if (role !== 'teamLeader') {
    const clamped: AdminPagePermissions = { ...resolved };
    for (const k of FULL_ACCESS_ONLY_PAGES) clamped[k] = 'none';
    return clamped;
  }
  return resolved;
}
