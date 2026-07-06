import { describe, it, expect } from 'vitest';
import { fiscalYearOf } from '../lib/fiscalYear.js';

// 회계연도는 한국(KST, UTC+9) 달력연도여야 한다. 프론트(로컬)·백엔드(UTC) 불일치를
// 정본 통일로 해소한 뒤의 계약을 고정한다.
describe('fiscalYearOf — KST 기준', () => {
  it('UTC 늦은 12/31 저녁 instant는 KST로 다음 해 (버그 재현 → 교정)', () => {
    // 2025-12-31T20:00:00Z = KST 2026-01-01 05:00 → 회계연도 2026
    // (수정 전 getUTCFullYear는 2025를 반환하던 불일치 지점)
    expect(fiscalYearOf(new Date('2025-12-31T20:00:00Z'))).toBe(2026);
  });

  it('date-string(UTC 자정) 호출부는 그대로 해당 연도 (기존 호출부 회귀)', () => {
    expect(fiscalYearOf(new Date('2026-06-01T00:00:00Z'))).toBe(2026);
    expect(fiscalYearOf(new Date('2026-01-01T00:00:00Z'))).toBe(2026);
    expect(fiscalYearOf(new Date('2025-12-31T00:00:00Z'))).toBe(2025);
  });
});
