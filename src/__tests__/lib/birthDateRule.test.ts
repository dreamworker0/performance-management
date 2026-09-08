/**
 * 생년월일 저장 규칙 — birthDateError
 *
 * 중복 확인이 이름+생년월일로만 걸리므로 이 값이 비면 같은 사람이 조용히 두 번 등록된다
 * (2026-09-08 현장 제보). 신규 등록은 반드시 받고, 편집에서는 있던 값을 지우지 못하게 한다.
 * 원래 비어 있던 이용자는 그대로 저장할 수 있어야 한다 — 이미 그렇게 쌓인 데이터가 많다.
 */
import { describe, it, expect } from 'vitest';
import { birthDateError } from '../../types/client';

describe('birthDateError — 신규 등록(required)', () => {
  it('비어 있으면 입력을 요구한다', () => {
    expect(birthDateError('', { required: true })).toBe('생년월일을 입력해주세요.');
    expect(birthDateError(null, { required: true })).toBe('생년월일을 입력해주세요.');
    expect(birthDateError('   ', { required: true })).toBe('생년월일을 입력해주세요.');
  });

  it('8자리를 채우지 못하면 막는다', () => {
    for (const partial of ['1962', '1962-0', '1962-09']) {
      expect(birthDateError(partial, { required: true })).toBe(
        '생년월일 8자리를 모두 입력해주세요. (예: 19620921)',
      );
    }
  });

  it('YYYY-MM-DD면 통과한다', () => {
    expect(birthDateError('1962-09-21', { required: true })).toBeNull();
  });
});

describe('birthDateError — 편집(previous)', () => {
  it('있던 값을 비우면 막는다', () => {
    expect(birthDateError('', { previous: '1962-09-21' })).toBe(
      '생년월일은 비울 수 없습니다. 동명이인을 가려내는 기준입니다.',
    );
    expect(birthDateError(null, { previous: '1962-09-21T00:00:00.000Z' })).toBe(
      '생년월일은 비울 수 없습니다. 동명이인을 가려내는 기준입니다.',
    );
  });

  it('원래 비어 있던 이용자는 그대로 저장할 수 있다', () => {
    expect(birthDateError('', { previous: null })).toBeNull();
    expect(birthDateError(null, {})).toBeNull();
  });

  it('채워 넣는 값은 8자리를 다 요구한다', () => {
    expect(birthDateError('1962', { previous: null })).toBe(
      '생년월일 8자리를 모두 입력해주세요. (예: 19620921)',
    );
    expect(birthDateError('1962-09-21', { previous: null })).toBeNull();
  });
});
