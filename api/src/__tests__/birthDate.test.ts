/**
 * 생년월일 파싱 — 2026-09-09 운영 Sentry PERFORMANCE-MANAGEMENT-API-9 / -A.
 *
 * 두 건이 2초 간격으로 같이 났다.
 *   1) prisma.client.findMany  — where.profile.birthDate: new Date("Invalid Date")  (중복 확인)
 *   2) prisma.clientProfile.upsert — update.birthDate: new Date("Invalid Date")      (프로필 저장)
 *
 * 형식 검증이 /^\d{4}-\d{2}-\d{2}$/ 하나뿐이라 "0000-00-00"처럼 모양만 맞는 값이 통과했고,
 * new Date()가 만든 Invalid Date를 Prisma가 쿼리 검증 단계에서 던져 500이 됐다.
 * 사용자 입력이 만드는 값이므로 500이 아니라 400으로 막아야 한다.
 */
import { describe, it, expect } from 'vitest';
import { parseBirthDate, birthDateIssue } from '../lib/clientMatch.js';

/** 던진 에러의 status와 문구를 함께 확인한다. */
function thrownBy(fn: () => unknown): { status?: number; message: string } {
  try {
    fn();
    return { message: '(던지지 않았다)' };
  } catch (err) {
    const e = err as { status?: number; message: string };
    return { status: e.status, message: e.message };
  }
}

describe('parseBirthDate — 정상 값', () => {
  it('YYYY-MM-DD를 UTC 자정 Date로 바꾼다 (기존 new Date(문자열)과 같은 시각)', () => {
    const d = parseBirthDate('1962-09-21');
    expect(d?.toISOString()).toBe('1962-09-21T00:00:00.000Z');
  });

  it('빈 값은 null — "생년월일 없음"은 그대로 허용한다', () => {
    expect(parseBirthDate(null)).toBeNull();
    expect(parseBirthDate(undefined)).toBeNull();
    expect(parseBirthDate('')).toBeNull();
    expect(parseBirthDate('   ')).toBeNull();
  });

  it('Date 객체는 그대로 통과시킨다 (기존 호출부 호환)', () => {
    const d = new Date('1962-09-21T00:00:00.000Z');
    expect(parseBirthDate(d)).toBe(d);
  });

  it('윤년 2월 29일은 통과한다', () => {
    expect(parseBirthDate('2024-02-29')?.toISOString()).toBe('2024-02-29T00:00:00.000Z');
  });
});

describe('parseBirthDate — Invalid Date를 Prisma까지 보내지 않는다', () => {
  it('운영에서 500을 만든 값들을 400으로 막는다', () => {
    for (const bad of ['0000-00-00', '2026-00-00', '1999-99-99', '2026-13-01', '2026-01-32']) {
      const thrown = thrownBy(() => parseBirthDate(bad));
      expect(thrown.status, bad).toBe(400);
      expect(thrown.message, bad).toContain('달력에 없는 날짜');
    }
  });

  it('2월 30일은 3월 2일로 굴리지 않고 막는다', () => {
    expect(thrownBy(() => parseBirthDate('2026-02-30')).status).toBe(400);
    expect(thrownBy(() => parseBirthDate('2025-02-29')).status).toBe(400);
  });

  it('형식이 어긋난 값도 400이다', () => {
    for (const bad of ['1962', '1962-09', '19620921', '1962-9-21', '1962-09-21T00:00:00Z']) {
      expect(thrownBy(() => parseBirthDate(bad)).status, bad).toBe(400);
    }
  });

  it('NaN Date도 막는다 — 호출부가 이미 Date로 바꿔 넘긴 경우', () => {
    expect(thrownBy(() => parseBirthDate(new Date('Invalid Date'))).status).toBe(400);
  });

  // 저장될 수 있는 값은 통과시킨다. "1062년생"은 사람의 생년월일일 수 없지만
  // Postgres date 컬럼에 그대로 들어가고 500도 나지 않는다 — 그 판정은 입력 화면
  // (src/types/client.ts의 birthDateError)에서 한다. 서버가 여기서 끊으면, 연도 하한이
  // 생기기 전에 들어간 값을 가진 이용자는 생년월일을 고치지 않는 한 아무것도 저장할 수 없다.
  it('저장은 되는 값(옛 연도·미래)은 여기서 끊지 않는다 — 편집이 막히지 않게', () => {
    const nextYear = new Date().getUTCFullYear() + 1;
    for (const odd of ['1899-12-31', '1062-09-21', '0021-09-21', `${nextYear}-01-01`]) {
      expect(() => parseBirthDate(odd), odd).not.toThrow();
    }
    // 연도 두 자리를 1900년대로 읽어버리면 안 된다 — "0021"은 21년 그대로다.
    expect(parseBirthDate('0021-09-21')?.toISOString()).toBe('0021-09-21T00:00:00.000Z');
  });

  it('0년은 막는다 — Postgres date에 없는 연도라 저장 단계에서 터진다', () => {
    const thrown = thrownBy(() => parseBirthDate('0000-01-01'));
    expect(thrown.status).toBe(400);
    expect(thrown.message).toContain('달력에 없는 날짜');
  });
});

describe('birthDateIssue — 라우트 스키마(zod)가 쓰는 같은 판정', () => {
  it('통과하면 null', () => {
    expect(birthDateIssue('1962-09-21')).toBeNull();
    expect(birthDateIssue('2024-02-29')).toBeNull();
  });

  it('사유별로 문구가 다르다 — 사용자가 무엇을 고쳐야 하는지 알아야 한다', () => {
    expect(birthDateIssue('19620921')).toContain('YYYY-MM-DD');
    expect(birthDateIssue('2026-02-30')).toContain('달력에 없는 날짜');
  });
});
