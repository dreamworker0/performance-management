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

// 2자리 연도를 4자리로 확장 — 기준연도(올해 두 자리) 이하면 20xx, 초과면 19xx.
// 예) 올해 2026 → 26 이하는 2000년대(19→2019, 26→2026), 초과는 1900년대(27→1927, 55→1955).
// 생년월일은 본질적으로 모호하므로 "현재~과거"를 우선 커버하는 관례다.
function expandTwoDigitYear(yy: number): number {
  const pivot = new Date().getFullYear() % 100;
  return yy <= pivot ? 2000 + yy : 1900 + yy;
}

function ymd(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

// 달력에 실제로 있는 날짜인지 — 2월 30일·6월 31일 같은 값을 걸러낸다.
// JS Date는 없는 날짜를 다음 달로 굴려버리므로(2025-02-30 → 3월 2일) 되돌려 비교한다.
function isRealDate(year: number, month: number, day: number): boolean {
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day
  );
}

// 달력에 있는 날짜면 YYYY-MM-DD로, 없으면 null.
function ymdIfReal(year: number, month: number, day: number): string | null {
  return isRealDate(year, month, day) ? ymd(year, month, day) : null;
}

// xlsx 셀 값을 YYYY-MM-DD 문자열로 정규화.
// Date 객체(cellDates), Excel serial number, 다양한 한국식·서양식 문자열을 모두 처리.
export function parseBirthDate(v: unknown): string | null {
  if (v == null || v === '') return null;
  // SheetJS(cellDates:true)는 날짜 셀을 "로컬 자정" Date로 만든다(UTC 자정이 아님).
  // 따라서 로컬 게터로 읽어야 사용자가 입력한 달력 날짜가 그대로 나온다.
  // getUTC*를 쓰면 KST(+9)에서 하루 전날로 밀린다.
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return null;
    return ymd(v.getFullYear(), v.getMonth() + 1, v.getDate());
  }
  // Excel serial number (1899-12-30 = 0, 1970-01-01 = 25569)
  // epoch 기반 계산이라 이 경로는 UTC 게터가 맞다.
  if (typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 2958466) {
    const ms = (v - 25569) * 86400000;
    const date = new Date(ms);
    if (!Number.isNaN(date.getTime())) {
      return ymd(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
    }
  }
  const s = String(v).trim();
  if (!s) return null;
  // YYYYMMDD (8자리 숫자)
  if (/^\d{8}$/.test(s)) {
    return ymdIfReal(
      parseInt(s.slice(0, 4), 10),
      parseInt(s.slice(4, 6), 10),
      parseInt(s.slice(6, 8), 10),
    );
  }
  // 한국식·점·슬래시·하이픈·공백 통일
  const cleaned = s
    .replace(/년/g, '-')
    .replace(/월/g, '-')
    .replace(/일/g, '')
    .replace(/[./]/g, '-')
    .replace(/\s+/g, '');
  // YYYY-M-D (연도 4자리)
  const m = cleaned.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) {
    const month = parseInt(m[2]!, 10);
    const day = parseInt(m[3]!, 10);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return ymdIfReal(parseInt(m[1]!, 10), month, day);
    }
  }
  // M-D-YYYY / D-M-YYYY (연도 4자리 마지막)
  const m2 = cleaned.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (m2) {
    const a = parseInt(m2[1]!, 10);
    const b = parseInt(m2[2]!, 10);
    const isMonthFirst = a >= 1 && a <= 12;
    const month = isMonthFirst ? a : b;
    const day = isMonthFirst ? b : a;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return ymdIfReal(parseInt(m2[3]!, 10), month, day);
    }
  }
  // 세 자리수 모두 1~2자리 → 2자리 연도로 간주.
  // 한국식 YY-MM-DD를 우선 시도하고, 안 되면 서양식 M-D-YY / D-M-YY로 해석.
  const m3 = cleaned.match(/^(\d{1,2})-(\d{1,2})-(\d{1,2})$/);
  if (m3) {
    const a = parseInt(m3[1]!, 10);
    const b = parseInt(m3[2]!, 10);
    const c = parseInt(m3[3]!, 10);
    // YY-MM-DD: 첫 그룹이 연도 (월·일이 유효할 때)
    if (b >= 1 && b <= 12 && c >= 1 && c <= 31) {
      const korean = ymdIfReal(expandTwoDigitYear(a), b, c);
      if (korean) return korean;
    }
    // M-D-YY / D-M-YY: 마지막 그룹이 연도
    const isMonthFirst = a >= 1 && a <= 12;
    const month = isMonthFirst ? a : b;
    const day = isMonthFirst ? b : a;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return ymdIfReal(expandTwoDigitYear(c), month, day);
    }
  }
  return null;
}

// 엑셀 내부 중복 그룹에서 대표 행의 빈 필드를 다른 행 값으로 채운다.
// 빈 값 정의: null/undefined/''.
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

// ── 업로드 전 행 검사 ─────────────────────────────────────────────
// 두 가지를 본다: 서버 스키마 상한, 그리고 신규 등록 행의 생년월일.
//
// 상한 — api/src/routes/clients.ts의 BulkRowSchema와 같은 값. 한 행이라도 어기면
// 서버는 요청 전체를 400으로 되돌리므로(= 파일 전체가 등록되지 않는다),
// 업로드 전에 프론트에서 걸러 어느 행·어느 칸이 문제인지 알려준다.
// 값을 잘라 보내지는 않는다 — 이름·주소가 잘린 이용자가 등록되면 더 나쁘다.
const BULK_TEXT_LIMITS: Array<{ field: keyof BulkClientRow; label: string; max: number }> = [
  { field: 'name', label: '이름', max: 50 },
  { field: 'clientId', label: '고유번호', max: 40 },
  { field: 'clientNumber', label: '이용자번호', max: 20 },
  { field: 'phone', label: '연락처', max: 20 },
  { field: 'address', label: '주소', max: 200 },
  { field: 'adminDistrictName', label: '행정동', max: 50 },
  { field: 'incomeBracketName', label: '소득구분', max: 50 },
  { field: 'note', label: '메모', max: 500 },
];

/** 올릴 수 없는 첫 이유의 문구. 문제가 없으면 null. */
export function findBulkRowIssue(row: BulkClientRow): string | null {
  for (const { field, label, max } of BULK_TEXT_LIMITS) {
    const v = row[field];
    if (typeof v !== 'string') continue;
    if (v.length > max) return `${label}이 너무 깁니다 (${max}자 이하, 현재 ${v.length}자)`;
  }

  // 신규 등록 행은 생년월일이 있어야 한다. 이름만 있는 행은 서버 중복 판정에서 아예
  // 빠지므로(api/src/lib/clientMatch.ts의 hasMatchableContent) 미리보기에 경고 없이
  // "신규"로 떠서 같은 사람이 또 등록된다 — 화면 등록에서 막은 것과 같은 구멍이다.
  //
  // 고유번호(clientId) 열이 있는 행은 예외다. "현재 데이터 포함" 템플릿으로 기존 이용자를
  // 고치는 흐름이고, 생년월일 없이 등록된 이용자가 이미 많다 — 그 사람들의 주소·메모를
  // 엑셀로 고치는 길까지 막으면 안 된다(상세 화면 편집과 같은 기준).
  if (!row.clientId && !row.birthDate) return '생년월일이 없습니다 (신규 등록에는 필수)';

  return null;
}
