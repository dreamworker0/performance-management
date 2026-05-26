/**
 * 사용자 (Users) 타입 정의
 */
import type { FirestoreDoc, TimestampField } from './common';

export type UserRole = 'superAdmin' | 'admin' | 'teamLeader' | 'employee' | 'instructor';

/** 관리자 화면 페이지 키 목록 */
export const ADMIN_PAGE_KEYS = [
    'dashboard',
    'employees',
    'clients',
    'partners',
    'categories',
    'records',
    'bulk-records',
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
 * 역할별 기본 허용 관리자 화면 페이지 프리셋.
 * 해당 역할 직원은 이 페이지들만 사이드바에서 접근 가능.
 * admin / teamLeader / superAdmin은 전체 접근이므로 여기서 제외.
 */
export const ROLE_ADMIN_PAGES: Partial<Record<UserRole, readonly AdminPageKey[]>> = {
    employee: ['dashboard', 'records', 'bulk-records'],
    instructor: ['dashboard', 'records', 'bulk-records', 'enrollments'],
};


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
    /** 직원 개인별 관리자 메뉴 권한. employee/instructor 역할에만 사용. */
    adminPagePermissions?: AdminPagePermissions;
}

/** createUser에 전달할 데이터 (id, createdAt 제외) */
export type CreateUserData = Omit<User, 'id' | 'createdAt'>;
