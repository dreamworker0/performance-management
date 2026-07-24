import { describe, it, expect } from 'vitest';
import { parseBirthDate, parseGender } from '../../hooks/utils/clientBulkParse';

describe('parseBirthDate', () => {
  describe('정상 형식(연도 4자리)', () => {
    it('YYYY-MM-DD 그대로 통과', () => {
      expect(parseBirthDate('2019-09-23')).toBe('2019-09-23');
    });
    it('한 자리 월·일을 0-패딩 (2019-9-23)', () => {
      expect(parseBirthDate('2019-9-23')).toBe('2019-09-23');
    });
    it('점·슬래시·한글 구분자', () => {
      expect(parseBirthDate('2019.9.23')).toBe('2019-09-23');
      expect(parseBirthDate('2019/09/23')).toBe('2019-09-23');
      expect(parseBirthDate('2019년 9월 23일')).toBe('2019-09-23');
    });
    it('YYYYMMDD 8자리', () => {
      expect(parseBirthDate('20190923')).toBe('2019-09-23');
    });
  });

  describe('2자리 연도 (기준연도 자동판정)', () => {
    it('YY-MM-DD 한국식 (19-09-23 → 2019-09-23)', () => {
      expect(parseBirthDate('19-09-23')).toBe('2019-09-23');
    });
    it('M/D/YY 서양식 (9/23/19 → 2019-09-23)', () => {
      // SheetJS raw:false가 날짜 셀을 이 형식으로 반환하기도 한다.
      expect(parseBirthDate('9/23/19')).toBe('2019-09-23');
    });
    it('과거 생년은 1900년대로 (55-03-15 → 1955-03-15)', () => {
      // 현재 연도(2026 기준) 두 자리(26)를 초과하는 값은 19xx.
      expect(parseBirthDate('55-03-15')).toBe('1955-03-15');
    });
  });

  describe('②하루 밀림 회귀 — Date 객체는 로컬 자정으로 읽는다', () => {
    it('SheetJS가 만든 로컬 자정 Date를 하루 밀지 않는다', () => {
      // SheetJS(cellDates:true)는 셀 날짜를 로컬 자정 Date로 만든다.
      // 어떤 시간대에서 테스트하든 로컬 게터로 읽으면 입력한 달력 날짜가 그대로 나와야 한다.
      const localMidnight = new Date(2019, 8, 23); // 2019-09-23 00:00 로컬
      expect(parseBirthDate(localMidnight)).toBe('2019-09-23');
    });
  });

  describe('Excel serial number', () => {
    it('epoch(25569)은 1970-01-01', () => {
      expect(parseBirthDate(25569)).toBe('1970-01-01');
    });
  });

  describe('빈 값·미상', () => {
    it('빈 값은 null', () => {
      expect(parseBirthDate('')).toBeNull();
      expect(parseBirthDate(null)).toBeNull();
      expect(parseBirthDate(undefined)).toBeNull();
    });
    it('알 수 없는 형식은 null', () => {
      expect(parseBirthDate('생일모름')).toBeNull();
    });
  });
});

describe('parseGender', () => {
  it('남/여/기타 및 영문 표기', () => {
    expect(parseGender('남')).toBe('male');
    expect(parseGender('여자')).toBe('female');
    expect(parseGender('F')).toBe('female');
    expect(parseGender('기타')).toBe('other');
    expect(parseGender('')).toBeNull();
  });
});
