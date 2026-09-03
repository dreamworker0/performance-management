import { apiFetch } from './client';
import type { CounselingRecord, CounselingType, CounselingMethod, DateRangeQuery } from '../../types/records';

type CreateInput = Pick<CounselingRecord, 'date' | 'type' | 'method' | 'clientCode' | 'durationMinutes' | 'content' | 'followUpRequired' | 'note'>;
type UpdateInput = Partial<CreateInput>;
// 서버가 한 번에 최대 1000건까지만 내려준다. 그 이상은 offset으로 넘긴다.
type ListParams = Partial<DateRangeQuery> & {
  type?: CounselingType;
  method?: CounselingMethod;
  limit?: number;
  offset?: number;
};

export function getCounselingRecords(params?: ListParams): Promise<CounselingRecord[]> {
  const entries = Object.entries(params ?? {}).filter(([, v]) => v !== undefined);
  const q = new URLSearchParams(entries.map(([k, v]) => [k, String(v)])).toString();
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
