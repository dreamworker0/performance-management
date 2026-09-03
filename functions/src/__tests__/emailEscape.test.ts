/**
 * 메일 본문 HTML 이스케이프와 로그 마스킹.
 *
 * 기관명·신청자명·거부 사유는 신청자가 자유롭게 입력하는 값인데 HTML 템플릿에
 * 그대로 보간됐다. 수신자 메일 클라이언트에서 임의 마크업이 렌더된다
 * (2026-09-03 전수 감사). 로그도 이메일 원문을 그대로 남기는 곳이 섞여 있었다.
 */
const sendMailMock = jest.fn().mockResolvedValue({ messageId: 'x' });

jest.mock('nodemailer', () => ({
    createTransport: jest.fn(() => ({ sendMail: sendMailMock })),
}));

import { escapeHtml } from '../escapeHtml';
import { sendApprovalEmailServer, sendRejectionEmail } from '../verifyHelpers';

function lastMailHtml(): string {
    return sendMailMock.mock.calls[sendMailMock.mock.calls.length - 1][0].html as string;
}

beforeEach(() => {
    sendMailMock.mockClear();
    process.env.GMAIL_USER = 'noreply@example.com';
    process.env.GMAIL_APP_PASSWORD = 'pw';
});

describe('escapeHtml', () => {
    it('HTML 특수문자를 엔티티로 바꾼다', () => {
        expect(escapeHtml('<script>alert(1)</script>')).toBe(
            '&lt;script&gt;alert(1)&lt;/script&gt;',
        );
        expect(escapeHtml(`"'&`)).toBe('&quot;&#39;&amp;');
    });

    it('null·undefined는 빈 문자열', () => {
        expect(escapeHtml(null)).toBe('');
        expect(escapeHtml(undefined)).toBe('');
    });

    it('& 를 먼저 바꿔 이중 이스케이프가 나지 않는다', () => {
        expect(escapeHtml('a & <b>')).toBe('a &amp; &lt;b&gt;');
    });
});

describe('거부 이메일 본문', () => {
    it('거부 사유의 마크업이 이스케이프된다', async () => {
        await sendRejectionEmail('a@b.kr', '테스트기관', '<script>alert(1)</script>');

        const html = lastMailHtml();
        expect(html).not.toContain('<script>alert(1)</script>');
        expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    });

    it('기관명의 마크업도 이스케이프된다', async () => {
        await sendRejectionEmail('a@b.kr', '<img src=x onerror=alert(1)>', '사유');

        const html = lastMailHtml();
        expect(html).not.toContain('<img src=x');
    });
});

describe('승인 이메일 본문', () => {
    it('기관명·신청자명·초대코드의 마크업이 이스케이프된다', async () => {
        await sendApprovalEmailServer('a@b.kr', '<b>기관</b>', '<i>CODE</i>', '<u>홍길동</u>');

        const html = lastMailHtml();
        expect(html).not.toContain('<b>기관</b>');
        expect(html).not.toContain('<i>CODE</i>');
        expect(html).not.toContain('<u>홍길동</u>');
        expect(html).toContain('&lt;b&gt;기관&lt;/b&gt;');
    });

    it('초대 링크의 코드는 URL 인코딩된다', async () => {
        await sendApprovalEmailServer('a@b.kr', '기관', 'A B&C');

        const html = lastMailHtml();
        // 코드를 그대로 붙이면 href가 깨지거나 파라미터가 갈라진다
        expect(html).toContain('code=A%20B%26C');
    });
});

describe('메일 발송 로그 마스킹', () => {
    it('성공 로그에 수신자 이메일 원문을 남기지 않는다', async () => {
        const log = jest.spyOn(console, 'log').mockImplementation(() => {});

        await sendRejectionEmail('hong.gildong@example.com', '기관', '사유');

        const printed = log.mock.calls.flat().join(' ');
        expect(printed).not.toContain('hong.gildong@example.com');
        expect(printed).toContain('ho***@example.com');
        log.mockRestore();
    });
});
