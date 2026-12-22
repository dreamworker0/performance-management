import { GENDER_LABEL, computeAge } from '../../types/client';
import type { PerformanceRecord, RecordType } from '../../types/performance';

/**
 * 실적 입력 목록의 머리글 정렬.
 *
 * 화면이 정렬한다 — 목록은 페이지 없이 조건에 맞는 실적을 한 번에(최대 1000건) 받아 오므로,
 * 받은 배열 안에서 순서만 바꾸면 표 전체가 맞게 정렬된다. 서버로 보내면 머리글을 누를
 * 때마다 다시 조회하고, 1000건을 넘을 때는 누르는 열에 따라 표에 올라오는 실적 자체가
 * 바뀌어 "최근 1000건만 올렸다"는 안내와도 어긋난다.
 *
 * 비교 값은 **화면에 찍히는 값**으로 잡는다(이름은 이용자·직원·단체 중 표시되는 것,
 * 나이는 계산된 나이). 눈에 보이는 것과 다른 기준으로 정렬되면 순서가 틀려 보인다.
 */
export type RecordSortKey =
  | 'name'
  | 'gender'
  | 'age'
  | 'date'
  | 'category'
  | 'session'
  | 'paid'
  | 'headCount'
  | 'total';

export type SortDir = 'asc' | 'desc';

export interface RecordSort {
  key: RecordSortKey;
  dir: SortDir;
}

/** 서버가 주는 순서(날짜 내림차순, 같은 날은 회차 오름차순)와 같다. */
export const DEFAULT_RECORD_SORT: RecordSort = { key: 'date', dir: 'desc' };

/** 같은 열을 다시 누르면 방향을 뒤집고, 다른 열은 오름차순부터 시작한다. */
export function nextRecordSort(current: RecordSort, key: RecordSortKey): RecordSort {
  if (current.key === key) return { key, dir: current.dir === 'asc' ? 'desc' : 'asc' };
  return { key, dir: 'asc' };
}

/** 탭마다 표에 있는 열이 다르다 — 보이는 열로만 정렬할 수 있다. 순서는 표의 열 순서. */
export function sortableKeysFor(typeFilter: RecordType | ''): RecordSortKey[] {
  switch (typeFilter) {
    case 'AGGREGATE':
      return ['date', 'category', 'total', 'session'];
    case 'PARTNER':
      return ['name', 'date', 'category', 'headCount', 'session', 'paid'];
    case 'STAFF':
      return ['name', 'date', 'category', 'session'];
    default:
      return ['name', 'gender', 'age', 'date', 'category', 'session', 'paid'];
  }
}

type SortValue = string | number | null;

// 빈 칸('-'로 찍히는 값)은 null로 돌려 맨 아래로 보낸다.
function sortValue(r: PerformanceRecord, key: RecordSortKey): SortValue {
  switch (key) {
    case 'name':
      if (r.recordType === 'AGGREGATE') return null;
      return r.client?.name ?? r.participant?.name ?? r.partner?.name ?? null;
    case 'gender': {
      const g = r.client?.profile?.gender;
      return g ? (GENDER_LABEL[g as keyof typeof GENDER_LABEL] ?? null) : null;
    }
    case 'age':
      return computeAge(r.client?.profile?.birthDate);
    case 'date':
      return r.date ? r.date.slice(0, 10) : null;
    case 'category':
      return r.category?.name ?? null;
    case 'session':
      return r.session ?? null;
    case 'paid':
      // '무료'가 '유료'보다 앞 — 화면 글자의 가나다순과 같다.
      return r.isPaid === true ? 1 : r.isPaid === false ? 0 : null;
    case 'headCount':
      return r.headCount ?? null;
    case 'total':
      return (r.freeMaleCount ?? 0) + (r.freeFemaleCount ?? 0) + (r.paidMaleCount ?? 0) + (r.paidFemaleCount ?? 0);
  }
}

function compareValues(a: Exclude<SortValue, null>, b: Exclude<SortValue, null>): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), 'ko');
}

/**
 * 정렬한 새 배열을 돌려준다(받은 배열은 그대로).
 *
 * 기본 정렬이면 서버 순서를 그대로 돌려준다 — 같은 날짜 안의 회차 순서까지 서버가 이미 맞춰 준다.
 * 값이 같은 행은 서버 순서(최신 날짜 먼저)를 지키고, 빈 값은 방향과 무관하게 맨 아래에 둔다.
 */
export function sortRecords(records: PerformanceRecord[], sort: RecordSort): PerformanceRecord[] {
  if (sort.key === DEFAULT_RECORD_SORT.key && sort.dir === DEFAULT_RECORD_SORT.dir) return records;
  const sign = sort.dir === 'asc' ? 1 : -1;
  return records
    .map((r, i) => ({ r, i, v: sortValue(r, sort.key) }))
    .sort((x, y) => {
      if (x.v === null || y.v === null) {
        if (x.v === y.v) return x.i - y.i;
        return x.v === null ? 1 : -1;
      }
      return sign * compareValues(x.v, y.v) || x.i - y.i;
    })
    .map(({ r }) => r);
}
