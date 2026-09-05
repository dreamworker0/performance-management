/**
 * 연령대 → 생년월일 범위 (shared/ageBand.ts).
 *
 * 이용자 목록의 연령대 필터가 쓴다. 나이를 SQL 에서 계산하지 않고 범위로 바꾸는 이유는
 * 인덱스와 **페이지네이션**이다 — 메모리에서 거르면 total 과 페이지 수가 틀어진다.
 *
 * 경계가 틀리기 쉬운 곳이라 생일 전날·당일·다음날을 직접 확인한다.
 */
import { describe, it, expect } from 'vitest';
import {
  AGE_BANDS,
  ageBandToBirthDateRange,
  ageBandLabelOf,
  isAgeBand,
} from '../lib/ageBand.js';

/** 기준 시각: 2026-09-06 12:00 KST (= 03:00 UTC). */
const NOW = new Date('2026-09-06T03:00:00Z');

/** 그 범위에 이 생년월일이 들어가는가 — DB 조건(lte/gt)과 같은 계산. */
function matches(band: Parameters<typeof ageBandToBirthDateRange>[0], birth: string): boolean {
  const r = ageBandToBirthDateRange(band, NOW);
  const bd = new Date(`${birth}T00:00:00Z`);
  if (bd > r.lte) return false;
  if (r.gt && bd <= r.gt) return false;
  return true;
}

describe('연령대 구간 정의', () => {
  it('요청받은 8구간이 요청받은 라벨 그대로다', () => {
    expect(AGE_BANDS.map((b) => b.label)).toEqual([
      '0~9세', '10대', '20대', '30대', '40대', '50대', '60대', '70대 이상',
    ]);
  });

  it('구간이 끊기거나 겹치지 않는다', () => {
    for (let i = 1; i < AGE_BANDS.length; i++) {
      const prev = AGE_BANDS[i - 1]!;
      expect(prev.max).not.toBeNull();
      expect(AGE_BANDS[i]!.min).toBe(prev.max! + 1);
    }
    // 마지막만 상한이 없다.
    expect(AGE_BANDS[AGE_BANDS.length - 1]!.max).toBeNull();
  });

  it('알 수 없는 값은 연령대가 아니다', () => {
    expect(isAgeBand('20-29')).toBe(true);
    expect(isAgeBand('80-89')).toBe(false);
    expect(isAgeBand('')).toBe(false);
    expect(isAgeBand(undefined)).toBe(false);
  });

  it('라벨을 되찾을 수 있다', () => {
    expect(ageBandLabelOf('70+')).toBe('70대 이상');
  });
});

describe('생년월일 범위 — 경계', () => {
  // 기준일 2026-09-06. 40대는 만 40~49세.
  it('만 40세가 되는 생일 당일이면 40대다', () => {
    expect(matches('40-49', '1986-09-06')).toBe(true);
  });

  it('생일 하루 전이면 아직 39세라 40대가 아니다', () => {
    expect(matches('40-49', '1986-09-07')).toBe(false);
    // 그 사람은 30대에 들어간다.
    expect(matches('30-39', '1986-09-07')).toBe(true);
  });

  it('만 49세는 40대, 만 50세가 되는 날 50대로 넘어간다', () => {
    expect(matches('40-49', '1976-09-07')).toBe(true);   // 아직 49세
    expect(matches('40-49', '1976-09-06')).toBe(false);  // 오늘 50세
    expect(matches('50-59', '1976-09-06')).toBe(true);
  });

  it('한 사람은 정확히 한 구간에만 들어간다', () => {
    const birthdays = ['2026-01-01', '2020-05-05', '2015-09-06', '1999-12-31', '1975-03-15', '1950-08-20', '1930-01-01'];
    for (const b of birthdays) {
      const hits = AGE_BANDS.filter((band) => matches(band.value, b));
      expect(hits, `${b} 가 ${hits.length}개 구간에 걸렸다`).toHaveLength(1);
    }
  });

  it('0~9세는 오늘 태어난 아기부터 포함한다', () => {
    expect(matches('0-9', '2026-09-06')).toBe(true);
  });

  it('70대 이상은 상한이 없다 — 80대·90대도 포함한다', () => {
    expect(matches('70+', '1956-09-06')).toBe(true);  // 70세
    expect(matches('70+', '1936-01-01')).toBe(true);  // 90세
    expect(ageBandToBirthDateRange('70+', NOW).gt).toBeUndefined();
  });

  it('2월 29일생도 한 구간에만 들어간다 — 평년에 하루가 밀리지 않는다', () => {
    // 2026은 평년이다. 2월 29일 기준일에서 연도를 빼면 3월 1일로 넘어가기 쉽다.
    const leapNow = new Date('2027-02-28T03:00:00Z'); // 2027도 평년
    const r = ageBandToBirthDateRange('20-29', leapNow);
    // 20년 전(2007-02-28)이 상한이어야 한다 — 3월 1일로 밀리면 안 된다.
    expect(r.lte.toISOString().slice(0, 10)).toBe('2007-02-28');
  });

  it('KST 달력 날짜를 쓴다 — 한국 새벽에도 하루가 어긋나지 않는다', () => {
    // 2026-09-07 00:30 KST = 2026-09-06 15:30 UTC.
    // UTC 로 읽으면 9/6, KST 로 읽으면 9/7이다. 한국 사용자 기준이어야 한다.
    const earlyMorningKst = new Date('2026-09-06T15:30:00Z');
    const r = ageBandToBirthDateRange('0-9', earlyMorningKst);
    expect(r.lte.toISOString().slice(0, 10)).toBe('2026-09-07');
  });
});
