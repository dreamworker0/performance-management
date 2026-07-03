import { describe, it, expect } from 'vitest';
import { escapeHtml } from '../lib/escapeHtml.js';

describe('escapeHtml', () => {
  it('HTML 특수문자를 엔티티로 치환한다', () => {
    expect(escapeHtml('<script>alert(1)</script>')).toBe(
      '&lt;script&gt;alert(1)&lt;/script&gt;',
    );
  });

  it('따옴표와 앰퍼샌드를 이스케이프한다', () => {
    expect(escapeHtml(`a & b "c" 'd'`)).toBe('a &amp; b &quot;c&quot; &#39;d&#39;');
  });

  it('null/undefined는 빈 문자열', () => {
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(undefined)).toBe('');
  });

  it('평범한 텍스트는 그대로 둔다', () => {
    expect(escapeHtml('홍길동님 안녕하세요')).toBe('홍길동님 안녕하세요');
  });

  it('& 를 먼저 처리해 이중 이스케이프가 없다', () => {
    expect(escapeHtml('<')).toBe('&lt;');
    expect(escapeHtml('&lt;')).toBe('&amp;lt;');
  });
});
