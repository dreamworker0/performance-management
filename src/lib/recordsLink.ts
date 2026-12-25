import { parsePastedDate } from './datePaste';

/** 실적 목록을 처음 열 때의 조회 조건. */
export interface RecordsFilter {
  from: string;
  to: string;
  unsetPaidOnly: boolean;
}

/** 그 기간의 유료/무료 미지정 실적만 보는 실적 목록 주소. */
export function unsetPaidRecordsPath(from: string, to: string): string {
  return `/admin/records?${new URLSearchParams({ paid: 'unset', from, to })}`;
}

/** 주소에 적힌 조건을 읽는다. 기간이 온전하지 않으면 null — 화면은 평소 기간으로 연다. */
export function parseRecordsFilter(params: URLSearchParams): RecordsFilter | null {
  const from = parsePastedDate(params.get('from') ?? '');
  const to = parsePastedDate(params.get('to') ?? '');
  if (!from || !to || from > to) return null;
  return { from, to, unsetPaidOnly: params.get('paid') === 'unset' };
}
