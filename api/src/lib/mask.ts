/**
 * 마스킹 유틸 — 로그의 이메일(maskEmail)과 응답의 이용자 연락처(maskPhone).
 *
 * 이메일 원문을 Cloud Logging에 남기면 로그 열람 권한이 곧 연락처 열람 권한이 된다.
 * 감사·진단에 필요한 식별은 uid·organizationId가 담당하고, 사람이 읽을 단서만 남긴다.
 *
 * functions/src/verifyHelpers.ts의 maskEmail과 같은 규칙이다 — 별도 패키지라
 * 코드를 공유할 수 없어 규칙만 맞춘다.
 */
export function maskEmail(email: string | null | undefined): string {
  if (!email || !email.includes('@')) return '알 수 없음';
  const [local, domain] = email.split('@');
  if (!local || !domain) return '알 수 없음';
  if (local.length <= 2) return `${local}***@${domain}`;
  return `${local.slice(0, 2)}***@${domain}`;
}

// ── 이용자 연락처 ─────────────────────────────────────────────────
// 여러 명을 한꺼번에 돌려주는 응답(목록·명단·중복 확인·내보내기)에서는 관리자가 아니면 연락처를
// 가린다(2026-10-17 권한 감사 결정 #24). 동명이인을 가를 수 있게 앞자리와 끝 4자리는 남긴다.
// 한 사람을 여는 상세(GET /clients/:id, 이용자별 통계)는 원문 그대로다 — 연락·수정은 상세에서 한다.

/** 이용자 연락처 원문을 목록에서 볼 수 있는 역할 — 기관 관리자와 슈퍼관리자. */
export function canSeeFullContact(role: string): boolean {
  return role === 'admin' || role === 'superAdmin';
}

/** 마스킹에 쓰는 문자열. 저장 경로는 '*' 가 든 연락처를 거부한다(isMaskedPhone). */
const MASK = '****';

/** 010-1234-5678 → 010-****-5678, 02-123-4567 → 02-****-4567. 숫자가 7자리 미만이면 통째로 가린다. */
export function maskPhone(phone: string | null | undefined): string | null {
  if (phone === null || phone === undefined || phone === '') return phone ?? null;
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 7) return MASK;
  const prefix = digits.startsWith('02') ? '02' : digits.slice(0, 3);
  return `${prefix}-${MASK}-${digits.slice(-4)}`;
}

/** 가려진 연락처인가 — 화면이 목록 값을 그대로 되돌려 보내 원문을 덮어쓰지 않게 막는다. */
export function isMaskedPhone(phone: string | null | undefined): boolean {
  return typeof phone === 'string' && phone.includes('*');
}

/** 행마다 profile.phone 을 역할에 맞게 가린다. 관리자면 그대로 돌려준다. */
export function maskProfilePhones<T extends { profile?: { phone?: string | null } | null }>(
  rows: T[],
  role: string,
): T[] {
  if (canSeeFullContact(role)) return rows;
  return rows.map((row) =>
    row.profile && row.profile.phone !== undefined
      ? { ...row, profile: { ...row.profile, phone: maskPhone(row.profile.phone) } }
      : row,
  );
}
