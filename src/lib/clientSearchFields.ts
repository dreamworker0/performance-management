import { GENDER_LABEL, computeAge, type Gender } from '../types/client';

/**
 * 이용자 검색 결과에 함께 보여줄 항목(기관 설정).
 *
 * 이름·이용자번호는 항상 첫 줄에 고정으로 나오므로 선택 대상이 아니다.
 * 여기서 고르는 값은 둘째 줄에 무엇을 더 붙일지만 정한다.
 */
export type ClientSearchField = 'gender' | 'age' | 'birthDate' | 'phone' | 'district';

/** 화면 표시 순서 — 고른 순서가 아니라 항상 이 순서로 이어 붙인다. */
export const CLIENT_SEARCH_FIELD_ORDER: ClientSearchField[] = [
  'gender',
  'age',
  'birthDate',
  'phone',
  'district',
];

export const CLIENT_SEARCH_FIELD_LABEL: Record<ClientSearchField, string> = {
  gender: '성별',
  age: '나이',
  birthDate: '생년월일',
  phone: '연락처',
  district: '행정동',
};

export const CLIENT_SEARCH_FIELD_EXAMPLE: Record<ClientSearchField, string> = {
  gender: '남',
  age: '만 55세',
  birthDate: '1971-03-09',
  phone: '010-1234-5678',
  district: '방화2동',
};

/** 검색 결과 한 줄이 길어지지 않도록 둔 상한. */
export const CLIENT_SEARCH_FIELD_MAX = 3;

/** 설정 전 기존 화면이 보여주던 조합 — 미설정 기관은 그대로 유지된다. */
export const DEFAULT_CLIENT_SEARCH_FIELDS: ClientSearchField[] = ['gender', 'age', 'phone'];

/** 화면에 상시 노출되면 곤란한 개인정보 — 설정 화면에서 주의를 준다. */
export const PII_CLIENT_SEARCH_FIELDS: ClientSearchField[] = ['phone', 'district'];

function isField(v: unknown): v is ClientSearchField {
  return typeof v === 'string' && (CLIENT_SEARCH_FIELD_ORDER as string[]).includes(v);
}

/**
 * 저장값 정규화 — 모르는 키는 버리고, 중복을 없애고, 표시 순서로 정렬해 상한까지만 남긴다.
 * 미설정(null/undefined)은 기본 조합으로, 빈 배열은 "아무것도 안 보여줌"으로 취급한다.
 */
export function normalizeClientSearchFields(raw: unknown): ClientSearchField[] {
  if (raw == null) return [...DEFAULT_CLIENT_SEARCH_FIELDS];
  if (!Array.isArray(raw)) return [...DEFAULT_CLIENT_SEARCH_FIELDS];
  const picked = new Set(raw.filter(isField));
  return CLIENT_SEARCH_FIELD_ORDER.filter((f) => picked.has(f)).slice(0, CLIENT_SEARCH_FIELD_MAX);
}

/** 포맷터가 필요로 하는 최소 형태 — 목록·검색 결과가 모두 이 모양을 만족한다. */
export interface ClientSearchHintSource {
  profile?: {
    gender?: Gender | null;
    birthDate?: string | null;
    phone?: string | null;
    adminDistrict?: { name: string } | null;
  } | null;
}

function fieldValue(client: ClientSearchHintSource, field: ClientSearchField): string | null {
  const p = client.profile;
  if (!p) return null;
  switch (field) {
    case 'gender':
      return p.gender ? GENDER_LABEL[p.gender] : null;
    case 'age': {
      const age = computeAge(p.birthDate);
      return age === null ? null : `만 ${age}세`;
    }
    case 'birthDate':
      return p.birthDate ? p.birthDate.slice(0, 10) : null;
    case 'phone':
      return p.phone || null;
    case 'district':
      return p.adminDistrict?.name || null;
  }
}

/**
 * 검색 결과 둘째 줄 문구. 고른 항목 중 값이 있는 것만 정해진 순서로 ' · '로 잇는다.
 * 보여줄 값이 하나도 없으면 빈 문자열 — 호출부가 대체 문구를 정한다.
 */
export function formatClientSearchHint(
  client: ClientSearchHintSource,
  fields: ClientSearchField[],
): string {
  return CLIENT_SEARCH_FIELD_ORDER.filter((f) => fields.includes(f))
    .map((f) => fieldValue(client, f))
    .filter((v): v is string => !!v)
    .join(' · ');
}
