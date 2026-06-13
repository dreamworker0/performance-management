import { describe, it, expect } from 'vitest';
import { fiscalYearOf, currentFiscalYear, fiscalYearLabel } from '../../lib/fiscalYear';

describe('fiscalYear 유틸', () => {
  describe('fiscalYearOf', () => {
    it('주어진 날짜의 연도를 반환한다', () => {
      expect(fiscalYearOf(new Date(2026, 0, 1))).toBe(2026);   // 1월
      expect(fiscalYearOf(new Date(2026, 5, 15))).toBe(2026);  // 6월
      expect(fiscalYearOf(new Date(2026, 11, 31))).toBe(2026); // 12월
    });

    it('연도가 바뀌는 경계에서 올바른 값을 반환한다', () => {
      expect(fiscalYearOf(new Date(2025, 11, 31))).toBe(2025); // 2025-12-31
      expect(fiscalYearOf(new Date(2026, 0, 1))).toBe(2026);   // 2026-01-01
    });
  });

  describe('currentFiscalYear', () => {
    it('인자 없이 호출하면 현재 연도를 반환한다', () => {
      const result = currentFiscalYear();
      expect(result).toBe(new Date().getFullYear());
    });

    it('특정 날짜를 전달하면 해당 연도를 반환한다', () => {
      expect(currentFiscalYear(new Date(2025, 3, 1))).toBe(2025);
      expect(currentFiscalYear(new Date(2027, 8, 30))).toBe(2027);
    });
  });

  describe('fiscalYearLabel', () => {
    it('연도에 "년" 접미사를 붙여 반환한다', () => {
      expect(fiscalYearLabel(2026)).toBe('2026년');
      expect(fiscalYearLabel(2025)).toBe('2025년');
    });
  });
});
