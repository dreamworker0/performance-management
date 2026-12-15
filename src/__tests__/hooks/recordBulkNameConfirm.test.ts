import { describe, it, expect } from 'vitest';
import {
  NONE_OF_THESE,
  namesToCheck,
  buildNameQuestions,
  applyNameAnswers,
} from '../../hooks/utils/recordBulkNameConfirm';
import type { ParsedRow } from '../../hooks/utils/recordBulkParse';
import type { BulkNameCandidate } from '../../lib/api/performance';

const row = (rowIndex: number, clientName: string, extra: Partial<ParsedRow> = {}): ParsedRow => ({
  rowIndex, rawPath: '한글교실', categoryId: 'cat-1', date: '2026-03-04', session: 1,
  clientName, note: '', error: null, ...extra,
});
const cand = (clientNumber: string, name: string, birthDate: string | null = null): BulkNameCandidate => ({
  clientNumber, name, birthDate, phoneLast4: null, district: null, status: 'active',
});

describe('namesToCheck', () => {
  it('이용자번호 없이 이름만 있는 정상 행의 이름만 겹치지 않게 모은다', () => {
    const rows = [
      row(2, '홍길동'), row(3, '홍길동'), row(4, '김철수', { clientNumber: 'C-1' }),
      row(5, '이영희', { error: '날짜 오류' }), row(6, '박민수'),
    ];
    expect(namesToCheck(rows)).toEqual(['홍길동', '박민수']);
  });
});

describe('buildNameQuestions', () => {
  it('후보가 이름이 같은 한 명뿐이면 묻지 않는다', () => {
    const r = buildNameQuestions([row(2, '박민수')], [{ name: '박민수', candidates: [cand('C-1', '박민수')] }]);
    expect(r.questions).toEqual([]);
    expect(r.autoResolved).toEqual({});
  });

  it('홍길동A·홍길동B가 있으면 엑셀의 "홍길동"을 이름당 한 번만 묻는다', () => {
    const rows = [row(2, '홍길동'), row(3, '홍길동'), row(4, '홍길동')];
    const r = buildNameQuestions(rows, [{ name: '홍길동', candidates: [cand('C-1', '홍길동A'), cand('C-2', '홍길동B')] }]);
    expect(r.questions).toHaveLength(1);
    expect(r.questions[0]).toMatchObject({ name: '홍길동', rowIndexes: [2, 3, 4], preselect: null });
    expect(r.questions[0]!.candidates.map((c) => c.clientNumber)).toEqual(['C-1', 'C-2']);
  });

  it('끝글자만 다른 한 명뿐이어도("홍길동" ↔ "홍길동A") 같은 사람인지 묻는다', () => {
    const r = buildNameQuestions([row(2, '홍길동')], [{ name: '홍길동', candidates: [cand('C-1', '홍길동A')] }]);
    expect(r.questions).toHaveLength(1);
    expect(r.questions[0]!.preselect).toBeNull();
  });

  it('이름이 정확히 같은 사람이 한 명 있으면 그 사람을 미리 골라 둔다', () => {
    const r = buildNameQuestions([row(2, '홍길동')], [{ name: '홍길동', candidates: [cand('C-1', '홍길동'), cand('C-2', '홍길동A')] }]);
    expect(r.questions[0]!.preselect).toBe('C-1');
  });

  it('생년월일로 한 명이 가려지면 묻지 않고 그 사람으로 정한다', () => {
    const r = buildNameQuestions(
      [row(2, '홍길동', { clientBirthDate: '1952-11-20' })],
      [{ name: '홍길동', candidates: [cand('C-1', '홍길동A', '1948-03-02'), cand('C-2', '홍길동B', '1952-11-20')] }],
    );
    expect(r.questions).toEqual([]);
    expect(r.autoResolved).toEqual({ 2: 'C-2' });
  });

  it('생년월일이 어느 후보와도 맞지 않으면 묻지 않는다(서버가 오류로 알린다)', () => {
    const r = buildNameQuestions(
      [row(2, '홍길동', { clientBirthDate: '2000-01-01' })],
      [{ name: '홍길동', candidates: [cand('C-1', '홍길동A', '1948-03-02'), cand('C-2', '홍길동B', '1952-11-20')] }],
    );
    expect(r.questions).toEqual([]);
    expect(r.autoResolved).toEqual({});
  });

  it('같은 이름이라도 생년월일이 다른 행은 따로 묻는다', () => {
    const cands = [cand('C-1', '홍길동A', '1948-03-02'), cand('C-2', '홍길동B', '1948-03-02'), cand('C-3', '홍길동C', '1960-01-01')];
    const rows = [row(2, '홍길동'), row(3, '홍길동', { clientBirthDate: '1948-03-02' })];
    const r = buildNameQuestions(rows, [{ name: '홍길동', candidates: cands }]);
    expect(r.questions.map((q) => q.rowIndexes)).toEqual([[2], [3]]);
    expect(r.questions[1]!.candidates.map((c) => c.clientNumber)).toEqual(['C-1', 'C-2']);
  });

  it('엑셀에 구분 글자까지 정확히 적었으면(홍길동A) 묻지 않는다', () => {
    const r = buildNameQuestions([row(2, '홍길동A')], [{ name: '홍길동A', candidates: [cand('C-1', '홍길동A'), cand('C-2', '홍길동B')] }]);
    expect(r.questions).toEqual([]);
  });

  it('구분 글자가 없는 "홍길동"은 정확히 같은 사람이 있어도 홍길동A가 있으면 묻는다', () => {
    const r = buildNameQuestions([row(2, '홍길동')], [{ name: '홍길동', candidates: [cand('C-1', '홍길동'), cand('C-2', '홍길동A')] }]);
    expect(r.questions).toHaveLength(1);
  });

  it('후보가 없으면 묻지 않는다(서버가 "찾을 수 없습니다"로 알린다)', () => {
    const r = buildNameQuestions([row(2, '없는사람')], [{ name: '없는사람', candidates: [] }]);
    expect(r.questions).toEqual([]);
  });
});

describe('applyNameAnswers', () => {
  it('고른 사람은 이용자번호로 보내고, "이 중에 없음" 행은 뺀다', () => {
    const rows = [row(2, '홍길동'), row(3, '홍길동'), row(4, '김영수'), row(5, '박민수', { clientBirthDate: '1952-11-20' })];
    const built = buildNameQuestions(rows, [
      { name: '홍길동', candidates: [cand('C-1', '홍길동A'), cand('C-2', '홍길동B')] },
      { name: '김영수', candidates: [cand('C-7', '김영수1'), cand('C-8', '김영수2')] },
      { name: '박민수', candidates: [cand('C-5', '박민수A', '1952-11-20'), cand('C-6', '박민수B', '1940-01-01')] },
    ]);
    const answers = { [built.questions[0]!.key]: 'C-2', [built.questions[1]!.key]: NONE_OF_THESE };
    const out = applyNameAnswers(rows, built, answers);
    expect(out.excluded).toBe(1);
    expect(out.rows.map((r) => [r.rowIndex, r.clientNumber])).toEqual([[2, 'C-2'], [3, 'C-2'], [5, 'C-5']]);
  });
});
