import { apiFetch } from './client';
import type { ClientExtraFieldDef } from '../../types/client';

export type ClientNumberPolicy = 'AUTO' | 'MANUAL' | 'HYBRID' | 'HIDDEN';

export const CLIENT_NUMBER_POLICY_LABEL: Record<ClientNumberPolicy, string> = {
  AUTO: '자동 생성',
  MANUAL: '수동 입력',
  HYBRID: '수동 우선 (빈 값은 자동)',
  HIDDEN: '사용 안 함',
};

export interface ApiOrganization {
  id: string;
  name: string;
  code: string;
  inviteCode?: string;
  address?: string;
  phone?: string;
  createdAt: string;
  clientNumberPolicy?: ClientNumberPolicy;
  clientExtraFieldsDef?: ClientExtraFieldDef[] | null;
  /** 관리자가 선언한 활성 회계연도. null/undefined이면 현재 시스템 연도를 사용. */
  activeFiscalYear?: number | null;
  _count?: { users: number };
}

export async function getOrganizations(): Promise<ApiOrganization[]> {
  const orgs = await apiFetch<ApiOrganization[]>('/organizations');
  return orgs.map((org) => ({ ...org, inviteCode: org.code }));
}

// 기관별 실제 가입 멤버 수 (슈퍼관리자 전용, PG User가 정본).
// PG에 아직 동기화되지 않은 기관(가입자 0명)은 맵에 없음 — 호출측에서 0으로 간주.
export async function getOrgMemberCountMap(): Promise<Record<string, number>> {
  const orgs = await apiFetch<ApiOrganization[]>('/organizations');
  const map: Record<string, number> = {};
  for (const org of orgs) {
    map[org.id] = org._count?.users ?? 0;
  }
  return map;
}

export async function getMyOrganization(): Promise<ApiOrganization> {
  const org = await apiFetch<ApiOrganization>('/organizations/me');
  return { ...org, inviteCode: org.code };
}

export async function createOrganization(data: Omit<ApiOrganization, 'id' | 'createdAt' | '_count'>): Promise<ApiOrganization> {
  const org = await apiFetch<ApiOrganization>('/organizations', { method: 'POST', body: JSON.stringify(data) });
  return { ...org, inviteCode: org.code };
}

// PATCH /organizations/me 입력. ApiOrganization 필드 외에 Firestore 전용 필드
// (adminEmail·approvalLine 등 신청·승인 워크플로 화면이 읽는 값)를 함께 받아
// 서버가 PG 갱신 + Firestore 미러로 나눠 반영한다 — 기관 정보 쓰기의 단일 창구.
export interface OrgUpdateInput {
  name?: string;
  address?: string;
  phone?: string;
  clientNumberPolicy?: ClientNumberPolicy;
  clientExtraFieldsDef?: ClientExtraFieldDef[] | null;
  activeFiscalYear?: number | null;
  adminEmail?: string;
  approvalLine?: { title: string }[];
  hideApprovalLine?: boolean;
  requireReservationApproval?: boolean;
}

export async function updateMyOrganization(data: OrgUpdateInput): Promise<ApiOrganization> {
  const org = await apiFetch<ApiOrganization>('/organizations/me', { method: 'PATCH', body: JSON.stringify(data) });
  return { ...org, inviteCode: org.code };
}

// 임의 기관 정보 수정 (슈퍼관리자 기관관리) — 서버가 PG 갱신 + Firestore 미러 처리.
export function updateOrganizationById(orgId: string, data: OrgUpdateInput): Promise<ApiOrganization> {
  return apiFetch(`/organizations/${orgId}`, { method: 'PATCH', body: JSON.stringify(data) });
}
