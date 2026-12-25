import { describe, it, expect } from 'vitest';
import {
  normalizeDate,
  readDateCell,
  toInt,
  normalizePaid,
  parseRow,
} from '../../hooks/utils/recordBulkParse';

const CAT = new Map<string, string>([
  ['방화2동사례관리-점검', 'cat-1'],
  ['한글교실', 'cat-2'],
]);

describe('normalizeDate', () => {
  it('YYYY-MM-DD는 그대로 통과', () => {
    expect(normalizeDate('2026-07-02')).toBe('2026-07-02');
  });
  it('점/슬래시 구분자와 한 자리 월·일을 0-패딩', () => {
    expect(normalizeDate('2026.7.2')).toBe('2026-07-02');
    expect(normalizeDate('2026/12/9')).toBe('2026-12-09');
  });
  it('8자리 숫자를 대시로 변환', () => {
    expect(normalizeDate('20260702')).toBe('2026-07-02');
  });
  it('하이픈 + 한 자리 월·일 (2026-7-2)', () => {
    // 이용자 업로드와 동일하게 인식되어야 한다 (기존에는 거부되던 형식).
    expect(normalizeDate('2026-7-2')).toBe('2026-07-02');
  });
  it('한글 표기 (2026년 7월 2일)', () => {
    expect(normalizeDate('2026년 7월 2일')).toBe('2026-07-02');
  });
  it('2자리 연도 — 연도 우선(YY-MM-DD)', () => {
    expect(normalizeDate('26-07-02')).toBe('2026-07-02');
  });
  it('M/D/YY 서양식 (엑셀 날짜셀 문자열, 일>12로 명확)', () => {
    // 엑셀 날짜셀이 raw:false로 m/d/yy 형태를 줄 때. 일이 12를 넘으면 월/일이 명확.
    expect(normalizeDate('7/23/26')).toBe('2026-07-23');
  });
  it('공란은 빈 문자열', () => {
    expect(normalizeDate('   ')).toBe('');
  });
  it('알 수 없는 형식은 원본 유지(검증은 parseRow가 담당)', () => {
    // 일(day)이 없어 날짜로 성립하지 않으면 원본을 돌려주고 parseRow가 거부한다.
    expect(normalizeDate('2026년 7월')).toBe('2026년 7월');
  });
});

describe('readDateCell — 엑셀 날짜 셀', () => {
  it('Date 객체(raw)가 표시 문자열보다 우선', () => {
    // 엑셀 기본 날짜 서식(코드 14)은 raw:false에서 "1/2/26"으로 찍힌다 →
    // 문자열만 보면 2001-02-26으로 뒤집혀 읽힌다. raw 값이 정답이다.
    expect(readDateCell('1/2/26', new Date(2026, 0, 2))).toBe('2026-01-02');
  });
  it('Excel serial(raw)도 우선', () => {
    // 46024 = 2026-01-02
    expect(readDateCell('1/2/26', 46024)).toBe('2026-01-02');
  });
  it('raw가 없으면 표시 문자열로 해석', () => {
    expect(readDateCell('2026-01-02', undefined)).toBe('2026-01-02');
    expect(readDateCell('2026.1.2')).toBe('2026-01-02');
  });
  it('raw가 문자열이면(날짜 셀이 아님) 표시 문자열 경로', () => {
    expect(readDateCell('2026-01-02', '2026-01-02')).toBe('2026-01-02');
  });
  it('공란은 빈 문자열', () => {
    expect(readDateCell('', '')).toBe('');
  });
});

describe('toInt', () => {
  it('공란·null은 fallback', () => {
    expect(toInt('')).toBe(0);
    expect(toInt(null)).toBe(0);
    expect(toInt('', 1)).toBe(1);
  });
  it('콤마를 제거하고 정수로', () => {
    expect(toInt('1,234')).toBe(1234);
  });
  it('음수는 0으로 클램프, 소수는 버림', () => {
    expect(toInt('-5')).toBe(0);
    expect(toInt('3.9')).toBe(3);
  });
  it('비수치는 fallback', () => {
    expect(toInt('abc', 7)).toBe(7);
  });
});

describe('normalizePaid', () => {
  it('유료 계열은 true', () => {
    expect(normalizePaid('유료')).toBe(true);
    expect(normalizePaid('O')).toBe(true);
    expect(normalizePaid('YES')).toBe(true);
  });
  it('무료 계열은 false', () => {
    expect(normalizePaid('무료')).toBe(false);
    expect(normalizePaid('x')).toBe(false);
    expect(normalizePaid('0')).toBe(false);
  });
  it('공란·미상은 null(무관)', () => {
    expect(normalizePaid('')).toBeNull();
    expect(normalizePaid(undefined)).toBeNull();
    expect(normalizePaid('아무거나')).toBeNull();
  });
});

describe('parseRow — 공통 검증', () => {
  it('세부사업명이 비면 오류', () => {
    const row = parseRow('INDIVIDUAL', 2, { 세부사업명: '', 날짜: '2026-07-02' }, CAT);
    expect(row.error).toMatch(/세부사업명/);
  });
  it('매칭되지 않는 세부사업명은 오류', () => {
    const row = parseRow('INDIVIDUAL', 2, { 세부사업명: '없는사업', 날짜: '2026-07-02', 이름: '홍길동' }, CAT);
    expect(row.categoryId).toBeNull();
    expect(row.error).toMatch(/찾을 수 없습니다/);
  });
  it('날짜 형식이 틀리면 오류', () => {
    const row = parseRow('INDIVIDUAL', 2, { 세부사업명: '한글교실', 날짜: 'bad', 이름: '홍길동' }, CAT);
    expect(row.error).toMatch(/날짜 형식/);
  });
});

describe('parseRow — INDIVIDUAL', () => {
  it('이용자번호·이름이 모두 없으면 오류', () => {
    const row = parseRow('INDIVIDUAL', 3, { 세부사업명: '한글교실', 날짜: '2026-07-02' }, CAT);
    expect(row.error).toMatch(/이용자번호 또는 이름/);
  });
  it('이름만 있어도 정상, 유료여부·생년월일 정규화', () => {
    const row = parseRow('INDIVIDUAL', 3, {
      세부사업명: '한글교실', 날짜: '2026.7.2', 회차: '2', 이름: '홍길동', 생년월일: '19500315', 유료여부: '유료', 메모: 'x',
    }, CAT);
    expect(row.error).toBeNull();
    expect(row.categoryId).toBe('cat-2');
    expect(row.date).toBe('2026-07-02');
    expect(row.session).toBe(2);
    expect(row.clientName).toBe('홍길동');
    expect(row.clientBirthDate).toBe('1950-03-15');
    expect(row.isPaid).toBe(true);
  });
});

describe('parseRow — 엑셀 날짜 셀(raw 행 동반)', () => {
  it('raw 행의 Date를 써서 m/d/yy 표시 문자열의 오독을 막는다', () => {
    const row = parseRow(
      'INDIVIDUAL',
      2,
      { 세부사업명: '한글교실', 날짜: '1/2/26', 이름: '홍길동', 생년월일: '3/15/50' },
      CAT,
      { 세부사업명: '한글교실', 날짜: new Date(2026, 0, 2), 이름: '홍길동', 생년월일: new Date(1950, 2, 15) },
    );
    expect(row.error).toBeNull();
    expect(row.date).toBe('2026-01-02');
    expect(row.clientBirthDate).toBe('1950-03-15');
  });
  it('raw 행이 없으면 기존처럼 표시 문자열로 해석', () => {
    const row = parseRow('INDIVIDUAL', 2, { 세부사업명: '한글교실', 날짜: '2026-01-02', 이름: '홍길동' }, CAT);
    expect(row.date).toBe('2026-01-02');
  });
});

describe('parseRow — AGGREGATE', () => {
  it('4칸 합계 0이고 메모도 없으면 오류', () => {
    const row = parseRow('AGGREGATE', 4, { 세부사업명: '한글교실', 날짜: '2026-07-02' }, CAT);
    expect(row.error).toMatch(/인원.*또는 메모/);
  });
  it('인원이 있으면 정상 파싱', () => {
    const row = parseRow('AGGREGATE', 4, {
      세부사업명: '한글교실', 날짜: '2026-07-02', 무료남: '5', 무료여: '3', 유료남: '0', 유료여: '0',
    }, CAT);
    expect(row.error).toBeNull();
    expect(row.freeMale).toBe(5);
    expect(row.freeFemale).toBe(3);
  });
  it('무료미상·유료미상을 읽고, 이 칸이 없는 옛 양식은 0으로 본다', () => {
    const base = { 세부사업명: '한글교실', 날짜: '2026-07-02' };
    const row = parseRow('AGGREGATE', 4, { ...base, 무료미상: '30', 유료미상: '' }, CAT);
    expect(row).toMatchObject({ error: null, freeUnknown: 30, paidUnknown: 0 });
    const old = parseRow('AGGREGATE', 5, { ...base, 무료남: '5' }, CAT);
    expect(old).toMatchObject({ error: null, freeMale: 5, freeUnknown: 0, paidUnknown: 0 });
  });
  it('합계 0이라도 메모만 있으면 정상', () => {
    const row = parseRow('AGGREGATE', 4, { 세부사업명: '한글교실', 날짜: '2026-07-02', 메모: '캠페인' }, CAT);
    expect(row.error).toBeNull();
  });
});

describe('parseRow — PARTNER', () => {
  it('단체명이 없으면 오류', () => {
    const row = parseRow('PARTNER', 5, { 세부사업명: '한글교실', 날짜: '2026-07-02', 참여인원: '10' }, CAT);
    expect(row.error).toMatch(/단체명/);
  });
  it('참여인원이 1 미만이면 오류', () => {
    const row = parseRow('PARTNER', 5, { 세부사업명: '한글교실', 날짜: '2026-07-02', 단체명: '나눔의집', 참여인원: '0' }, CAT);
    expect(row.error).toMatch(/참여인원/);
  });
  it('단체명·인원이 있으면 정상', () => {
    const row = parseRow('PARTNER', 5, {
      세부사업명: '한글교실', 날짜: '2026-07-02', 단체명: '나눔의집', 참여인원: '10', 유료여부: '무료',
    }, CAT);
    expect(row.error).toBeNull();
    expect(row.partnerName).toBe('나눔의집');
    expect(row.headCount).toBe(10);
    expect(row.isPaid).toBe(false);
  });
});

// 템플릿 머리글을 '메모'에서 '활동'으로 바꿨다(개별의 "메모"·단체의 "활동 내용"을 하나로).
// 예전에 내려받아 쓰던 파일이 그대로 올라가야 한다.
describe('parseRow — 활동(구 메모) 머리글', () => {
  it("'활동' 열을 읽는다", () => {
    const row = parseRow('INDIVIDUAL', 2, { 세부사업명: '한글교실', 날짜: '2026-07-02', 이름: '홍길동', 활동: '가정방문' }, CAT);
    expect(row.note).toBe('가정방문');
  });

  it("예전 파일의 '메모' 열도 그대로 받는다", () => {
    const row = parseRow('INDIVIDUAL', 2, { 세부사업명: '한글교실', 날짜: '2026-07-02', 이름: '홍길동', 메모: '가정방문' }, CAT);
    expect(row.note).toBe('가정방문');
  });

  it("둘 다 있으면 새 머리글('활동')을 쓴다", () => {
    const row = parseRow('INDIVIDUAL', 2, { 세부사업명: '한글교실', 날짜: '2026-07-02', 이름: '홍길동', 활동: '새', 메모: '옛' }, CAT);
    expect(row.note).toBe('새');
  });
});
