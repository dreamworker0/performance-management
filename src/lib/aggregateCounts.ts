import type { PerformanceRecord } from '../types/performance';

type Counts = Pick<
  PerformanceRecord,
  'freeMaleCount' | 'freeFemaleCount' | 'paidMaleCount' | 'paidFemaleCount' | 'freeUnknownCount' | 'paidUnknownCount'
>;

/**
 * 인원·건수(AGGREGATE) 실적의 인원 합계. 화면마다 따로 더하면 새 칸이 생길 때 한 곳만 빠진다.
 * 미상은 성별을 세지 못한 인원 — 칸이 생기기 전 실적에는 값이 없다.
 */
export function aggregateCounts(r: Counts) {
  const n = (v: number | null | undefined) => v ?? 0;
  const male = n(r.freeMaleCount) + n(r.paidMaleCount);
  const female = n(r.freeFemaleCount) + n(r.paidFemaleCount);
  const unknown = n(r.freeUnknownCount) + n(r.paidUnknownCount);
  const free = n(r.freeMaleCount) + n(r.freeFemaleCount) + n(r.freeUnknownCount);
  const paid = n(r.paidMaleCount) + n(r.paidFemaleCount) + n(r.paidUnknownCount);
  return { male, female, unknown, free, paid, total: free + paid };
}
