import { describe, it, expect } from 'vitest';
import { aggregateCounts } from '../../lib/aggregateCounts';

const base = { freeMaleCount: 1, freeFemaleCount: 2, paidMaleCount: 3, paidFemaleCount: 4 };

describe('aggregateCounts', () => {
  it('성별 미상을 무료·유료와 합계에 모두 넣는다', () => {
    expect(aggregateCounts({ ...base, freeUnknownCount: 30, paidUnknownCount: 5 }))
      .toEqual({ male: 4, female: 6, unknown: 35, free: 33, paid: 12, total: 45 });
  });

  it('칸이 생기기 전 실적(값 없음·null)은 예전 합계 그대로다', () => {
    expect(aggregateCounts(base).total).toBe(10);
    expect(aggregateCounts({ ...base, freeUnknownCount: null, paidUnknownCount: null }).total).toBe(10);
  });
});
