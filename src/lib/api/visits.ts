import { apiFetch } from './client';
import type { VisitRecord, VisitServiceType, DateRangeQuery } from '../../types/records';

type CreateInput = Pick<VisitRecord, 'date' | 'serviceType' | 'clientCount' | 'visitCount' | 'durationMinutes' | 'note'>;
type ListParams = Partial<DateRangeQuery> & { serviceType?: VisitServiceType };

export function getVisitRecords(params?: ListParams): Promise<VisitRecord[]> {
  const q = new URLSearchParams(params as Record<string, string>).toString();
  return apiFetch(`/visits${q ? `?${q}` : ''}`);
}

export function createVisitRecord(data: CreateInput): Promise<VisitRecord> {
  return apiFetch('/visits', { method: 'POST', body: JSON.stringify(data) });
}

export function updateVisitRecord(id: string, data: Partial<CreateInput>): Promise<VisitRecord> {
  return apiFetch(`/visits/${id}`, { method: 'PATCH', body: JSON.stringify(data) });
}

export function deleteVisitRecord(id: string): Promise<void> {
  return apiFetch(`/visits/${id}`, { method: 'DELETE' });
}
