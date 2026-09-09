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

/**
 * 달력을 보지 않던 구멍 — 2026-09-09 운영 Sentry
 * (PERFORMANCE-MANAGEMENT-API-9 / -A, 2초 간격 두 건).
 *
 * 입력칸이 숫자 8자리를 그대로 받아서 "0000-00-00"·"1999-99-99"처럼 모양만 맞는 값이
 * 서버까지 올라갔다. new Date()가 Invalid Date를 만들고 Prisma가 쿼리 검증에서 던져
 * 중복 확인(findMany)과 프로필 저장(upsert)이 나란히 500이 됐다. 중복 확인 실패는
 * 등록을 막지 않으므로 결과는 "생년월일 없는 이용자가 그대로 생김" — 막으려던 그 상황이다.
 *
 * "2026-02-30"은 더 조용하다. Invalid Date가 아니라 3월 2일로 굴러가 그대로 저장된다.
 */
describe('birthDateError — 달력에 없는 날짜', () => {
  const NOT_REAL = '달력에 없는 날짜입니다. 생년월일을 다시 확인해주세요.';

  it('월·일이 00이거나 범위를 넘으면 막는다 (운영에서 500을 만든 값)', () => {
    for (const bad of ['0000-00-00', '2026-00-00', '1999-99-99', '2026-13-01', '2026-01-32']) {
      expect(birthDateError(bad, { required: true })).toBe(NOT_REAL);
    }
  });

  it('없는 날짜는 다음 달로 굴러가지 않게 막는다 (2월 30일 → 3월 2일)', () => {
    expect(birthDateError('2026-02-30', { required: true })).toBe(NOT_REAL);
    expect(birthDateError('2026-06-31', { required: true })).toBe(NOT_REAL);
    // 윤년은 통과해야 한다.
    expect(birthDateError('2024-02-29', { required: true })).toBeNull();
    expect(birthDateError('2025-02-29', { required: true })).toBe(NOT_REAL);
  });

  it('편집 경로에서도 같이 막는다', () => {
    expect(birthDateError('1999-99-99', { previous: '1962-09-21' })).toBe(NOT_REAL);
  });
});

describe('birthDateError — 사람의 생년월일일 수 있는 범위', () => {
  const OUT_OF_RANGE = '생년월일을 다시 확인해주세요. 1900년부터 오늘까지만 입력할 수 있습니다.';

  it('미래 날짜를 막는다', () => {
    const next = new Date();
    next.setFullYear(next.getFullYear() + 1);
    const future = `${next.getFullYear()}-01-01`;
    expect(birthDateError(future, { required: true })).toBe(OUT_OF_RANGE);
  });

  it('1900년 이전을 막는다 — 연도 오타(1062, 0921)를 잡는 하한이다', () => {
    expect(birthDateError('1899-12-31', { required: true })).toBe(OUT_OF_RANGE);
    expect(birthDateError('1062-09-21', { required: true })).toBe(OUT_OF_RANGE);
  });

  it('오늘은 통과한다 — 갓 태어난 아기도 등록할 수 있어야 한다', () => {
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    expect(birthDateError(today, { required: true })).toBeNull();
  });
});

describe('birthDateError — 범위 하한은 나중에 생긴 규칙이다', () => {
  it('있던 값을 그대로 두고 저장하면 범위로 막지 않는다', () => {
    // 1900년 하한은 2026-09-09에 생겼다. 그 전에 들어간 값 때문에 메모 한 줄 고치려는
    // 사람이 막히면 안 된다 — 편집을 아예 못 하는 이용자가 생긴다.
    expect(birthDateError('1899-05-05', { previous: '1899-05-05' })).toBeNull();
    expect(birthDateError('1899-05-05', { previous: '1899-05-05T00:00:00.000Z' })).toBeNull();
  });

  it('값을 바꾸면 범위를 본다 — 새로 적는 값은 규칙을 따라야 한다', () => {
    expect(birthDateError('1898-05-05', { previous: '1899-05-05' })).toBe(
      '생년월일을 다시 확인해주세요. 1900년부터 오늘까지만 입력할 수 있습니다.',
    );
  });

  it('달력에 없는 날짜는 그대로여도 막는다 — 저장될 수 있는 값이 아니다', () => {
    expect(birthDateError('1899-02-30', { previous: '1899-02-30' })).toBe(
      '달력에 없는 날짜입니다. 생년월일을 다시 확인해주세요.',
    );
  });
});
