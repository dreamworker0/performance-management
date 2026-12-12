/**
 * 사용자 (Users) 타입 정의
 */
import type { FirestoreDoc, TimestampField } from './common';

export type UserRole = 'superAdmin' | 'admin' | 'teamLeader' | 'employee' | 'instructor' | 'nutritionist';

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

/**
 * 관리자 메뉴 페이지별 접근 권한 레벨
 * - none  : 메뉴 미표시 (접근 불가)
 * - read  : 메뉴 표시, 조회만 가능
 * - write : 메뉴 표시, 전체 CRUD 가능
 */
export type AdminPagePermissionLevel = 'none' | 'read' | 'write';

/**
 * 직원 개인별 관리자 메뉴 접근 권한 맵.
 * 키가 없는 페이지는 'none'으로 취급한다.
 */
export type AdminPagePermissions = Partial<Record<AdminPageKey, AdminPagePermissionLevel>>;

/**
 * 기관별 직책 권한 기본값.
 * 사용자별 override(User.adminPagePermissions)가 없을 때 사용된다.
 * 키: 직책(role) → 값: 해당 직책 직원의 기본 권한 맵.
 */
export type OverridableRole = 'employee' | 'instructor' | 'teamLeader' | 'nutritionist';
export type RolePermissionTemplates = Partial<Record<OverridableRole, AdminPagePermissions>>;

/**
 * 역할별 시스템 기본 허용 페이지 (마지막 폴백).
 * 기관이 직책 권한 템플릿을 설정하지 않았을 때만 사용.
 */
export const ROLE_ADMIN_PAGES: Partial<Record<UserRole, readonly AdminPageKey[]>> = {
    employee: ['dashboard', 'records'],
    instructor: ['dashboard', 'records', 'enrollments'],
    nutritionist: ['dashboard'],
    teamLeader: ['dashboard', 'employees', 'clients', 'partners', 'categories', 'records', 'enrollments', 'progress', 'master'],
};

/**
 * 시스템 기본값(ROLE_ADMIN_PAGES)을 기반으로 한 권한 맵을 만든다.
 */
export function getSystemDefaultPermissions(role: UserRole): AdminPagePermissions {
    const pages = ROLE_ADMIN_PAGES[role] ?? [];
    const out: AdminPagePermissions = {};
    for (const k of ADMIN_PAGE_KEYS) {
        out[k] = (pages as readonly string[]).includes(k) ? 'write' : 'none';
    }
    return out;
}

/* ─────────────────────────────────────────────────────────────
 * 핸드폰(직원) 화면 공통 페이지 표시/숨김
 * ───────────────────────────────────────────────────────────── */

/** 핸드폰 화면 일반직원 공통 페이지 키 (강사·영양사 전용 페이지는 비대상) */
export const MOBILE_PAGE_KEYS = ['today', 'input', 'my-records', 'stats', 'clients'] as const;

export type MobilePageKey = (typeof MOBILE_PAGE_KEYS)[number];

/** 핸드폰 페이지 표시 여부 — show: 노출, hide: 숨김 */
export type MobilePageVisibility = 'show' | 'hide';

/** 직책별 핸드폰 페이지 표시/숨김 맵. 키가 없으면 'show'로 취급한다. */
export type MobilePagePermissions = Partial<Record<MobilePageKey, MobilePageVisibility>>;

/**
 * 기관별 직책 핸드폰 화면 표시/숨김 기본값.
 * 키: 직책(role) → 값: 해당 직책의 페이지 표시/숨김 맵.
 */
export type MobileRolePermissionTemplates = Partial<Record<OverridableRole, MobilePagePermissions>>;

/** 핸드폰 페이지 시스템 기본값: 전부 노출(show). */
export function getDefaultMobilePermissions(): MobilePagePermissions {
    const out: MobilePagePermissions = {};
    for (const k of MOBILE_PAGE_KEYS) out[k] = 'show';
    return out;
}

/**
 * 핸드폰 페이지 표시/숨김 해석:
 *   org template → 기본값(전부 노출).
 * admin/superAdmin/instructor/nutritionist는 공통 탭 설정 대상이 아니므로 항상 전부 노출.
 */
export function resolveMobilePermissions(
    role: UserRole,
    orgTemplates: MobileRolePermissionTemplates | null | undefined,
): MobilePagePermissions {
    if (role === 'employee' || role === 'teamLeader') {
        const tpl = orgTemplates?.[role];
        if (tpl) return { ...getDefaultMobilePermissions(), ...tpl };
    }
    return getDefaultMobilePermissions();
}

/**
 * API가 admin/teamLeader/superAdmin 에게만 데이터를 허용하는 관리자 전용 페이지.
 * employee/instructor/nutritionist 에게는 페이지 권한 템플릿·override 로 부여돼 있어도
 * 접근을 막아야 한다. (프론트에서 열어줘도 GET /api/users 가 403을 주어 깨지던 문제 방지)
 */
export const FULL_ACCESS_ONLY_PAGES: readonly AdminPageKey[] = ['employees'];

/**
 * 직책 권한 해석:
 *   user override → org template → system default
 * 마지막에 관리자 전용 페이지(FULL_ACCESS_ONLY_PAGES)는 비관리자(teamLeader 제외)에게
 * 강제로 'none' 처리해 프론트-API 권한을 일치시킨다.
 */
export function resolveRolePermissions(
    role: UserRole,
    userOverride: AdminPagePermissions | null | undefined,
    orgTemplates: RolePermissionTemplates | null | undefined,
): AdminPagePermissions {
    if (role === 'superAdmin' || role === 'admin') {
        // 슈퍼관리자·관리자는 항상 전체 권한 (제한 없음)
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

    // teamLeader는 API가 허용하므로 제외, 그 외 비관리자 역할은 관리자 전용 페이지 차단.
    if (role !== 'teamLeader') {
        const clamped: AdminPagePermissions = { ...resolved };
        for (const k of FULL_ACCESS_ONLY_PAGES) clamped[k] = 'none';
        return clamped;
    }
    return resolved;
}


/**
 * 직원 재직 상태
 * - active   : 재직 중 (로그인 가능, 업무 수행)
 * - onLeave  : 휴직 (로그인 가능, 업무 배제)
 * - resigned : 퇴사 / 차단 (로그인 불가)
 * - disabled : 비활성 (로그인 불가)
 */
export type EmploymentStatus = 'active' | 'onLeave' | 'resigned' | 'disabled';

export interface User extends FirestoreDoc {
    uid?: string;
    name: string;
    email: string;
    role: UserRole;
    organizationId: string | null;
    organizationStatus?: string;
    theme?: 'light' | 'dark';
    status?: EmploymentStatus;
    photoURL?: string;
    phone?: string;
    welcomeDismissed?: boolean;
    createdAt?: TimestampField;
    disabledAt?: TimestampField;
    promotedAt?: TimestampField;
    fcmToken?: string;
    teamId?: string | null;
    teamName?: string;
    /** 직원 개인별 관리자 메뉴 권한. 비어있으면 기관 직책 기본값을 따른다. */
    adminPagePermissions?: AdminPagePermissions;
    /** 소속 기관의 직책별 권한 기본값 (캐시). */
    rolePermissionTemplates?: RolePermissionTemplates;
    /** 소속 기관의 직책별 핸드폰 화면 표시/숨김 기본값 (캐시). */
    mobilePagePermissionTemplates?: MobileRolePermissionTemplates;
}

/** createUser에 전달할 데이터 (id, createdAt 제외) */
export type CreateUserData = Omit<User, 'id' | 'createdAt'>;
