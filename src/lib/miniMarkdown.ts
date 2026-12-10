// 작은 마크다운 해석기 (프론트엔드) — 정본 shared/miniMarkdown.ts에서 재-export.
// 의견 질문·답변을 운영자 화면·알림함(여기)과 푸시·이메일(api/src/lib/miniMarkdown.ts, sync 사본)이
// 같은 규칙으로 해석한다.
export { parseMarkdown, parseInline, markdownToPlainText, isSafeHref } from '../../shared/miniMarkdown';
export type { MdBlock, MdInline } from '../../shared/miniMarkdown';
