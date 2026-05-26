import { apiFetch } from './client';
import type { Partner, CreatePartnerInput, UpdatePartnerInput } from '../../types/partner';

export interface ListPartnersParams {
  isActive?: boolean;
  search?: string;
}

export function getPartners(params: ListPartnersParams = {}): Promise<Partner[]> {
  const q = new URLSearchParams();
  if (params.isActive !== undefined) q.set('isActive', String(params.isActive));
  if (params.search) q.set('search', params.search);
  const qs = q.toString();
  return apiFetch(`/partners${qs ? `?${qs}` : ''}`);
}

export function getPartner(id: string): Promise<Partner> {
  return apiFetch(`/partners/${id}`);
}

export function createPartner(data: CreatePartnerInput): Promise<Partner> {
  return apiFetch('/partners', { method: 'POST', body: JSON.stringify(data) });
}

export function updatePartner(id: string, data: UpdatePartnerInput): Promise<Partner> {
  return apiFetch(`/partners/${id}`, { method: 'PATCH', body: JSON.stringify(data) });
}

export function deletePartner(id: string): Promise<void> {
  return apiFetch(`/partners/${id}`, { method: 'DELETE' });
}
