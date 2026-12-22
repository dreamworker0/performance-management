/**
 * 로그 마스킹 유틸 — 이메일 원문이 Cloud Logging에 남지 않게 한다.
 * functions/src/verifyHelpers.ts의 maskEmail과 같은 규칙(앞 2글자 + 도메인)이다.
 */
import { describe, it, expect } from 'vitest';
import { maskEmail, maskPhone, isMaskedPhone, canSeeFullContact, maskProfilePhones } from '../lib/mask.js';

describe('maskPhone — 이용자 연락처(목록 응답용)', () => {
  it('앞자리와 끝 4자리만 남긴다', () => {
    expect(maskPhone('010-1234-5678')).toBe('010-****-5678');
    expect(maskPhone('01012345678')).toBe('010-****-5678');
    expect(maskPhone('031-123-4567')).toBe('031-****-4567');
  });

  it('서울 지역번호 02 는 두 자리로 남긴다', () => {
    expect(maskPhone('02-123-4567')).toBe('02-****-4567');
    expect(maskPhone('02-1234-5678')).toBe('02-****-5678');
  });

  it('숫자가 7자리 미만이면 통째로 가린다', () => {
    expect(maskPhone('123-45')).toBe('****');
  });

  it('값이 없으면 그대로 둔다', () => {
    expect(maskPhone(null)).toBeNull();
    expect(maskPhone(undefined)).toBeNull();
    expect(maskPhone('')).toBe('');
  });

  it('가려진 값은 * 로 알아본다 — 저장 경로가 거부한다', () => {
    expect(isMaskedPhone(maskPhone('010-1234-5678'))).toBe(true);
    expect(isMaskedPhone('010-1234-5678')).toBe(false);
    expect(isMaskedPhone(null)).toBe(false);
  });

  it('원문은 관리자·슈퍼관리자만 본다', () => {
    expect(canSeeFullContact('admin')).toBe(true);
    expect(canSeeFullContact('superAdmin')).toBe(true);
    for (const role of ['teamLeader', 'employee', 'instructor', 'nutritionist', 'unknown']) {
      expect(canSeeFullContact(role)).toBe(false);
    }
  });

  it('maskProfilePhones 는 프로필 없는 행·연락처를 고르지 않은 행을 그대로 둔다', () => {
    const rows = [
      { id: 'a', profile: { phone: '010-1234-5678' } },
      { id: 'b', profile: null },
      { id: 'c', profile: { gender: 'male' } as { phone?: string | null; gender: string } },
    ];
    expect(maskProfilePhones(rows, 'employee')).toEqual([
      { id: 'a', profile: { phone: '010-****-5678' } },
      { id: 'b', profile: null },
      { id: 'c', profile: { gender: 'male' } },
    ]);
    expect(maskProfilePhones(rows, 'admin')).toBe(rows);
  });
});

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
