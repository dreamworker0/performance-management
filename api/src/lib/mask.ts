/**
 * 로그 마스킹 유틸.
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
