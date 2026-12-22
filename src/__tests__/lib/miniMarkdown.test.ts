import { describe, it, expect } from 'vitest';
import { parseMarkdown, parseInline, markdownToPlainText, isSafeHref } from '@/lib/miniMarkdown';
import { renderMarkdownEmailHtml } from '../../../shared/miniMarkdown';

/**
 * 의견 질문·답변용 작은 마크다운 해석기(shared/miniMarkdown.ts).
 * 운영자 화면·알림함·이메일·푸시가 모두 이 해석을 쓰므로 규칙을 여기서 고정한다.
 */
describe('parseInline', () => {
    // 서식 단추로 굵게 + 기울임을 함께 걸면 ***글자***가 된다. 예전에는 '*글자'가 굵게, 끝 별표가 글자로 남았다.
    it('***굵은 기울임***을 굵게 안의 기울임으로 읽는다', () => {
        expect(parseInline('***둘다*** 끝')).toEqual([
            { type: 'strong', children: [{ type: 'em', children: [{ type: 'text', text: '둘다' }] }] },
            { type: 'text', text: ' 끝' },
        ]);
        expect(markdownToPlainText('***둘다***')).toBe('둘다');
    });

    // 정규식을 매번 남은 글 처음부터 돌리던 때는 닫히지 않은 기호가 많은 긴 줄에서 시간이 길이의 제곱으로 늘었다
    // (한 줄 2만 자에 1초 넘게). 답변·질문은 길이 제한이 없고 운영자 브라우저에서 해석된다.
    it('기호가 잔뜩 섞인 긴 글(한 줄 6만 자)도 금방 읽는다', () => {
        const N = 60000;
        const inputs = ['**a** '.repeat(N / 6), '**a '.repeat(N / 4), '`a '.repeat(N / 3), '[a '.repeat(N / 3), 'x *a '.repeat(N / 5)];
        const t = performance.now();
        for (const s of inputs) parseMarkdown(s);
        // 예전 방식이면 수십 초 — 느린 CI 기계에서도 넉넉한 상한
        expect(performance.now() - t).toBeLessThan(3000);
    });

    it('굵게·기울임·코드·링크를 읽는다', () => {
        expect(parseInline('**굵게** *기울임* `코드` [안내](https://a.kr)')).toEqual([
            { type: 'strong', children: [{ type: 'text', text: '굵게' }] },
            { type: 'text', text: ' ' },
            { type: 'em', children: [{ type: 'text', text: '기울임' }] },
            { type: 'text', text: ' ' },
            { type: 'code', text: '코드' },
            { type: 'text', text: ' ' },
            { type: 'link', href: 'https://a.kr', children: [{ type: 'text', text: '안내' }] },
        ]);
    });

    it('맨 주소를 링크로 만들고 끝의 문장부호는 뺀다', () => {
        expect(parseInline('주소는 https://a.kr/x. 입니다')).toEqual([
            { type: 'text', text: '주소는 ' },
            { type: 'link', href: 'https://a.kr/x', children: [{ type: 'text', text: 'https://a.kr/x' }] },
            { type: 'text', text: '. 입니다' },
        ]);
    });

    it('mailto: 링크는 허용한다', () => {
        expect(parseInline('[메일](mailto:a@b.kr)')).toEqual([
            { type: 'link', href: 'mailto:a@b.kr', children: [{ type: 'text', text: '메일' }] },
        ]);
    });

    it('javascript:·data: 주소는 링크로 만들지 않고 글자로 둔다', () => {
        for (const src of ['[누르기](javascript:alert(1))', '[그림](data:text/html,x)', '[파일](file:///c:/x)']) {
            const nodes = parseInline(src);
            expect(nodes.some(n => n.type === 'link')).toBe(false);
        }
        const nodes = parseInline('[누르기](javascript:alert(1))');
        expect(nodes.map(n => (n.type === 'text' ? n.text : '')).join('')).toContain('javascript:alert');
    });

    it('짝이 없는 별표·공백 붙은 별표는 글자 그대로', () => {
        expect(parseInline('2 * 3 = 6, **미완')).toEqual([{ type: 'text', text: '2 * 3 = 6, **미완' }]);
    });

    it('코드 안의 기호는 해석하지 않는다', () => {
        expect(parseInline('`**그대로**`')).toEqual([{ type: 'code', text: '**그대로**' }]);
    });

    it('링크 글자 안에서는 링크를 다시 만들지 않는다 — 보이는 주소와 가는 주소가 다른 위장 링크 방지', () => {
        expect(parseInline('[https://a.kr](https://b.kr)')).toEqual([
            { type: 'link', href: 'https://b.kr', children: [{ type: 'text', text: 'https://a.kr' }] },
        ]);
        // 굵게처럼 링크가 아닌 서식은 링크 글자 안에서도 산다 — 그 안의 주소도 링크가 되지 않는다
        expect(parseInline('[**https://a.kr** 안내](https://b.kr)')).toEqual([
            {
                type: 'link',
                href: 'https://b.kr',
                children: [
                    { type: 'strong', children: [{ type: 'text', text: 'https://a.kr' }] },
                    { type: 'text', text: ' 안내' },
                ],
            },
        ]);
    });

    it('굵게 안의 링크도 읽는다', () => {
        expect(parseInline('**https://a.kr 참고**')).toEqual([
            {
                type: 'strong',
                children: [
                    { type: 'link', href: 'https://a.kr', children: [{ type: 'text', text: 'https://a.kr' }] },
                    { type: 'text', text: ' 참고' },
                ],
            },
        ]);
    });
});

describe('isSafeHref', () => {
    it('http·https·mailto만 허용한다', () => {
        expect(isSafeHref('https://a.kr')).toBe(true);
        expect(isSafeHref('HTTP://a.kr')).toBe(true);
        expect(isSafeHref('mailto:a@b.kr')).toBe(true);
        expect(isSafeHref('javascript:alert(1)')).toBe(false);
        expect(isSafeHref(' JavaScript:alert(1)')).toBe(false);
        expect(isSafeHref('//evil.kr')).toBe(false);
        expect(isSafeHref('/관리자')).toBe(false);
    });
});

describe('parseMarkdown', () => {
    it('문단 안의 줄바꿈을 살린다 — 지금까지 답변이 줄바꿈 그대로 보였다', () => {
        expect(parseMarkdown(['첫 줄', '둘째 줄', '', '새 문단'].join('\n'))).toEqual([
            { type: 'paragraph', lines: [[{ type: 'text', text: '첫 줄' }], [{ type: 'text', text: '둘째 줄' }]] },
            { type: 'paragraph', lines: [[{ type: 'text', text: '새 문단' }]] },
        ]);
    });

    it('제목 1~3단계를 읽고, #### 는 제목이 아니다', () => {
        const blocks = parseMarkdown(['# 하나', '## 둘', '### 셋', '#### 넷'].join('\n'));
        expect(blocks.slice(0, 3).map(b => (b.type === 'heading' ? b.level : 0))).toEqual([1, 2, 3]);
        expect(blocks[3].type).toBe('paragraph');
    });

    it('제목·목록·번호 목록·인용·구분선을 읽는다', () => {
        const blocks = parseMarkdown(['# 안내', '- 하나', '* 둘', '', '3. 셋', '4) 넷', '> 인용', '---'].join('\n'));
        expect(blocks.map(b => b.type)).toEqual(['heading', 'list', 'list', 'quote', 'hr']);
        expect(blocks[1]).toMatchObject({ ordered: false, items: [[{ text: '하나' }], [{ text: '둘' }]] });
        expect(blocks[2]).toMatchObject({ ordered: true, start: 3 });
    });

    it('연속한 목록 줄은 한 목록, 빈 줄 사이의 줄은 별도 목록', () => {
        const blocks = parseMarkdown(['- 가', '- 나', '', '- 다'].join('\n'));
        expect(blocks).toHaveLength(2);
        expect(blocks[0]).toMatchObject({ type: 'list', items: [[{ text: '가' }], [{ text: '나' }]] });
    });

    it('여러 줄 인용은 한 덩어리', () => {
        expect(parseMarkdown('> 가\n> 나')).toEqual([
            { type: 'quote', lines: [[{ type: 'text', text: '가' }], [{ type: 'text', text: '나' }]] },
        ]);
    });

    it('줄 앞 굵게(**)는 목록이 아니다', () => {
        expect(parseMarkdown('**중요** 내용')[0].type).toBe('paragraph');
    });

    it('HTML 태그는 해석하지 않고 글자로 남긴다', () => {
        expect(parseMarkdown('<script>alert(1)</script>')).toEqual([
            { type: 'paragraph', lines: [[{ type: 'text', text: '<script>alert(1)</script>' }]] },
        ]);
    });

    it('표·이미지 문법은 지원하지 않는다 — 글자 그대로', () => {
        expect(parseMarkdown('| a | b |')[0]).toEqual({ type: 'paragraph', lines: [[{ type: 'text', text: '| a | b |' }]] });
        // 이미지는 앞의 느낌표가 글자로 남고 뒤는 링크로 읽힌다 — <img>는 어디서도 만들지 않는다
        const img = parseMarkdown('![그림](https://a.kr/x.png)')[0];
        expect(img.type).toBe('paragraph');
        expect(JSON.stringify(img)).not.toContain('image');
    });

    it('윈도우 줄바꿈(CRLF)도 같은 결과', () => {
        expect(parseMarkdown('가\r\n나')).toEqual(parseMarkdown('가\n나'));
    });

    it('빈 글·빈 줄만 있는 글은 빈 목록', () => {
        expect(parseMarkdown('')).toEqual([]);
        expect(parseMarkdown('\n\n  \n')).toEqual([]);
    });
});

describe('markdownToPlainText', () => {
    it('기호를 걷고 목록은 •·번호로 남긴다', () => {
        expect(markdownToPlainText(['# 제목', '**굵게** [안내](https://a.kr)', '- 하나', '1. 첫째'].join('\n')))
            .toBe(['제목', '굵게 안내', '• 하나', '1. 첫째'].join('\n'));
    });

    it('번호 목록은 시작 번호를 지킨다, 구분선은 지운다', () => {
        expect(markdownToPlainText(['3. 셋', '4. 넷', '---', '> 인용'].join('\n'))).toBe(['3. 셋', '4. 넷', '인용'].join('\n'));
    });

    it('맨 주소는 주소 그대로 남는다', () => {
        expect(markdownToPlainText('참고 https://a.kr')).toBe('참고 https://a.kr');
    });
});

describe('renderMarkdownEmailHtml', () => {
    it('서식을 HTML로, 글자는 이스케이프해서 넣는다', () => {
        const html = renderMarkdownEmailHtml(['**<b>굵게</b>**', '- <script>x</script>'].join('\n'));
        expect(html).toContain('<strong>&lt;b&gt;굵게&lt;/b&gt;</strong>');
        expect(html).toContain('&lt;script&gt;x&lt;/script&gt;');
        expect(html).not.toContain('<script>');
        expect(html).toContain('<ul');
    });

    it('링크 주소의 따옴표도 이스케이프하고 새 창 속성을 단다', () => {
        const html = renderMarkdownEmailHtml('[a](https://a.kr/?q="x")');
        expect(html).toContain('href="https://a.kr/?q=&quot;x&quot;"');
        expect(html).toContain('target="_blank" rel="noopener noreferrer"');
    });

    it('위험한 링크는 a 태그가 되지 않는다', () => {
        expect(renderMarkdownEmailHtml('[x](javascript:alert(1))')).not.toContain('<a ');
    });

    it('번호 목록의 시작 번호를 지키고, 문단 줄바꿈은 <br>', () => {
        expect(renderMarkdownEmailHtml('3. 셋')).toContain('<ol start="3"');
        expect(renderMarkdownEmailHtml('가\n나')).toContain('가<br>나');
    });
});
