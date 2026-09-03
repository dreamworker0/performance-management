/**
 * HTML 특수문자 이스케이프 — 이메일 본문에 사용자 입력을 넣기 전 저장형 XSS 방지.
 *
 * 기관명·신청자명·거부 사유는 신청자가 자유롭게 입력하는 값이라 그대로 보간하면
 * 수신자 메일 클라이언트에서 임의 마크업이 렌더된다. 메일 템플릿에 들어가는
 * 사용자 입력은 예외 없이 이 함수를 통과시킨다.
 *
 * api/src/lib/escapeHtml.ts와 같은 구현이다. functions와 api는 별도 패키지라
 * 코드를 공유할 수 없어 포팅했다(pagePermissions와 같은 사정).
 */
export function escapeHtml(value: unknown): string {
    if (value === null || value === undefined) return "";
    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}
