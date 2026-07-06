import { apiFetch } from './client';

// 슈퍼관리자 계정 관리 — 정본은 PG users.role.
// (과거 Firestore users 컬렉션 쿼리·updateDoc — users 미러 제거로 REST 전환, 2026-07-06)

export interface SuperAdminUser {
  id: string;
  name: string;
  email: string;
  createdAt: string;
}

export function getSuperAdmins(): Promise<SuperAdminUser[]> {
  return apiFetch('/super-admins');
}

export async function getSuperAdminsCount(): Promise<number> {
  const admins = await getSuperAdmins();
  return admins.length;
}

export function addSuperAdmin(email: string): Promise<SuperAdminUser> {
  return apiFetch('/super-admins', { method: 'POST', body: JSON.stringify({ email }) });
}

export function removeSuperAdmin(userId: string): Promise<{ ok: boolean }> {
  return apiFetch(`/super-admins/${userId}`, { method: 'DELETE' });
}
