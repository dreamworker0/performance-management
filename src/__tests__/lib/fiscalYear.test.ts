import { describe, it, expect } from 'vitest';
import { fiscalYearOf, currentFiscalYear, fiscalYearLabel } from '../../lib/fiscalYear';

// 회계연도 = 한국(KST, UTC+9) 달력연도. 정본 shared/fiscalYear.ts를 재-export하며,
// 런타임 타임존과 무관하게 백엔드(동기화 사본)와 동일한 값을 낸다.
describe('fiscalYear 유틸 (KST 기준)', () => {
  describe('fiscalYearOf', () => {
    it('일반 날짜의 연도를 반환한다', () => {
      expect(fiscalYearOf(new Date(2026, 0, 1))).toBe(2026);   // 1월
      expect(fiscalYearOf(new Date(2026, 5, 15))).toBe(2026);  // 6월
      expect(fiscalYearOf(new Date(2026, 11, 31))).toBe(2026); // 12월
    });

    it('로컬 컴포넌트 경계에서 올바른 값을 반환한다 (TZ 불문)', () => {
      expect(fiscalYearOf(new Date(2025, 11, 31))).toBe(2025);
      expect(fiscalYearOf(new Date(2026, 0, 1))).toBe(2026);
    });

    it('UTC instant를 KST 달력연도로 해석한다 (연초 경계)', () => {
      // 2025-12-31T20:00Z = KST 2026-01-01 05:00 → 2026
      // (프론트 로컬 vs 백엔드 UTC 불일치가 나던 지점 — 이제 양쪽 동일)
      expect(fiscalYearOf(new Date('2025-12-31T20:00:00Z'))).toBe(2026);
      // date-string(UTC 자정) 호출부는 그대로 그 해
      expect(fiscalYearOf(new Date('2026-06-01T00:00:00Z'))).toBe(2026);
      expect(fiscalYearOf(new Date('2025-12-31T00:00:00Z'))).toBe(2025);
    });
  });

  describe('currentFiscalYear', () => {
    it('전달한 시각을 KST 기준 연도로 반환한다', () => {
      expect(currentFiscalYear(new Date(2025, 3, 1))).toBe(2025);
      expect(currentFiscalYear(new Date(2027, 8, 30))).toBe(2027);
      // 연초 경계 instant
      expect(currentFiscalYear(new Date('2025-12-31T20:00:00Z'))).toBe(2026);
    });

    it('인자 없이 호출하면 KST 현재 연도를 반환한다', () => {
      const kstNow = new Date(Date.now() + 9 * 60 * 60 * 1000).getUTCFullYear();
      expect(currentFiscalYear()).toBe(kstNow);
    });
  });

  describe('fiscalYearLabel', () => {
    it('연도에 "년" 접미사를 붙여 반환한다', () => {
      expect(fiscalYearLabel(2026)).toBe('2026년');
      expect(fiscalYearLabel(2025)).toBe('2025년');
    });
  });
});
