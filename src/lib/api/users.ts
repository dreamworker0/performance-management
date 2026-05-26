import { apiFetch } from './client';
import type { AdminPagePermissions } from '../../types/user';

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
  organization?: { id: string; name: string; code: string } | null;
  adminPagePermissions?: AdminPagePermissions | null;
}

export function getMe(): Promise<ApiUser> {
  return apiFetch('/users/me');
}

export function getUsers(organizationId?: string): Promise<ApiUser[]> {
  const q = organizationId ? `?organizationId=${organizationId}` : '';
  return apiFetch(`/users${q}`);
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
  permissions: AdminPagePermissions,
): Promise<ApiUser> {
  return apiFetch(`/users/${userId}/page-permissions`, {
    method: 'PATCH',
    body: JSON.stringify({ permissions }),
  });
}
