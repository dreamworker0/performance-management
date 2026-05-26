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

export async function getMyOrganization(): Promise<ApiOrganization> {
  const org = await apiFetch<ApiOrganization>('/organizations/me');
  return { ...org, inviteCode: org.code };
}

export async function createOrganization(data: Omit<ApiOrganization, 'id' | 'createdAt' | '_count'>): Promise<ApiOrganization> {
  const org = await apiFetch<ApiOrganization>('/organizations', { method: 'POST', body: JSON.stringify(data) });
  return { ...org, inviteCode: org.code };
}

export async function updateMyOrganization(data: Partial<Omit<ApiOrganization, 'id' | 'code' | 'createdAt' | '_count'>>): Promise<ApiOrganization> {
  const org = await apiFetch<ApiOrganization>('/organizations/me', { method: 'PATCH', body: JSON.stringify(data) });
  return { ...org, inviteCode: org.code };
}
