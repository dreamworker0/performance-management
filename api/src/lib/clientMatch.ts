// 이용자 중복 탐지용 매칭 유틸
// 일괄 등록 시 (이름 + 생년월일 + 연락처) 조합으로 같은 사람을 식별한다.

// 연락처는 숫자만 추출해서 비교 — "010-1234-5678"과 "01012345678"을 같게 본다.
export function normalizePhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  return digits || null;
}

// 완전 일치 키 — 이름 + 생년월일(YYYY-MM-DD) + 정규화된 전화.
// 비어있는 값은 빈 문자열로 처리되므로, 둘 다 비어있고 이름만 같으면 키가 같아져 동명이인이 묶일 위험이 있다.
// 호출 측에서 `hasMatchableContent`로 한 번 거른 다음 사용해야 안전하다.
export function exactMatchKey(
  name: string,
  birthDate: string | null,
  phone: string | null | undefined,
): string {
  return `${nameKey(name)}|${birthDate ?? ''}|${normalizePhone(phone) ?? ''}`;
}

// 이름 외에 매칭 근거(생년월일 또는 전화) 가 하나라도 있는지.
// 이름만 있는 행은 자동 중복 처리에서 제외한다 — 동명이인 위험이 너무 크기 때문.
export function hasMatchableContent(
  birthDate: string | null,
  phone: string | null | undefined,
): boolean {
  return birthDate !== null || normalizePhone(phone) !== null;
}

/**
 * 이름 비교용 키 — 화면에 같게 보이는 이름은 같은 키가 되게 한다.
 *
 * 2026-09-18 현장 제보: 이름도 생년월일도 같아 보이는 두 사람이 이용자 목록에 나란히
 * 있는데 중복 정리 화면은 "같은 이용자가 없습니다"라고 했다. 한글은 조합형(NFD)과
 * 완성형(NFC)이 눈으로 구분되지 않고, 엑셀에서 들어온 이름에는 사이 공백이나 제로폭
 * 문자가 섞인다. 어느 쪽이든 사람은 같은 이름으로 읽는다.
 *
 * 중복을 **찾는 쪽**(중복 정리)과 **막는 쪽**(신규 등록 경고)이 같은 판정을 써야 한다 —
 * 한쪽만 고치면 이미 쌓인 것은 정리되는데 새로 쌓이는 입구는 열린 채로 남는다.
 *
 * 화면에 적는 이름은 이 키가 아니라 저장된 원본 그대로 쓴다.
 */
export function nameKey(name: string): string {
  return name.normalize('NFC').replace(/[\s\u200B-\u200D\uFEFF]/g, '');
}

// Prisma의 Date 타입을 YYYY-MM-DD 문자열로 변환.
export function birthDateToISO(d: Date | null | undefined): string | null {
  if (!d) return null;
  return d.toISOString().slice(0, 10);
}

// ── 생년월일 파싱 ─────────────────────────────────────────────────
// 2026-09-09 운영 Sentry PERFORMANCE-MANAGEMENT-API-9 / -A (2초 간격 두 건):
//   prisma.client.findMany  where.profile.birthDate: new Date("Invalid Date")
//   prisma.clientProfile.upsert  update.birthDate:   new Date("Invalid Date")
// 형식 검증이 /^\d{4}-\d{2}-\d{2}$/ 하나뿐이라 모양만 맞는 "0000-00-00"이 통과했다.
// 화면 입력칸이 숫자 8자리를 그대로 받으므로 사용자는 얼마든지 만들 수 있는 값이다.
// Invalid Date를 Prisma에 넘기면 쿼리 검증 단계에서 던져 500이 되므로, 여기서 400으로 끊는다.

const BIRTH_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * 생년월일로 쓸 수 없는 이유를 돌려준다(쓸 수 있으면 null).
 * 라우트 zod 스키마와 parseBirthDate가 같은 판정을 쓰도록 한 곳에 둔다.
 *
 * 여기서 보는 것은 **저장될 수 없는 값**뿐이다 — Invalid Date, 그리고 다음 달로 굴러가
 * 다른 날짜로 저장되는 값. "1062년생"처럼 저장은 되지만 사람의 생년월일일 수 없는
 * 값(연도 하한·미래)은 입력 화면에서 막는다(src/types/client.ts의 birthDateError).
 * 서버가 그 범위까지 400으로 끊으면, 하한이 생기기 전에 들어간 값을 가진 이용자는
 * 생년월일을 고치지 않는 한 메모 한 줄도 저장할 수 없게 된다.
 */
export function birthDateIssue(value: string): string | null {
  const m = BIRTH_DATE_PATTERN.exec(value.trim());
  if (!m) return '생년월일은 YYYY-MM-DD 형식이어야 합니다.';

  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);

  // 달력에 실제로 있는 날짜인가. JS Date는 없는 날짜를 다음 달로 굴려버리므로
  // (2026-02-30 → 3월 2일) 되돌려 비교한다. Invalid Date가 아니라 조용히 틀린
  // 날짜로 저장되는 쪽이 더 나쁘다.
  const d = new Date(Date.UTC(year, month - 1, day));
  // Date.UTC는 0~99를 1900년대로 읽는다("0021" → 1921). 연도를 다시 못 박아야
  // 아래 되돌려 비교가 연도 오타를 "없는 날짜"로 잘못 분류하지 않는다.
  if (year < 100) d.setUTCFullYear(year);
  const real =
    d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
  // 0년은 Postgres date에 없다 — 넣으면 저장 단계에서 터지므로 여기서 끊는다.
  if (!real || year < 1) return '달력에 없는 날짜입니다. 생년월일을 다시 확인해주세요.';

  return null;
}

/**
 * 생년월일을 Prisma에 넣을 Date로 바꾼다. 빈 값은 null, 못 쓰는 값은 400.
 * 반환 시각은 기존 `new Date('YYYY-MM-DD')`와 같은 UTC 자정이다(@db.Date 컬럼).
 */
export function parseBirthDate(value: string | Date | null | undefined): Date | null {
  if (value === null || value === undefined) return null;

  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw Object.assign(new Error('생년월일이 올바르지 않습니다.'), { status: 400 });
    }
    return value;
  }

  const trimmed = value.trim();
  if (!trimmed) return null;

  const issue = birthDateIssue(trimmed);
  if (issue) throw Object.assign(new Error(issue), { status: 400 });

  return new Date(`${trimmed}T00:00:00.000Z`);
}

/**
 * 동명이인 구분 글자를 뗀 이름 키 — '홍길동A'·'홍길동 B'·'홍길동(2)' → '홍길동'.
 *
 * 현장에서는 이름이 같은 이용자를 끝에 A·B·숫자를 붙여 나눠 등록한다. 실적 엑셀에는 그 끝글자가
 * 빠지거나 다르게 적혀 오므로, 일괄 등록 화면이 "같은 사람인가요?"를 묻는 후보를 이 키로 모은다.
 * 사람을 자동으로 고르는 데는 쓰지 않는다 — 후보를 보여 주는 데만 쓴다.
 *
 * 한글 뒤에 붙은 영문·숫자 1~3자(구분 기호·괄호 허용)만 뗀다. 외국인 이름처럼 한글로 끝나지
 * 않는 이름이나, 떼고 나면 한 글자만 남는 이름은 그대로 둔다.
 */
const DISAMBIGUATION_SUFFIX = /^(.*[가-힣])[-_.(]?[A-Za-z0-9]{1,3}\)?$/;

export function baseNameKey(name: string): string {
  const key = nameKey(name.normalize('NFKC'));
  const m = DISAMBIGUATION_SUFFIX.exec(key);
  if (!m || m[1]!.length < 2) return key;
  return m[1]!;
}
