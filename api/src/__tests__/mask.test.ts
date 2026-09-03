/**
 * 로그 마스킹 유틸 — 이메일 원문이 Cloud Logging에 남지 않게 한다.
 * functions/src/verifyHelpers.ts의 maskEmail과 같은 규칙(앞 2글자 + 도메인)이다.
 */
import { describe, it, expect } from 'vitest';
import { maskEmail } from '../lib/mask.js';

describe('maskEmail', () => {
  it('로컬파트 앞 2글자만 남긴다', () => {
    expect(maskEmail('hong.gildong@example.com')).toBe('ho***@example.com');
  });

  it('로컬파트가 2글자 이하면 그대로 두고 뒤만 가린다', () => {
    expect(maskEmail('ab@x.kr')).toBe('ab***@x.kr');
    expect(maskEmail('a@x.kr')).toBe('a***@x.kr');
  });

  it('이메일 형식이 아니거나 비어 있으면 알 수 없음', () => {
    expect(maskEmail('not-an-email')).toBe('알 수 없음');
    expect(maskEmail(null)).toBe('알 수 없음');
    expect(maskEmail(undefined)).toBe('알 수 없음');
    expect(maskEmail('')).toBe('알 수 없음');
  });
});
