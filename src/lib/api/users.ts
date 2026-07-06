import { apiFetch } from './client';
import type { AdminPagePermissions, RolePermissionTemplates, MobileRolePermissionTemplates } from '../../types/user';

export interface ApiUser {
  id: string;
  email: string;
  name: string;
  role: 'superAdmin' | 'admin' | 'teamLeader' | 'employee' | 'instructor';
  organizationId: string | null;
  theme: string | null;
  teamId: string | null;
  phone: string | null;
  status: 'active' | 'onLeave' | 'resigned' | 'disabled';
  disabledAt: string | null;
  createdAt: string;
  organization?: {
    id: string;
    name: string;
    code: string;
    rolePermissionTemplates?: RolePermissionTemplates | null;
    mobilePagePermissionTemplates?: MobileRolePermissionTemplates | null;
  } | null;
  adminPagePermissions?: AdminPagePermissions | null;
}

export function getRolePermissionTemplates(): Promise<RolePermissionTemplates> {
  return apiFetch('/users/role-permissions');
}

export function updateRolePermissionTemplates(
  templates: RolePermissionTemplates,
): Promise<RolePermissionTemplates> {
  return apiFetch('/users/role-permissions', {
    method: 'PUT',
    body: JSON.stringify(templates),
  });
}

export function getMobilePermissionTemplates(): Promise<MobileRolePermissionTemplates> {
  return apiFetch('/users/mobile-permissions');
}

export function updateMobilePermissionTemplates(
  templates: MobileRolePermissionTemplates,
): Promise<MobileRolePermissionTemplates> {
  return apiFetch('/users/mobile-permissions', {
    method: 'PUT',
    body: JSON.stringify(templates),
  });
}

export function getMe(): Promise<ApiUser> {
  return apiFetch('/users/me');
}

// 기관 탈퇴 — 소속 기관·팀을 비우고 차단 상태를 해제해 다른 기관에 재가입할 수 있게 한다.
// 서버가 PG(정본)와 Firestore 미러(가입 문서)를 함께 처리한다.
// (차단된 사용자도 호출 가능하도록 서버에서 authenticate 앞 verifyToken 라우트로 처리)
export function leaveOrg(): Promise<{ ok: boolean }> {
  return apiFetch('/users/leave-org', { method: 'PATCH' });
}

// 직원을 기관에서 제거 (슈퍼관리자 기관관리) — 계정 삭제가 아니라 소속만 비운다.
export function removeUserFromOrg(userId: string): Promise<{ ok: boolean }> {
  return apiFetch(`/users/${userId}/remove-from-org`, { method: 'PATCH' });
}

export function getUsers(organizationId?: string): Promise<ApiUser[]> {
  const q = organizationId ? `?organizationId=${organizationId}` : '';
  return apiFetch(`/users${q}`);
}

export interface OrgMember {
  id: string;
  name: string;
  role: 'superAdmin' | 'admin' | 'teamLeader' | 'employee' | 'instructor' | 'nutritionist';
  teamId: string | null;
}

// 기관 구성원 라이트 조회 (모든 인증 사용자 접근 가능, 사업 담당자 표기용).
export function getOrgMembers(): Promise<OrgMember[]> {
  return apiFetch('/users/members');
}

const ORG_MEMBER_ROLE_LABELS: Record<OrgMember['role'], string> = {
  superAdmin: '슈퍼관리자',
  admin: '관리자',
  teamLeader: '팀장',
  employee: '직원',
  instructor: '강사',
  nutritionist: '영양사',
};

export function orgMemberRoleLabel(role: OrgMember['role']): string {
  return ORG_MEMBER_ROLE_LABELS[role] ?? '직원';
}

export function registerUser(data: { id: string; email: string; name: string; role: string; organizationId?: string }): Promise<ApiUser> {
  return apiFetch('/users', { method: 'POST', body: JSON.stringify(data) });
}

export function updateUserRole(userId: string, role: 'admin' | 'teamLeader' | 'employee' | 'instructor'): Promise<ApiUser> {
  return apiFetch(`/users/${userId}/role`, { method: 'PATCH', body: JSON.stringify({ role }) });
}

export function deleteUser(userId: string): Promise<void> {
  return apiFetch(`/users/${userId}`, { method: 'DELETE' });
}

export function updateEmployee(
  userId: string,
  data: {
    name?: string;
    role?: string;
    teamId?: string | null;
    phone?: string | null;
    status?: 'active' | 'onLeave' | 'resigned' | 'disabled';
  }
): Promise<ApiUser> {
  return apiFetch(`/users/${userId}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
}

export function updatePagePermissions(
  userId: string,
  permissions: AdminPagePermissions | null,
): Promise<ApiUser> {
  return apiFetch(`/users/${userId}/page-permissions`, {
    method: 'PATCH',
    body: JSON.stringify({ permissions }),
  });
}
