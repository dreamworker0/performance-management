import { apiFetch } from './client';
import type { MealServiceLog } from '../../types/mealServiceLog';

/**
 * 급식 운영일지 — 2026-10-15 Firestore mealServiceLogs 에서 PG 로 옮겼다(Firestore 종결 A1).
 * 기관·작성자·사업명은 서버가 토큰과 DB 로 정한다 — 보내지 않는다.
 * 사진은 예전처럼 Storage(mealServicePhotos/{기관}/)에 먼저 올리고 URL 만 보낸다.
 */
export interface MealServiceLogContent {
  menu: string;
  photoUrls: string[];
  personnel: string;
  issues: string;
  unreceivedReason: string;
  notes: string;
}

export interface MealServiceLogCreateInput extends MealServiceLogContent {
  categoryId: string;
  /** YYYY-MM-DD */
  date: string;
}

/** 본인 일지 — 최신 날짜순 */
export function getMyMealServiceLogs(): Promise<MealServiceLog[]> {
  return apiFetch('/meal-service-logs');
}

/** 같은 사업·날짜에 본인이 이미 쓴 일지(없으면 null) */
export function findMyExistingMealServiceLog(categoryId: string, date: string): Promise<MealServiceLog | null> {
  const q = new URLSearchParams({ categoryId, date });
  return apiFetch(`/meal-service-logs/existing?${q.toString()}`, { cachePolicy: 'network-only' });
}

export function createMealServiceLog(input: MealServiceLogCreateInput): Promise<MealServiceLog> {
  return apiFetch('/meal-service-logs', { method: 'POST', body: JSON.stringify(input) });
}

/** 내용만 고친다 — 사업·날짜·작성자는 바뀌지 않는다 */
export function updateMealServiceLog(id: string, patch: Partial<MealServiceLogContent>): Promise<MealServiceLog> {
  return apiFetch(`/meal-service-logs/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) });
}

export function deleteMealServiceLog(id: string): Promise<void> {
  return apiFetch(`/meal-service-logs/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
