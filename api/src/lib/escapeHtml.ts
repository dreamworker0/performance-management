/**
 * HTML 특수문자 이스케이프 — 이메일 등 HTML 본문에 사용자 입력을 넣기 전 저장형 XSS 방지.
 * 사용자 프로필 값(authorName)이나 관리자 답변(replyText)을 그대로 보간하면
 * 수신자 메일 클라이언트에서 임의 마크업이 렌더될 수 있으므로 반드시 통과시킨다.
 */
export function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
