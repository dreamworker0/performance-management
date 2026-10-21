import { describe, it, expect } from 'vitest';
import {
  DEFAULT_RECORD_SORT,
  nextRecordSort,
  sortRecords,
  sortableKeysFor,
  type RecordSort,
} from '../../components/admin/recordSort';
import type { PerformanceRecord, RecordType } from '../../types/performance';

function makeRecord(over: Partial<PerformanceRecord>): PerformanceRecord {
  return {
    id: 'r1',
    organizationId: 'org-1',
    categoryId: 'cat-1',
    date: '2026-10-01',
    session: 1,
    recordType: 'INDIVIDUAL' as RecordType,
    clientId: null,
    participantUserId: null,
    partnerId: null,
    headCount: null,
    freeMaleCount: null,
    freeFemaleCount: null,
    paidMaleCount: null,
    paidFemaleCount: null,
    extraValues: null,
    isPaid: null,
    note: null,
    createdById: 'u1',
    createdAt: '2026-10-01T00:00:00.000Z',
    ...over,
  };
}

function client(name: string, gender: string | null = null, birthDate: string | null = null) {
  return { id: `c-${name}`, clientNumber: 'X', name, profile: { gender, birthDate } };
}

const ids = (rows: PerformanceRecord[]) => rows.map((r) => r.id);

describe('nextRecordSort — 머리글을 누를 때', () => {
  it('다른 열을 누르면 그 열의 오름차순으로 시작한다', () => {
    expect(nextRecordSort(DEFAULT_RECORD_SORT, 'name')).toEqual({ key: 'name', dir: 'asc' });
  });

  it('같은 열을 다시 누르면 방향이 바뀐다', () => {
    const asc: RecordSort = { key: 'name', dir: 'asc' };
    const desc = nextRecordSort(asc, 'name');
    expect(desc).toEqual({ key: 'name', dir: 'desc' });
    expect(nextRecordSort(desc, 'name')).toEqual({ key: 'name', dir: 'asc' });
  });

  it('기본 정렬(날짜 내림차순)에서 날짜를 누르면 오름차순이 된다', () => {
    expect(nextRecordSort(DEFAULT_RECORD_SORT, 'date')).toEqual({ key: 'date', dir: 'asc' });
  });
});

describe('sortRecords', () => {
  it('기본 정렬은 서버가 준 순서를 그대로 둔다', () => {
    // 서버는 날짜 내림차순·같은 날은 회차 오름차순으로 준다. 그 순서를 흐트러뜨리지 않는다.
    const rows = [
      makeRecord({ id: 'a', date: '2026-10-13', session: 1 }),
      makeRecord({ id: 'b', date: '2026-10-13', session: 2 }),
      makeRecord({ id: 'c', date: '2026-10-08', session: 1 }),
    ];
    expect(sortRecords(rows, DEFAULT_RECORD_SORT)).toBe(rows);
  });

  it('이름은 가나다순, 다시 누르면 거꾸로', () => {
    const rows = [
      makeRecord({ id: 'hyun', client: client('현종숙') }),
      makeRecord({ id: 'kim', client: client('김점이') }),
      makeRecord({ id: 'lee', client: client('이가용') }),
    ];
    expect(ids(sortRecords(rows, { key: 'name', dir: 'asc' }))).toEqual(['kim', 'lee', 'hyun']);
    expect(ids(sortRecords(rows, { key: 'name', dir: 'desc' }))).toEqual(['hyun', 'lee', 'kim']);
  });

  it('이름은 화면에 찍히는 이름으로 — 이용자·직원·단체를 한 줄로 비교한다', () => {
    const rows = [
      makeRecord({ id: 'partner', recordType: 'PARTNER', partner: { id: 'p', name: '다솜회' } }),
      makeRecord({ id: 'staff', recordType: 'STAFF', participant: { id: 'u', name: '나직원' } }),
      makeRecord({ id: 'client', client: client('가나다') }),
    ];
    expect(ids(sortRecords(rows, { key: 'name', dir: 'asc' }))).toEqual(['client', 'staff', 'partner']);
  });

  it('값이 없는 행은 방향과 무관하게 맨 아래로 간다', () => {
    // 인원·건수 실적은 이름이 없다. 내림차순에서 빈 값이 맨 위로 오면 목록이 비어 보인다.
    const rows = [
      makeRecord({ id: 'agg', recordType: 'AGGREGATE' }),
      makeRecord({ id: 'kim', client: client('김점이') }),
      makeRecord({ id: 'lee', client: client('이가용') }),
    ];
    expect(ids(sortRecords(rows, { key: 'name', dir: 'asc' }))).toEqual(['kim', 'lee', 'agg']);
    expect(ids(sortRecords(rows, { key: 'name', dir: 'desc' }))).toEqual(['lee', 'kim', 'agg']);
  });

  it('값이 같으면 원래 순서(최신 날짜 먼저)를 지킨다', () => {
    const rows = [
      makeRecord({ id: 'new', date: '2026-10-13', client: client('김점이') }),
      makeRecord({ id: 'old', date: '2026-10-01', client: client('김점이') }),
    ];
    expect(ids(sortRecords(rows, { key: 'name', dir: 'asc' }))).toEqual(['new', 'old']);
    expect(ids(sortRecords(rows, { key: 'name', dir: 'desc' }))).toEqual(['new', 'old']);
  });

  it('날짜 오름차순', () => {
    const rows = [
      makeRecord({ id: 'b', date: '2026-10-13' }),
      makeRecord({ id: 'a', date: '2026-10-07' }),
      makeRecord({ id: 'c', date: '2026-10-08' }),
    ];
    expect(ids(sortRecords(rows, { key: 'date', dir: 'asc' }))).toEqual(['a', 'c', 'b']);
  });

  it('사업은 사업명 가나다순', () => {
    const rows = [
      makeRecord({ id: 'h', category: { id: '1', name: '활동 진행', path: '/' } }),
      makeRecord({ id: 'g', category: { id: '2', name: '경제자립지원서비스', path: '/' } }),
    ];
    expect(ids(sortRecords(rows, { key: 'category', dir: 'asc' }))).toEqual(['g', 'h']);
  });

  it('회차는 숫자로 비교한다 — 10회가 2회 앞에 오지 않는다', () => {
    const rows = [
      makeRecord({ id: 's10', session: 10 }),
      makeRecord({ id: 's2', session: 2 }),
      makeRecord({ id: 's1', session: 1 }),
    ];
    expect(ids(sortRecords(rows, { key: 'session', dir: 'asc' }))).toEqual(['s1', 's2', 's10']);
    expect(ids(sortRecords(rows, { key: 'session', dir: 'desc' }))).toEqual(['s10', 's2', 's1']);
  });

  it('나이는 화면에 찍히는 나이로 — 생일이 늦을수록 어리다', () => {
    const rows = [
      makeRecord({ id: 'old', client: client('가', 'female', '1960-01-01') }),
      makeRecord({ id: 'young', client: client('나', 'female', '2010-01-01') }),
      makeRecord({ id: 'none', client: client('다') }),
    ];
    expect(ids(sortRecords(rows, { key: 'age', dir: 'asc' }))).toEqual(['young', 'old', 'none']);
    expect(ids(sortRecords(rows, { key: 'age', dir: 'desc' }))).toEqual(['old', 'young', 'none']);
  });

  it('성별은 남·여 순', () => {
    const rows = [
      makeRecord({ id: 'f', client: client('가', 'female') }),
      makeRecord({ id: 'm', client: client('나', 'male') }),
    ];
    expect(ids(sortRecords(rows, { key: 'gender', dir: 'asc' }))).toEqual(['m', 'f']);
  });

  it('유료/무료는 무료·유료 순, 고르지 않은 것은 맨 아래', () => {
    const rows = [
      makeRecord({ id: 'paid', isPaid: true }),
      makeRecord({ id: 'unset', isPaid: null }),
      makeRecord({ id: 'free', isPaid: false }),
    ];
    expect(ids(sortRecords(rows, { key: 'paid', dir: 'asc' }))).toEqual(['free', 'paid', 'unset']);
    expect(ids(sortRecords(rows, { key: 'paid', dir: 'desc' }))).toEqual(['paid', 'free', 'unset']);
  });

  it('인원·건수의 합계는 네 칸을 더한 값으로 비교한다', () => {
    const rows = [
      makeRecord({ id: 'ten', recordType: 'AGGREGATE', freeMaleCount: 5, paidFemaleCount: 5 }),
      makeRecord({ id: 'three', recordType: 'AGGREGATE', freeFemaleCount: 3 }),
    ];
    expect(ids(sortRecords(rows, { key: 'total', dir: 'asc' }))).toEqual(['three', 'ten']);
  });

  it('단체 인원수로 정렬한다', () => {
    const rows = [
      makeRecord({ id: 'big', recordType: 'PARTNER', headCount: 30 }),
      makeRecord({ id: 'small', recordType: 'PARTNER', headCount: 4 }),
    ];
    expect(ids(sortRecords(rows, { key: 'headCount', dir: 'asc' }))).toEqual(['small', 'big']);
  });

  it('받은 배열을 고치지 않는다', () => {
    const rows = [makeRecord({ id: 'b', session: 2 }), makeRecord({ id: 'a', session: 1 })];
    sortRecords(rows, { key: 'session', dir: 'asc' });
    expect(ids(rows)).toEqual(['b', 'a']);
  });
});

describe('sortableKeysFor — 탭마다 보이는 열만 정렬할 수 있다', () => {
  it('전체·개별·출석은 이름·성별·나이·날짜·사업·회차·유료/무료', () => {
    for (const t of ['', 'INDIVIDUAL', 'ATTENDANCE'] as const) {
      expect(sortableKeysFor(t)).toEqual(['name', 'gender', 'age', 'date', 'category', 'session', 'paid']);
    }
  });

  it('인원·건수 탭에는 이름·나이 열이 없다', () => {
    expect(sortableKeysFor('AGGREGATE')).toEqual(['date', 'category', 'total', 'session']);
  });

  it('단체·직원 탭', () => {
    expect(sortableKeysFor('PARTNER')).toEqual(['name', 'date', 'category', 'headCount', 'session', 'paid']);
    expect(sortableKeysFor('STAFF')).toEqual(['name', 'date', 'category', 'session']);
  });
});
