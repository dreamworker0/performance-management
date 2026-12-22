/**
 * 의견 답변의 푸시 미리보기·이메일 본문 — 운영자 답변은 마크다운(서식 단추로 넣은 기호)이다.
 *
 * - 푸시는 서식을 못 그리므로 기호를 걷어낸 글자로, 80자에서 자른다.
 * - 이메일은 shared/miniMarkdown 규칙으로 HTML이 되고 글자는 전부 이스케이프된다.
 * - 인앱 알림에는 원문 마크다운이 그대로 저장되고 알림함(MarkdownText)이 그린다.
 */
import { describe, it, expect } from 'vitest';
import {
  REPLY_PUSH_PREVIEW_MAX,
  buildReplyPushPreview,
  buildReplyEmailHtml,
} from '../services/feedbackService.js';

describe('buildReplyPushPreview — 푸시 미리보기는 평문', () => {
  it('마크다운 기호를 걷어내고 줄바꿈은 공백으로 잇는다', () => {
    const reply = ['## 안내', '**반영했습니다.** [사용 설명서](https://a.kr/manual)를 보세요.', '- 첫째', '- 둘째'].join('\n');
    expect(buildReplyPushPreview(reply)).toBe('안내 반영했습니다. 사용 설명서를 보세요. • 첫째 • 둘째');
  });

  it('기호를 걷은 뒤 80자에서 자르고 말줄임표를 붙인다', () => {
    const preview = buildReplyPushPreview(`**${'가'.repeat(100)}**`);
    expect(preview).toBe('가'.repeat(REPLY_PUSH_PREVIEW_MAX) + '...');
    expect(preview).not.toContain('*');
  });

  it('짧은 답변은 자르지 않는다', () => {
    expect(buildReplyPushPreview('감사합니다')).toBe('감사합니다');
  });
});

describe('buildReplyEmailHtml — 이메일 본문', () => {
  it('답변 서식을 HTML로 그린다', () => {
    const html = buildReplyEmailHtml('홍길동', ['**중요**', '1. 첫째', '2. 둘째', '', '[안내](https://a.kr)'].join('\n'));
    expect(html).toContain('<strong>중요</strong>');
    expect(html).toContain('<ol');
    expect(html).toContain('<a href="https://a.kr"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).not.toContain('**');
  });

  it('답변과 이름 속 HTML은 이스케이프한다', () => {
    const html = buildReplyEmailHtml('<b>홍</b>', '<script>alert(1)</script> [x](javascript:alert(1))');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('&lt;b&gt;홍&lt;/b&gt;');
    expect(html).not.toContain('href="javascript:');
  });

  it('이름이 없으면 "사용자"로 부른다', () => {
    expect(buildReplyEmailHtml(null, '답변')).toContain('<strong>사용자</strong>님');
  });
});
