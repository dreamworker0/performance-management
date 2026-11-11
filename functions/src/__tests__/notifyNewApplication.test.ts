import type { Mock } from 'vitest';
/**
 * notifyNewApplication.test.ts
 * - 신규 신청 / 승인 / 거절 상태 변화 감지 분기 로직 테스트
 * - nodemailer, Discord 알림은 mock 처리
 */

// ── 외부 의존성 Mock ──
vi.mock('nodemailer', () => ({
    createTransport: vi.fn(() => ({
        sendMail: vi.fn().mockResolvedValue({ messageId: 'mock-id' }),
    })),
}));

vi.mock('../discord', () => ({
    sendDiscordAlert: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('firebase-functions/v2/firestore', () => ({
    onDocumentWritten: (_doc: string, handler: any) => handler,
}));

vi.mock('../sendAlimtalk', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../sendAlimtalk')>()),
    sendApprovalAlimtalk: vi.fn().mockResolvedValue({ success: true }),
}));

vi.mock('../verifyHelpers', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../verifyHelpers')>()),
    sendApprovalEmailServer: vi.fn().mockResolvedValue(true),
    sendRejectionEmail: vi.fn().mockResolvedValue(true),
}));

import * as nodemailer from 'nodemailer';
import { sendDiscordAlert } from '../discord';
import { sendApprovalAlimtalk } from '../sendAlimtalk';
import { sendApprovalEmailServer, sendRejectionEmail } from '../verifyHelpers';
import { notifyNewApplication, maskEmail } from '../notifyNewApplication';

/** onDocumentWritten mock 덕분에 notifyNewApplication은 핸들러 함수 그 자체다. */
function fireEvent(before: Record<string, any> | null, after: Record<string, any> | null) {
    return (notifyNewApplication as unknown as (e: unknown) => Promise<void>)({
        params: { orgId: 'org-1' },
        data: {
            before: { data: () => before },
            after: { data: () => after },
        },
    });
}

function lastDiscordPayload() {
    const mock = sendDiscordAlert as Mock;
    return JSON.stringify(mock.mock.calls[mock.mock.calls.length - 1][0]);
}

// notifyNewApplication 로직 핵심 함수만 재현하여 테스트
// (함수 내부 상태 변화 감지 로직 추출)
function detectChange(before: Record<string, any> | null, after: Record<string, any> | null) {
    if (!after) return { isNewApplication: false, isRejected: false, isApproved: false };

    const isNewApplication =
        (!before && after.status === 'pending') ||
        (before?.status !== 'pending' && after.status === 'pending');
    const isRejected = before?.status !== 'rejected' && after.status === 'rejected';
    const isApproved = before?.status !== 'approved' && after.status === 'approved';

    return { isNewApplication, isRejected, isApproved };
}

describe('notifyNewApplication — 상태 변화 감지 로직', () => {
    describe('isNewApplication', () => {
        it('신규 문서 생성 (before=null, status=pending) → true', () => {
            const { isNewApplication } = detectChange(null, { status: 'pending' });
            expect(isNewApplication).toBe(true);
        });

        it('status가 rejected → pending으로 변경 → true', () => {
            const { isNewApplication } = detectChange(
                { status: 'rejected' },
                { status: 'pending' }
            );
            expect(isNewApplication).toBe(true);
        });

        it('이미 pending인 상태에서 다른 필드만 변경 → false', () => {
            const { isNewApplication } = detectChange(
                { status: 'pending', name: '기존기관' },
                { status: 'pending', name: '변경기관' }
            );
            expect(isNewApplication).toBe(false);
        });

        it('after가 null (문서 삭제) → false', () => {
            const { isNewApplication } = detectChange({ status: 'pending' }, null);
            expect(isNewApplication).toBe(false);
        });
    });

    describe('isRejected', () => {
        it('pending → rejected → true', () => {
            const { isRejected } = detectChange({ status: 'pending' }, { status: 'rejected' });
            expect(isRejected).toBe(true);
        });

        it('이미 rejected인 상태에서 재업데이트 → false', () => {
            const { isRejected } = detectChange({ status: 'rejected' }, { status: 'rejected' });
            expect(isRejected).toBe(false);
        });

        it('approved → rejected → true', () => {
            const { isRejected } = detectChange({ status: 'approved' }, { status: 'rejected' });
            expect(isRejected).toBe(true);
        });
    });

    describe('isApproved', () => {
        it('pending → approved → true', () => {
            const { isApproved } = detectChange({ status: 'pending' }, { status: 'approved' });
            expect(isApproved).toBe(true);
        });

        it('이미 approved인 상태에서 재업데이트 → false', () => {
            const { isApproved } = detectChange({ status: 'approved' }, { status: 'approved' });
            expect(isApproved).toBe(false);
        });

        it('신규 문서 (before=null) + approved → true', () => {
            const { isApproved } = detectChange(null, { status: 'approved' });
            expect(isApproved).toBe(true);
        });
    });

    describe('복합 상태', () => {
        it('상태 변화가 없을 때 세 플래그 모두 false', () => {
            const result = detectChange(
                { status: 'pending' },
                { status: 'pending' }
            );
            expect(result.isNewApplication).toBe(false);
            expect(result.isRejected).toBe(false);
            expect(result.isApproved).toBe(false);
        });
    });

    describe('sendDiscordAlert mock 동작 확인', () => {
        beforeEach(() => {
            vi.clearAllMocks();
        });

        it('sendDiscordAlert가 mock으로 동작한다', async () => {
            await sendDiscordAlert({
                title: '테스트',
                description: '테스트 메시지',
                color: 0,
                fields: [],
            });
            expect(sendDiscordAlert).toHaveBeenCalledTimes(1);
        });
    });

    describe('Discord 알림 개인정보 마스킹', () => {
        const APPLICANT = {
            name: '행복복지관',
            applicantName: '홍길동',
            applicantEmail: 'worker@example.or.kr',
            applicantPhone: '010-1234-5678',
        };

        beforeEach(() => {
            vi.clearAllMocks();
        });

        it('신규 신청 알림에 평문 연락처·이메일·이름이 포함되지 않는다', async () => {
            await fireEvent(null, { ...APPLICANT, status: 'pending' });

            const payload = lastDiscordPayload();
            expect(payload).not.toContain('010-1234-5678');
            expect(payload).not.toContain('01012345678');
            expect(payload).not.toContain('worker@example.or.kr');
            expect(payload).not.toContain('홍길동');
        });

        it('신규 신청 알림은 마스킹된 값과 신청 관리 링크를 담는다', async () => {
            await fireEvent(null, { ...APPLICANT, status: 'pending' });

            const payload = lastDiscordPayload();
            expect(payload).toContain('010****78');
            expect(payload).toContain('wo****@example.or.kr');
            expect(payload).toContain('홍**');
            expect(payload).toContain('/super-admin/applications');
        });

        it('값이 없으면 마스킹 대신 "미입력"으로 표시한다', async () => {
            await fireEvent(null, { name: '행복복지관', status: 'pending' });

            const payload = lastDiscordPayload();
            expect(payload).toContain('미입력');
            expect(payload).not.toContain('***@');
        });

        it('보류·승인 알림의 신청자명도 마스킹된다', async () => {
            await fireEvent({ status: 'pending' }, { ...APPLICANT, status: 'rejected' });
            expect(lastDiscordPayload()).not.toContain('홍길동');

            await fireEvent({ status: 'pending' }, { ...APPLICANT, status: 'approved' });
            expect(lastDiscordPayload()).not.toContain('홍길동');
        });
    });

    // 신청서는 로그인 없이 누구나 낸다. 그 값을 그대로 HTML 에 넣으면 슈퍼관리자에게 가는
    // 메일에 링크·마크업을 심을 수 있다(승인·거절 메일은 이미 escapeHtml 을 쓴다).
    describe('관리자 신청 알림 메일 HTML 이스케이프', () => {
        const ENV_KEYS = ['GMAIL_USER', 'GMAIL_APP_PASSWORD', 'ADMIN_NOTIFY_EMAIL'] as const;

        beforeEach(() => {
            vi.clearAllMocks();
            process.env.GMAIL_USER = 'sender@test.kr';
            process.env.GMAIL_APP_PASSWORD = 'pw';
            process.env.ADMIN_NOTIFY_EMAIL = 'admin@test.kr';
        });
        afterEach(() => {
            for (const k of ENV_KEYS) delete process.env[k];
        });

        function lastMailHtml(): string {
            const results = (nodemailer.createTransport as Mock).mock.results;
            const transporter = results[results.length - 1]!.value as { sendMail: Mock };
            return (transporter.sendMail.mock.calls[0]![0] as { html: string }).html;
        }

        it('기관명·신청자·이메일·연락처의 마크업을 글자로 바꿔 넣는다', async () => {
            await fireEvent(null, {
                status: 'pending',
                name: '<a href="https://evil.example">복지관</a>',
                applicantName: '<b>홍길동</b>',
                applicantEmail: '"><img src=x>@test.kr',
                applicantPhone: '<script>1</script>',
            });

            const html = lastMailHtml();
            expect(html).not.toContain('<a href="https://evil.example">');
            expect(html).not.toContain('<b>홍길동</b>');
            expect(html).not.toContain('<img src=x>');
            expect(html).not.toContain('<script>');
            expect(html).toContain('&lt;a href=&quot;https://evil.example&quot;&gt;복지관&lt;/a&gt;');
            expect(html).toContain('&lt;b&gt;홍길동&lt;/b&gt;');
        });
    });

    describe('자동 심사 결과 알림 (Cloud Run 자동 심사 → 미러 표시)', () => {
        const APPLICANT = {
            name: '행복복지관',
            applicantName: '홍길동',
            applicantEmail: 'apply@test.or.kr',
            applicantPhone: '010-1234-5678',
        };

        beforeEach(() => {
            vi.clearAllMocks();
        });

        it('자동 승인이면 승인 알림톡과 메일을 보낸다', async () => {
            await fireEvent(
                { ...APPLICANT, status: 'pending' },
                { ...APPLICANT, status: 'approved', inviteCode: 'ABC123', autoApproved: true },
            );

            expect(sendApprovalAlimtalk).toHaveBeenCalledWith('010-1234-5678', '홍길동', '행복복지관', 'ABC123');
            expect(sendApprovalEmailServer).toHaveBeenCalledWith('apply@test.or.kr', '행복복지관', 'ABC123', '홍길동');
        });

        it('수동 승인(autoApproved=false)이면 보내지 않는다 — 화면이 이미 보낸다', async () => {
            await fireEvent(
                { ...APPLICANT, status: 'pending' },
                { ...APPLICANT, status: 'approved', inviteCode: 'ABC123', autoApproved: false },
            );

            expect(sendApprovalAlimtalk).not.toHaveBeenCalled();
            expect(sendApprovalEmailServer).not.toHaveBeenCalled();
        });

        it('수동·일괄 등록(표시 없음)으로 바로 승인된 기관에도 보내지 않는다', async () => {
            await fireEvent(null, { ...APPLICANT, status: 'approved', inviteCode: 'ABC123' });

            expect(sendApprovalAlimtalk).not.toHaveBeenCalled();
        });

        it('자동 거절이면 사유를 담아 거절 메일을 보낸다', async () => {
            await fireEvent(
                { ...APPLICANT, status: 'pending' },
                {
                    ...APPLICANT, status: 'rejected', autoRejected: true,
                    aiVerifyDetail: { rejected: true, reason: '종교단체는 현재 서비스 대상이 아닙니다.' },
                },
            );

            expect(sendRejectionEmail).toHaveBeenCalledWith(
                'apply@test.or.kr', '행복복지관', '종교단체는 현재 서비스 대상이 아닙니다.',
            );
        });

        it('수동 거절이면 거절 메일을 보내지 않는다', async () => {
            await fireEvent(
                { ...APPLICANT, status: 'pending' },
                { ...APPLICANT, status: 'rejected', autoRejected: false },
            );

            expect(sendRejectionEmail).not.toHaveBeenCalled();
        });
    });

    describe('maskEmail()', () => {
        it('로컬 파트만 가리고 도메인은 남긴다', () => {
            expect(maskEmail('worker@example.or.kr')).toBe('wo****@example.or.kr');
        });

        it('로컬 파트가 짧아도 최소 한 글자는 가린다', () => {
            expect(maskEmail('a@b.com')).toBe('a*@b.com');
            expect(maskEmail('ab@b.com')).toBe('ab*@b.com');
        });

        it('@가 없거나 로컬 파트가 비면 전체를 가린다', () => {
            expect(maskEmail('not-an-email')).toBe('***');
            expect(maskEmail('@domain.com')).toBe('***');
            expect(maskEmail('')).toBe('***');
        });
    });
});
