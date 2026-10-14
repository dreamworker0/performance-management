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
  // 내 계정·권한 정보는 계정 전환 시 이전 사용자 값이 재생되면 안 되므로 항상 네트워크에서 받는다.
  return apiFetch('/users/me', { cachePolicy: 'network-only' });
}

// 기관 탈퇴 — 소속 기관·팀을 비워 다른 기관에 재가입할 수 있게 한다.
// 서버가 PG(정본)와 Firestore 미러(가입 문서)를 함께 처리한다.
// (무소속·삭제 기관 사용자도 호출하도록 authenticate 앞 verifyToken 라우트. 단 퇴사·비활성 계정은 403)
export function leaveOrg(): Promise<{ ok: boolean }> {
  return apiFetch('/users/leave-org', { method: 'PATCH' });
}

// 직원을 기관에서 제거 (슈퍼관리자 기관관리) — 계정 삭제가 아니라 소속만 비운다.
export function removeUserFromOrg(userId: string): Promise<{ ok: boolean }> {
  return apiFetch(`/users/${userId}/remove-from-org`, { method: 'PATCH' });
}

// 내 FCM 푸시 토큰 저장/해제 — 토큰 정본은 PG users.fcmToken.
export function saveFcmToken(fcmToken: string | null): Promise<{ ok: boolean }> {
  return apiFetch('/users/me/fcm-token', { method: 'PATCH', body: JSON.stringify({ fcmToken }) });
}

export interface JoinOrgResult {
  success: boolean;
  orgId: string;
  orgName: string;
  role: string;
}

// 초대 코드로 기관 가입 — 서버가 기관 검증·역할 결정·PG 등록·클레임 설정을 한 번에 처리한다.
// (과거: Functions joinOrganization + registerUser 2단 호출을 클라이언트가 오케스트레이션)
export function joinOrganization(code: string): Promise<JoinOrgResult> {
  return apiFetch('/users/join', { method: 'POST', body: JSON.stringify({ code }) });
}

// 비활성 계정 복원 (슈퍼관리자 기관관리) — Auth re-enable + PG 복원 + 클레임 설정.
export function restoreUserAccount(
  email: string,
  organizationId: string,
  name?: string,
): Promise<{ success: boolean; uid: string; name: string; email: string }> {
  return apiFetch('/users/restore', {
    method: 'POST',
    body: JSON.stringify({ email, organizationId, ...(name && { name }) }),
  });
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

/**
 * 가입 전 직원 사전 등록 — 가입하면 이름·팀을 승계한다.
 * 2026-10-14 Firestore organizations/{orgId}/preRegistered 에서 PG로 옮겼다.
 * 기관은 서버가 토큰으로 정한다(슈퍼관리자 체험 모드 보정 포함) — 인자로 넘기지 않는다.
 */
export interface PreRegisteredEmployee {
  id: string;
  name: string;
  email: string;
  teamId: string | null;
  createdAt: string;
}

export function getPreRegisteredEmployees(): Promise<PreRegisteredEmployee[]> {
  return apiFetch('/users/pre-registered');
}

export function addPreRegisteredEmployee(data: {
  name: string;
  email: string;
  teamId?: string | null;
}): Promise<PreRegisteredEmployee> {
  return apiFetch('/users/pre-registered', { method: 'POST', body: JSON.stringify(data) });
}

export function deletePreRegisteredEmployee(id: string): Promise<void> {
  return apiFetch(`/users/pre-registered/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
