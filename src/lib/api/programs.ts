import { apiFetch } from './client';
import type { Program, ProgramRecord, DateRangeQuery } from '../../types/records';

export function getPrograms(): Promise<Program[]> {
  return apiFetch('/programs');
}

export function createProgram(data: Omit<Program, 'id' | 'organizationId' | 'createdAt' | 'updatedAt'>): Promise<Program> {
  return apiFetch('/programs', { method: 'POST', body: JSON.stringify(data) });
}

export function getProgramRecords(params?: Partial<DateRangeQuery> & { programId?: string }): Promise<ProgramRecord[]> {
  const q = new URLSearchParams(params as Record<string, string>).toString();
  return apiFetch(`/programs/records${q ? `?${q}` : ''}`);
}

export function createProgramRecord(
  data: Pick<ProgramRecord, 'programId' | 'date' | 'participantCount' | 'sessionCount' | 'note'>,
): Promise<ProgramRecord> {
  return apiFetch('/programs/records', { method: 'POST', body: JSON.stringify(data) });
}

export function updateProgramRecord(id: string, data: Partial<Pick<ProgramRecord, 'date' | 'participantCount' | 'sessionCount' | 'note'>>): Promise<ProgramRecord> {
  return apiFetch(`/programs/records/${id}`, { method: 'PATCH', body: JSON.stringify(data) });
}

export function deleteProgramRecord(id: string): Promise<void> {
  return apiFetch(`/programs/records/${id}`, { method: 'DELETE' });
}
