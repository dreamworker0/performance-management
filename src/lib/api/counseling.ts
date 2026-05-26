import { apiFetch } from './client';
import type { CounselingRecord, CounselingType, CounselingMethod, DateRangeQuery } from '../../types/records';

type CreateInput = Pick<CounselingRecord, 'date' | 'type' | 'method' | 'clientCode' | 'durationMinutes' | 'content' | 'followUpRequired' | 'note'>;
type UpdateInput = Partial<CreateInput>;
type ListParams = Partial<DateRangeQuery> & { type?: CounselingType; method?: CounselingMethod };

export function getCounselingRecords(params?: ListParams): Promise<CounselingRecord[]> {
  const q = new URLSearchParams(params as Record<string, string>).toString();
  return apiFetch(`/counseling${q ? `?${q}` : ''}`);
}

export function createCounselingRecord(data: CreateInput): Promise<CounselingRecord> {
  return apiFetch('/counseling', { method: 'POST', body: JSON.stringify(data) });
}

export function updateCounselingRecord(id: string, data: UpdateInput): Promise<CounselingRecord> {
  return apiFetch(`/counseling/${id}`, { method: 'PATCH', body: JSON.stringify(data) });
}

export function deleteCounselingRecord(id: string): Promise<void> {
  return apiFetch(`/counseling/${id}`, { method: 'DELETE' });
}
