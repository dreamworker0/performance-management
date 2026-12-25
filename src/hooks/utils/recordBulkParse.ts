// 실적 일괄 업로드 — 엑셀 셀 파싱·검증 유틸.
// 컴포넌트(RecordBulkUploadModal)에서 분리해 단위 테스트와 재사용을 쉽게 한다.
// clientBulkParse.ts와 동일한 취지: 순수 함수만 모아 테스트 가능하게 한다.

import { parseBirthDate } from './clientBulkParse';

export type UploadType = 'INDIVIDUAL' | 'AGGREGATE' | 'PARTNER';

export interface ParsedRow {
  rowIndex: number;
  rawPath: string;
  categoryId: string | null;
  date: string;
  session: number;
  // INDIVIDUAL
  clientNumber?: string;
  clientName?: string;
  clientBirthDate?: string;
  isPaid?: boolean | null;
  // AGGREGATE
  freeMale?: number;
  freeFemale?: number;
  paidMale?: number;
  paidFemale?: number;
  freeUnknown?: number;
  paidUnknown?: number;
  // PARTNER
  partnerName?: string;
  headCount?: number;
  // 공통
  note: string;
  error: string | null;
}

// 다양한 날짜 표기를 YYYY-MM-DD로 정규화.
// 이용자 업로드(parseBirthDate)와 같은 관대한 규칙을 재사용한다:
// 하이픈/점/슬래시 구분자, 한 자리 월·일, 한글 표기, 8자리 숫자, 2자리 연도(기준연도 자동판정).
// 알 수 없는 형식은 원본을 그대로 돌려주고, 최종 검증은 parseRow가 담당한다.
export function normalizeDate(raw: string): string {
  const v = raw.trim();
  if (!v) return '';
  return parseBirthDate(v) ?? v;
}

// 엑셀 날짜 셀 한 칸을 YYYY-MM-DD로 읽는다.
// display = sheet_to_json({ raw: false })가 준 "표시 문자열", raw = { raw: true }가 준 원본 값.
//
// raw를 먼저 보는 이유: 표시 문자열은 셀 서식을 그대로 따라간다. 엑셀 기본 날짜 서식(코드 14)이면
// SheetJS가 "1/2/26"으로 찍는데, 두 자리 연도라 2026-01-02가 2001-02-26으로 뒤집혀 읽혔다
// (연도 우선 YY-MM-DD 해석이 먼저 성립해버린다). raw 쪽은 Date 객체나 Excel serial이라 모호함이 없다.
// 이용자 일괄 업로드(useClientBulkUpload)가 생년월일에 쓰는 것과 같은 방식이다.
export function readDateCell(display: unknown, raw?: unknown): string {
  if (raw instanceof Date || typeof raw === 'number') {
    const fromRaw = parseBirthDate(raw);
    if (fromRaw) return fromRaw;
  }
  return normalizeDate(String(display ?? ''));
}

// 셀 값을 0 이상 정수로. 콤마 제거·소수점 버림, 비수치/공란은 fallback.
export function toInt(raw: unknown, fallback = 0): number {
  if (raw === '' || raw == null) return fallback;
  const n = Number(String(raw).trim().replace(/,/g, ''));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.floor(n));
}

// "유료"/"무료"/"O"/"X"/공란 등을 boolean|null로 정규화.
export function normalizePaid(raw: unknown): boolean | null {
  const v = String(raw ?? '').trim().toLowerCase();
  if (!v) return null;
  if (['유료', 'paid', 'true', 'o', 'y', 'yes', '1'].includes(v)) return true;
  if (['무료', 'free', 'false', 'x', 'n', 'no', '0'].includes(v)) return false;
  return null;
}

// 엑셀 한 행을 유형별로 파싱·검증해 ParsedRow로 만든다.
// nameToCategoryId: 세부사업명(leaf name) → categoryId 매핑(컴포넌트가 사업 트리에서 구성해 넘긴다).
// rRaw: 같은 행을 sheet_to_json({ raw: true })로 한 번 더 읽은 값(선택).
// 날짜 칸은 서식 때문에 표시 문자열이 모호할 수 있어 raw 쪽을 우선한다(readDateCell 참고).
export function parseRow(
  type: UploadType,
  rowIndex: number,
  r: Record<string, unknown>,
  nameToCategoryId: Map<string, string>,
  rRaw?: Record<string, unknown>,
): ParsedRow {
  const rawName = String(r['세부사업명'] ?? '').trim();
  const date = readDateCell(r['날짜'], rRaw?.['날짜']);
  const session = Math.max(1, toInt(r['회차'], 1));
  // 머리글은 '활동'으로 바뀌었지만, 예전에 내려받아 쓰던 파일의 '메모'도 계속 받는다.
  const note = String(r['활동'] ?? r['메모'] ?? '').trim();
  const categoryId = nameToCategoryId.get(rawName) ?? null;

  const base: ParsedRow = {
    rowIndex,
    rawPath: rawName,
    categoryId,
    date,
    session,
    note,
    error: null,
  };

  if (!rawName) { base.error = '세부사업명이 비어 있습니다.'; return base; }
  if (!categoryId) { base.error = `세부사업명을 찾을 수 없습니다: "${rawName}"`; return base; }
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) { base.error = '날짜 형식이 올바르지 않습니다 (YYYY-MM-DD).'; return base; }

  if (type === 'INDIVIDUAL') {
    base.clientNumber = String(r['이용자번호'] ?? '').trim() || undefined;
    base.clientName = String(r['이름'] ?? '').trim() || undefined;
    base.clientBirthDate = readDateCell(r['생년월일'], rRaw?.['생년월일']) || undefined;
    base.isPaid = normalizePaid(r['유료여부']);
    if (!base.clientNumber && !base.clientName) {
      base.error = '이용자번호 또는 이름 중 하나는 필요합니다.';
    }
  } else if (type === 'AGGREGATE') {
    base.freeMale = toInt(r['무료남']);
    base.freeFemale = toInt(r['무료여']);
    base.paidMale = toInt(r['유료남']);
    base.paidFemale = toInt(r['유료여']);
    // 옛 양식에는 이 두 칸이 없다 — 없으면 0이다.
    base.freeUnknown = toInt(r['무료미상']);
    base.paidUnknown = toInt(r['유료미상']);
    const sum = base.freeMale + base.freeFemale + base.paidMale + base.paidFemale
      + base.freeUnknown + base.paidUnknown;
    if (sum === 0 && !note) {
      base.error = '인원 또는 메모는 최소 하나 필요합니다.';
    }
  } else if (type === 'PARTNER') {
    base.partnerName = String(r['단체명'] ?? '').trim() || undefined;
    base.headCount = toInt(r['참여인원']);
    base.isPaid = normalizePaid(r['유료여부']);
    if (!base.partnerName) base.error = '단체명이 비어 있습니다.';
    else if (!base.headCount || base.headCount < 1) base.error = '참여인원은 1명 이상이어야 합니다.';
  }
  return base;
}
