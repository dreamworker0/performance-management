import { apiFetch } from './client';
import type { MealRecord, MealType, DateRangeQuery } from '../../types/records';

type CreateInput = Pick<MealRecord, 'date' | 'type' | 'count' | 'note'>;
type ListParams = Partial<DateRangeQuery> & { type?: MealType };

export function getMealRecords(params?: ListParams): Promise<MealRecord[]> {
  const q = new URLSearchParams(params as Record<string, string>).toString();
  return apiFetch(`/meals${q ? `?${q}` : ''}`);
}

export function createMealRecord(data: CreateInput): Promise<MealRecord> {
  return apiFetch('/meals', { method: 'POST', body: JSON.stringify(data) });
}

export function updateMealRecord(id: string, data: Partial<CreateInput>): Promise<MealRecord> {
  return apiFetch(`/meals/${id}`, { method: 'PATCH', body: JSON.stringify(data) });
}

export function deleteMealRecord(id: string): Promise<void> {
  return apiFetch(`/meals/${id}`, { method: 'DELETE' });
}
