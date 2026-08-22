import { describe, it, expect } from 'vitest';
import { assertBulkRowLimit, chunk, MAX_BULK_ROWS, BULK_TX_OPTIONS } from '../lib/bulkLimits.js';

describe('assertBulkRowLimit', () => {
  it('상한 이내면 통과한다', () => {
    expect(() => assertBulkRowLimit(0, '실적')).not.toThrow();
    expect(() => assertBulkRowLimit(MAX_BULK_ROWS, '실적')).not.toThrow();
  });

  it('상한을 넘으면 400으로 거절한다', () => {
    try {
      assertBulkRowLimit(MAX_BULK_ROWS + 1, '이용자');
      throw new Error('거절되지 않았다');
    } catch (err) {
      expect((err as { status?: number }).status).toBe(400);
    }
  });

  it('거절 메시지에 상한·현재 건수·다음 행동이 담긴다', () => {
    // "왜 안 되는지 알 수 없는 오류"를 없애는 것이 이 가드의 목적이므로 문구를 검증한다.
    try {
      assertBulkRowLimit(5000, '사업');
    } catch (err) {
      const msg = (err as Error).message;
      expect(msg).toContain('사업');
      expect(msg).toContain('2,000');
      expect(msg).toContain('5,000');
      expect(msg).toContain('나눠서');
    }
  });
});

describe('chunk', () => {
  it('지정 크기로 나눈다', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });

  it('빈 배열은 빈 결과를 낸다 — createMany 루프가 헛돌지 않는다', () => {
    expect(chunk([], 100)).toEqual([]);
  });

  it('크기보다 작은 배열은 한 덩어리다', () => {
    expect(chunk([1, 2], 500)).toEqual([[1, 2]]);
  });
});

describe('BULK_TX_OPTIONS', () => {
  it('Prisma 기본 인터랙티브 트랜잭션 타임아웃(5초)보다 길다', () => {
    // 상한(2,000행)에 가까운 일괄 처리가 정상 동작 중에 P2028로 끊기던 원인.
    expect(BULK_TX_OPTIONS.timeout).toBeGreaterThan(5_000);
  });
});
