// 날짜 파라미터 검증 — 라우트 공용 정본.
//
// <input type="date">는 HTML 표준상 5자리 이상 연도도 유효값으로 허용한다. 사용자가 연도 칸에
// 숫자를 하나 더 입력하면 "202601-07-31"이 그대로 쿼리로 전송되고, 이 문자열을 검증 없이
// new Date()에 넘기면 연도 202601 Date가 만들어진다. 그 값이 Prisma까지 닿으면
// "Could not convert argument value ... to ArgumentValue"로 500이 난다.
//
// 형식(4자리 연도)만으로는 부족하다. "2026-02-30"은 형식은 맞지만 실재하지 않아
// Date가 3월 2일로 굴러가고, "2026-13-45"는 Invalid Date가 되어 역시 Prisma에서 터진다.
// 그래서 UTC 자정 파싱 결과가 원문과 그대로 일치하는지까지 확인한다.
import { z } from 'zod';

export const DateParam = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD 형식이어야 합니다.')
  .refine((v) => {
    const d = new Date(v); // 위 정규식을 통과한 ISO 날짜라 항상 UTC 자정으로 파싱된다
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, '존재하지 않는 날짜입니다.');

// 빈 문자열 쿼리(?from=)는 '미지정'으로 취급한다 — 검증 도입 전 동작(falsy 무시)을 유지한다.
export const blankToUndefined = (v: unknown) => (v === '' ? undefined : v);
