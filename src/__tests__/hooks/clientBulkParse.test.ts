import { describe, it, expect } from 'vitest';
import { parseBirthDate, parseGender, findBulkRowIssue } from '../../hooks/utils/clientBulkParse';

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

describe('parseBirthDate — 존재하지 않는 날짜', () => {
  it('2월 30일은 null (달력에 없는 날짜)', () => {
    expect(parseBirthDate('2025-02-30')).toBeNull();
    expect(parseBirthDate('20250230')).toBeNull();
  });
  it('13월·32일은 null', () => {
    expect(parseBirthDate('19501345')).toBeNull();
    expect(parseBirthDate('1950-06-31')).toBeNull();
  });
  it('윤년 2월 29일은 통과', () => {
    expect(parseBirthDate('2024-02-29')).toBe('2024-02-29');
    expect(parseBirthDate('20240229')).toBe('2024-02-29');
  });
});

describe('findBulkRowIssue — 서버 스키마 상한 사전 검사', () => {
  // 생년월일은 신규 행 필수라 상한 검사 픽스처에도 들어간다(아래 별도 describe에서 검증).
  const base = { name: '홍길동', birthDate: '1962-09-21' };

  it('문제가 없으면 null', () => {
    expect(findBulkRowIssue({ ...base, note: '메모', address: '서울시 강남구' })).toBeNull();
  });

  it('이름이 50자를 넘으면 사유를 돌려준다', () => {
    const issue = findBulkRowIssue({ ...base, name: '가'.repeat(51) });
    expect(issue).toContain('이름');
    expect(issue).toContain('50');
  });

  it('메모가 500자를 넘으면 사유를 돌려준다', () => {
    const issue = findBulkRowIssue({ ...base, note: '메'.repeat(501) });
    expect(issue).toContain('메모');
    expect(issue).toContain('500');
  });

  it('주소 200자·소득구분 50자·이용자번호 20자 초과를 잡는다', () => {
    expect(findBulkRowIssue({ ...base, address: '주'.repeat(201) })).toContain('주소');
    expect(findBulkRowIssue({ ...base, incomeBracketName: '소'.repeat(51) })).toContain('소득구분');
    expect(findBulkRowIssue({ ...base, clientNumber: '1'.repeat(21) })).toContain('이용자번호');
  });

  it('상한과 같은 길이는 통과', () => {
    expect(findBulkRowIssue({ name: '가'.repeat(50), note: '메'.repeat(500), birthDate: '1962-09-21' })).toBeNull();
  });
});

// 이름만 있는 행은 서버 중복 판정에서 아예 제외된다(api/src/lib/clientMatch.ts의
// hasMatchableContent). 그래서 미리보기에 경고 없이 "신규"로 뜨고 같은 사람이 또 등록됐다
// (2026-09-08 현장 제보). 신규 등록 행은 생년월일 없이 올릴 수 없게 한다.
describe('findBulkRowIssue — 신규 행 생년월일 필수', () => {
  it('생년월일이 없는 신규 행은 사유를 돌려준다', () => {
    expect(findBulkRowIssue({ name: '홍길동' })).toBe('생년월일이 없습니다 (신규 등록에는 필수)');
    expect(findBulkRowIssue({ name: '홍길동', birthDate: null })).toBe(
      '생년월일이 없습니다 (신규 등록에는 필수)',
    );
    // 연락처가 있어도 생년월일 대신 쓰지 않는다 — 중복 기준은 이름+생년월일이다.
    expect(findBulkRowIssue({ name: '홍길동', phone: '010-1234-5678' })).toBe(
      '생년월일이 없습니다 (신규 등록에는 필수)',
    );
  });

  it('생년월일이 있으면 통과한다', () => {
    expect(findBulkRowIssue({ name: '홍길동', birthDate: '1962-09-21' })).toBeNull();
  });

  // "현재 데이터 포함" 템플릿으로 내려받아 고쳐 올리는 흐름 — 고유번호 열이 있는 행은
  // 기존 이용자를 수정한다. 생년월일 없이 등록된 이용자가 이미 많아서, 그 사람들의
  // 주소·메모를 엑셀로 고치는 길까지 막으면 안 된다(화면 편집과 같은 기준).
  it('고유번호가 있는 행(기존 이용자 수정)은 생년월일 없이도 통과한다', () => {
    expect(findBulkRowIssue({ name: '홍길동', clientId: 'c1' })).toBeNull();
  });

  it('길이 초과가 함께 있으면 길이 사유를 먼저 알려준다', () => {
    expect(findBulkRowIssue({ name: '가'.repeat(51) })).toContain('이름');
  });
});
