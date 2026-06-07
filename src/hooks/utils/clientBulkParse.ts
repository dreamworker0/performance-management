// 이용자 일괄 업로드 — 엑셀 셀 파싱 및 그룹 병합 유틸.
// 컴포넌트에서 분리해 단위 테스트와 재사용을 쉽게 한다.

import type { BulkClientRow } from '../../lib/api/clients';
import type { Gender } from '../../types/client';

// "현재 데이터 포함" 다운로드에만 들어가는 숨은 식별 열의 헤더.
// 이 열(client.id)이 채워진 행은 이름·생년월일·연락처가 바뀌어도 그 이용자로 정확히 매칭된다.
// 다운로드(ClientBulkUploadModal)와 업로드 파서(useClientBulkUpload)가 같은 문자열을 써야 한다.
export const ID_COLUMN_HEADER = '고유번호(수정금지)';

export function parseGender(v: string): Gender | null {
  const t = v.trim();
  if (t === '남' || t === 'male' || t === 'M' || t === '남자') return 'male';
  if (t === '여' || t === 'female' || t === 'F' || t === '여자') return 'female';
  if (t === '기타' || t === 'other') return 'other';
  return null;
}

// xlsx 셀 값을 YYYY-MM-DD 문자열로 정규화.
// Date 객체(cellDates), Excel serial number, 다양한 한국식·서양식 문자열을 모두 처리.
// UTC 메소드 사용 — 셀이 UTC 자정으로 만들어지므로 로컬 시간대로 변환하면 음수 오프셋에서 -1일 발생.
export function parseBirthDate(v: unknown): string | null {
  if (v == null || v === '') return null;
  if (v instanceof Date) {
    const y = v.getUTCFullYear();
    const m = String(v.getUTCMonth() + 1).padStart(2, '0');
    const d = String(v.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  // Excel serial number (1899-12-30 = 0, 1970-01-01 = 25569)
  if (typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 2958466) {
    const ms = (v - 25569) * 86400000;
    const date = new Date(ms);
    if (!Number.isNaN(date.getTime())) {
      const y = date.getUTCFullYear();
      const m = String(date.getUTCMonth() + 1).padStart(2, '0');
      const d = String(date.getUTCDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
  }
  const s = String(v).trim();
  if (!s) return null;
  // YYYYMMDD (8자리 숫자)
  if (/^\d{8}$/.test(s)) {
    return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  }
  // 한국식·점·슬래시·하이픈·공백 통일
  const cleaned = s
    .replace(/년/g, '-')
    .replace(/월/g, '-')
    .replace(/일/g, '')
    .replace(/[./]/g, '-')
    .replace(/\s+/g, '');
  const m = cleaned.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return `${m[1]}-${m[2]!.padStart(2, '0')}-${m[3]!.padStart(2, '0')}`;
  // m/d/yyyy, d/m/yyyy
  const m2 = cleaned.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (m2) {
    const a = parseInt(m2[1]!, 10);
    const b = parseInt(m2[2]!, 10);
    const isMonthFirst = a >= 1 && a <= 12 && !(a > 12);
    const month = isMonthFirst ? a : b;
    const day = isMonthFirst ? b : a;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${m2[3]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  return null;
}

// 엑셀 내부 중복 그룹에서 대표 행의 빈 필드를 다른 행 값으로 채운다.
// 장애유형은 합집합. 빈 값 정의: null/undefined/''.
export function mergeRowsForGroup(
  repIndex: number,
  memberIndexes: number[],
  rows: BulkClientRow[],
): BulkClientRow {
  const rep = rows[repIndex];
  if (!rep) throw new Error('대표 행을 찾을 수 없습니다.');
  const merged: BulkClientRow = { ...rep };
  const isEmpty = (v: unknown) => v === null || v === undefined || v === '';
  const otherIndexes = memberIndexes.filter((i) => i !== repIndex);

  const fields: Array<keyof BulkClientRow> = [
    'clientNumber',
    'gender',
    'birthDate',
    'phone',
    'address',
    'adminDistrictName',
    'incomeBracketName',
    'note',
  ];
  for (const f of fields) {
    if (isEmpty(merged[f])) {
      for (const i of otherIndexes) {
        const v = rows[i]?.[f];
        if (!isEmpty(v)) {
          (merged as unknown as Record<string, unknown>)[f] = v;
          break;
        }
      }
    }
  }
  const disabilitySet = new Set<string>(merged.disabilityTypeNames ?? []);
  for (const i of otherIndexes) {
    for (const d of rows[i]?.disabilityTypeNames ?? []) disabilitySet.add(d);
  }
  merged.disabilityTypeNames = Array.from(disabilitySet);

  // 기관 커스텀 필드: 대표 행 값 우선, 비어있는 key는 다른 행 값으로 채움.
  const mergedExtra: Record<string, string | number | null> = { ...(merged.extraValues ?? {}) };
  for (const i of otherIndexes) {
    const ev = rows[i]?.extraValues;
    if (!ev) continue;
    for (const [k, v] of Object.entries(ev)) {
      if (isEmpty(mergedExtra[k]) && !isEmpty(v)) mergedExtra[k] = v as string | number;
    }
  }
  merged.extraValues = Object.keys(mergedExtra).length > 0 ? mergedExtra : null;
  return merged;
}
