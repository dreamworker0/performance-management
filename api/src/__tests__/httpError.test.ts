import { describe, it, expect } from 'vitest';
import { isHttpError } from '../lib/httpError.js';

describe('isHttpError', () => {
  it('status(number)와 message(string)를 모두 가진 객체에 대해 true를 반환한다', () => {
    expect(isHttpError({ status: 404, message: '없음' })).toBe(true);
    expect(isHttpError({ status: 403, message: '금지' })).toBe(true);
  });

  it('추가 필드가 있어도 status·message가 있으면 true', () => {
    expect(isHttpError({ status: 400, message: '잘못', extra: 'x' })).toBe(true);
  });

  it('status가 string이면 false (라우터가 throw하는 형태가 아님)', () => {
    expect(isHttpError({ status: '404', message: '없음' })).toBe(false);
  });

  it('message가 누락되면 false', () => {
    expect(isHttpError({ status: 500 })).toBe(false);
  });

  it('status가 누락되면 false', () => {
    expect(isHttpError({ message: 'oops' })).toBe(false);
  });

  it('Error 인스턴스(외부 라이브러리 에러)는 false — next(err)로 위임되어야 함', () => {
    expect(isHttpError(new Error('boom'))).toBe(false);
  });

  it('null·undefined·원시값은 false', () => {
    expect(isHttpError(null)).toBe(false);
    expect(isHttpError(undefined)).toBe(false);
    expect(isHttpError('error')).toBe(false);
    expect(isHttpError(500)).toBe(false);
  });

  it('Prisma 스타일 에러({code, meta})는 false', () => {
    expect(isHttpError({ code: 'P2002', meta: { target: ['name'] } })).toBe(false);
  });
});
