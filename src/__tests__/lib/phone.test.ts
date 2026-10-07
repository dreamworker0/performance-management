import { describe, it, expect } from 'vitest';
import { toDialableNumber, isMobileNumber } from '../../lib/phone';

// 현장 요청(2026-10): 폰으로 상세 화면을 볼 때 연락처 옆 버튼으로 바로 전화·문자.
// 링크에는 숫자만 넣고, 번호로 보기 어려운 값은 링크를 만들지 않는다.
describe('toDialableNumber', () => {
  it('하이픈·공백·괄호를 지우고 숫자만 남긴다', () => {
    expect(toDialableNumber('010-9969-5121')).toBe('01099695121');
    expect(toDialableNumber(' (02) 123-4567 ')).toBe('021234567');
    expect(toDialableNumber('031 123 4567')).toBe('0311234567');
    expect(toDialableNumber('070-1234-5678')).toBe('07012345678');
  });

  it('15xx·16xx·18xx 대표번호도 걸 수 있다', () => {
    expect(toDialableNumber('1588-1234')).toBe('15881234');
    expect(toDialableNumber('1644-0000')).toBe('16440000');
  });

  it('비었거나 번호 모양이 아니면 null', () => {
    expect(toDialableNumber(null)).toBeNull();
    expect(toDialableNumber(undefined)).toBeNull();
    expect(toDialableNumber('')).toBeNull();
    expect(toDialableNumber('없음')).toBeNull();
    expect(toDialableNumber('010-123')).toBeNull();
    expect(toDialableNumber('010-1234-56789')).toBeNull();
    expect(toDialableNumber('1234-5678')).toBeNull();
  });
});

describe('isMobileNumber', () => {
  it('010·011·016~019는 휴대폰이다', () => {
    expect(isMobileNumber('01099695121')).toBe(true);
    expect(isMobileNumber('0111234567')).toBe(true);
    expect(isMobileNumber('0191234567')).toBe(true);
  });

  it('유선·인터넷전화·대표번호·null은 문자를 보낼 수 없다', () => {
    expect(isMobileNumber('021234567')).toBe(false);
    expect(isMobileNumber('0311234567')).toBe(false);
    expect(isMobileNumber('07012345678')).toBe(false);
    expect(isMobileNumber('15881234')).toBe(false);
    expect(isMobileNumber('0121234567')).toBe(false);
    expect(isMobileNumber(null)).toBe(false);
  });
});
