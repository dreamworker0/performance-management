import { apiFetch } from './client';
import type { CustomHoliday } from '../../types/holiday';

/**
 * 공휴일 — 2026-10-16 Firestore 에서 PG 로 옮겼다(Firestore 종결 A3).
 *
 * 전국 공휴일은 서버(/api/holidays)가 공공데이터 포털 값을 PG 에 캐시해 두고 7일마다 새로 받는다.
 * 예전에는 화면이 Firestore system/holidays 를 먼저 읽고, 없으면 공공데이터 원본을 중계받아
 * 직접 파싱했다(개발은 Vite 프록시로 data.go.kr 직통). 이제 형식 변환까지 서버가 한다.
 */

/** 공휴일 맵 — { 'YYYY-MM-DD': '공휴일명' } */
export type HolidayMap = Record<string, string>;

/** 한 해의 전국 공휴일 */
export function getNationalHolidays(year: number): Promise<HolidayMap> {
  return apiFetch(`/holidays?year=${year}`);
}

/** 기관 휴일 — 날짜순 */
export function getCustomHolidays(): Promise<CustomHoliday[]> {
  return apiFetch('/holidays/custom');
}

export function addCustomHoliday(data: { date: string; name: string }): Promise<CustomHoliday> {
  return apiFetch('/holidays/custom', { method: 'POST', body: JSON.stringify(data) });
}

export function deleteCustomHoliday(id: string): Promise<void> {
  return apiFetch(`/holidays/custom/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
