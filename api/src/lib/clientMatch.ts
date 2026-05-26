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
  return `${name.trim()}|${birthDate ?? ''}|${normalizePhone(phone) ?? ''}`;
}

// 이름 외에 매칭 근거(생년월일 또는 전화) 가 하나라도 있는지.
// 이름만 있는 행은 자동 중복 처리에서 제외한다 — 동명이인 위험이 너무 크기 때문.
export function hasMatchableContent(
  birthDate: string | null,
  phone: string | null | undefined,
): boolean {
  return birthDate !== null || normalizePhone(phone) !== null;
}

// Prisma의 Date 타입을 YYYY-MM-DD 문자열로 변환.
export function birthDateToISO(d: Date | null | undefined): string | null {
  if (!d) return null;
  return d.toISOString().slice(0, 10);
}
