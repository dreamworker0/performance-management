import { describe, it, expect } from 'vitest';
import { baseNameKey } from '../lib/clientMatch.js';

// 현장에서 동명이인을 '홍길동A', '홍길동B'처럼 끝글자로 나눠 적는다.
// 실적 엑셀을 올릴 때 이 끝글자가 빠지거나 다르게 붙어도 같은 후보로 묶어 "누구인가요?"를 묻는다.
describe('baseNameKey — 이름 끝의 구분 글자 떼기', () => {
  it.each([
    ['홍길동', '홍길동'],
    ['홍길동A', '홍길동'],
    ['홍길동b', '홍길동'],
    ['홍길동 B', '홍길동'],
    ['홍길동2', '홍길동'],
    ['홍길동(1)', '홍길동'],
    ['홍길동-A', '홍길동'],
    ['홍길동_12', '홍길동'],
    ['홍길동Ａ', '홍길동'],
    [' 홍 길동 A ', '홍길동'],
  ])('%s → %s', (input, expected) => {
    expect(baseNameKey(input)).toBe(expected);
  });

  it('한글로 끝나지 않는 이름(외국인 등)은 자르지 않는다', () => {
    expect(baseNameKey('Smith')).toBe('Smith');
    expect(baseNameKey('Nguyen Van A')).toBe('NguyenVanA');
  });

  it('한 글자만 남게 되면 자르지 않는다', () => {
    expect(baseNameKey('김A')).toBe('김A');
  });

  it('끝글자가 네 자 이상이면 구분 글자로 보지 않는다', () => {
    expect(baseNameKey('홍길동ABCD')).toBe('홍길동ABCD');
  });
});
