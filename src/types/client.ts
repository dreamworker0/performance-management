import type { AdminDistrict, IncomeBracket } from './master';

export type Gender = 'male' | 'female' | 'other';
export const GENDER_LABEL: Record<Gender, string> = {
  male: '남',
  female: '여',
  other: '기타',
};

export type ClientStatus = 'active' | 'closed';
export const CLIENT_STATUS_LABEL: Record<ClientStatus, string> = {
  active: '활성',
  closed: '종결',
};

export interface ClientListItem {
  id: string;
  clientNumber: string;
  name: string;
  status: ClientStatus;
  closedAt: string | null;
  createdAt: string;
  profile: {
    gender: Gender | null;
    birthDate: string | null;
    phone: string | null;
    adminDistrict?: Pick<AdminDistrict, 'id' | 'name'> | null;
    incomeBracket?: Pick<IncomeBracket, 'id' | 'name'> | null;
  } | null;
}

export interface ClientProfile {
  clientId: string;
  gender: Gender | null;
  birthDate: string | null; // ISO date
  phone: string | null;
  address: string | null;
  adminDistrictId: string | null;
  incomeBracketId: string | null;
  note: string | null;
  // 기관별 커스텀 필드 값. key는 Organization.clientExtraFieldsDef의 key와 동일.
  extraValues: Record<string, string | number> | null;
  adminDistrict: Pick<AdminDistrict, 'id' | 'name'> | null;
  incomeBracket: Pick<IncomeBracket, 'id' | 'name'> | null;
}

// 기관 단위 이용자 프로필 커스텀 필드 정의.
export type ClientExtraFieldType = 'text' | 'number' | 'date' | 'select' | 'textarea';

export interface ClientExtraFieldDef {
  key: string; // 영문/숫자/_ 만, 영문 시작
  label: string;
  type: ClientExtraFieldType;
  options?: string[]; // select일 때 필수
  required?: boolean;
  analyze?: boolean; // 통계에 분포로 표시 (select/number/date 만 허용)
  bucketSize?: number; // number 전용 구간 폭(예: 10 → 0~9,10~19). 없거나 0이면 값 그대로
  dateGranularity?: 'year' | 'month'; // date 전용 묶음 단위. 기본 'year'
}

export type ClientStatusAction = 'close' | 'reactivate';

export interface ClientStatusChange {
  id: string;
  action: ClientStatusAction;
  reason: string | null;
  createdAt: string;
  user: { id: string; name: string } | null;
}

export interface ClientDetail {
  id: string;
  clientNumber: string;
  name: string;
  status: ClientStatus;
  closedAt: string | null;
  closureReason: string | null;
  createdAt: string;
  updatedAt: string;
  profile: ClientProfile | null;
  statusChanges: ClientStatusChange[];
}

export interface CreateClientInput {
  name: string;
  clientNumber?: string; // 비우면 서버가 8자리 영숫자 자동 생성
}

export interface ProfileUpdateInput {
  gender?: Gender | null;
  birthDate?: string | null;
  phone?: string | null;
  address?: string | null;
  adminDistrictId?: string | null;
  // 행정동 이름 직접 지정 (서버가 마스터에서 찾거나 자동 생성). adminDistrictId보다 우선.
  adminDistrictName?: string | null;
  incomeBracketId?: string | null;
  note?: string | null;
  // null로 보내면 전체 비움. 빈 객체도 동일하게 처리(서버에서 정규화 후 비면 null 저장).
  extraValues?: Record<string, string | number | null> | null;
}

// 만 나이 계산
export function computeAge(birthDate: string | null | undefined, refDate = new Date()): number | null {
  if (!birthDate) return null;
  const bd = new Date(birthDate);
  if (Number.isNaN(bd.getTime())) return null;
  let age = refDate.getFullYear() - bd.getFullYear();
  const m = refDate.getMonth() - bd.getMonth();
  if (m < 0 || (m === 0 && refDate.getDate() < bd.getDate())) age--;
  return age;
}

// 생년월일 입력 자동 포맷 — 숫자만 입력하면 YYYY-MM-DD로 나눠준다.
// 예: "19620921" → "1962-09-21", "196209" → "1962-09"
export function formatBirthDate(value: string): string {
  const nums = value.replace(/[^0-9]/g, '').slice(0, 8);
  if (nums.length <= 4) return nums;
  if (nums.length <= 6) return `${nums.slice(0, 4)}-${nums.slice(4)}`;
  return `${nums.slice(0, 4)}-${nums.slice(4, 6)}-${nums.slice(6)}`;
}

/** 서버(api)가 받는 생년월일 형식. Prisma @db.Date 컬럼이라 YYYY-MM-DD 만 받는다. */
export const BIRTH_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** 사람의 생년월일일 수 있는 하한. 이 아래는 연도 오타(1062, 0921)로 본다. */
const BIRTH_DATE_MIN_YEAR = 1900;

/**
 * 달력에 실제로 있는 날짜인가 — "1999-99-99"·"2026-02-30"을 걸러낸다.
 *
 * 모양만 보던 정규식으로는 이 값들이 통과해 서버까지 올라갔다. 월·일이 00이면
 * new Date()가 Invalid Date를 만들어 Prisma가 던지고(운영 500, 2026-09-09 Sentry),
 * 2월 30일은 더 조용하다 — 다음 달로 굴러가 3월 2일로 저장된다. 굴러간 값을
 * 되돌려 비교해 둘 다 막는다. (엑셀 업로드 경로에도 같은 판정이 있다 —
 * hooks/utils/clientBulkParse.ts, 서버는 api/src/lib/clientMatch.ts)
 */
function isRealCalendarDate(value: string): boolean {
  const [y, m, d] = value.split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  // Date.UTC는 0~99를 1900년대로 읽는다("0021" → 1921). 연도를 다시 못 박지 않으면
  // 연도 오타가 "달력에 없는 날짜"로 잘못 분류돼 사유가 엉뚱해진다.
  if (y < 100) dt.setUTCFullYear(y);
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** 오늘 날짜(로컬)를 YYYY-MM-DD로. 문자열 비교로 미래 여부를 가린다. */
function todayISO(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/**
 * 저장 전 생년월일 검증 — 막아야 하면 사용자에게 보일 문구를, 통과하면 null을 돌려준다.
 *
 * 왜 이 한 칸이 까다로운가: 중복 확인이 **이름+생년월일**로만 걸린다. 비어 있으면 경고
 * 하나 없이 같은 사람이 한 번 더 등록되고, 실제로 그렇게 중복이 쌓였다(2026-09-08 현장 제보).
 *
 * - `required`(신규 등록·일괄 등록): 반드시 있어야 한다.
 * - `previous`(기존 이용자 편집): 채워져 있던 값을 지우지 못한다. 반대로 **원래 비어 있던**
 *   이용자는 그대로 저장할 수 있다 — 그렇게 등록된 이용자가 이미 많아서, 메모 한 줄
 *   고치려는 사람까지 막으면 안 된다.
 * - 8자리를 다 받는다. 연도만 적힌 값은 서버 형식 검증에서 떨어지는데, 신규 등록에서는
 *   이용자가 이미 만들어진 뒤라 "프로필 저장에 실패했습니다"만 남고 생년월일 없는
 *   이용자가 그대로 생긴다 — 막으려던 상황이 그대로 만들어진다.
 * - 달력에 있는 날짜여야 한다. 8자리 마스크는 "0000-00-00"·"1999-99-99"도 그대로 받고,
 *   그 값이 서버에서 Invalid Date가 되어 500으로 떨어졌다(2026-09-09 운영 Sentry).
 *   중복 확인이 그 500으로 조용히 실패하면 이용자는 다시 중복으로 등록된다.
 */
export function birthDateError(
    value: string | null | undefined,
    opts: { required?: boolean; previous?: string | null } = {},
): string | null {
    const next = (value ?? '').trim();
    if (!next) {
        if (opts.required) return '생년월일을 입력해주세요.';
        if ((opts.previous ?? '').trim()) return '생년월일은 비울 수 없습니다. 동명이인을 가려내는 기준입니다.';
        return null;
    }
    if (!BIRTH_DATE_PATTERN.test(next)) return '생년월일 8자리를 모두 입력해주세요. (예: 19620921)';
    if (!isRealCalendarDate(next)) return '달력에 없는 날짜입니다. 생년월일을 다시 확인해주세요.';
    // 범위(1900년~오늘)는 **값을 바꿀 때만** 본다. 이 하한은 2026-09-09에 생긴 규칙이라
    // 그 전에 들어간 값으로 편집 자체가 막히면, 메모 한 줄 고치려는 사람이 갇힌다.
    const unchanged = next === (opts.previous ?? '').trim().slice(0, 10);
    if (!unchanged && (Number(next.slice(0, 4)) < BIRTH_DATE_MIN_YEAR || next > todayISO())) {
      return `생년월일을 다시 확인해주세요. ${BIRTH_DATE_MIN_YEAR}년부터 오늘까지만 입력할 수 있습니다.`;
    }
    return null;
}

// 성별·나이대에 맞는 이용자 아이콘(이모지)을 고른다.
// 성별·생년월일이 모두 없으면 null → 호출부에서 이름 첫 글자로 대체.
export function clientEmoji(
  gender: Gender | null | undefined,
  birthDate: string | null | undefined,
): string | null {
  const age = computeAge(birthDate);
  if (!gender && age === null) return null;

  // 나이대: 어르신(65세+) / 성인(20세+) / 미성년(그 외). 나이를 모르면 성인으로 본다.
  const bracket = age === null ? 'adult' : age >= 65 ? 'senior' : age >= 20 ? 'adult' : 'minor';
  const g: 'male' | 'female' | 'other' = gender ?? 'other';

  const table: Record<typeof bracket, Record<'male' | 'female' | 'other', string>> = {
    senior: { male: '👴', female: '👵', other: '🧓' },
    adult: { male: '👨', female: '👩', other: '🧑' },
    minor: { male: '👦', female: '👧', other: '🧒' },
  };
  return table[bracket][g];
}
