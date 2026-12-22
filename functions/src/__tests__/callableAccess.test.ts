/**
 * Gemini를 부르는 callable의 호출 자격 — 2026-10-03 보안 감사 약한 후보.
 *
 * askAI·ocrDocument는 로그인만 하면 누구나 부를 수 있어(uid당 분당 제한뿐),
 * 구글 계정을 여러 개 만들면 Gemini 비용을 키울 수 있었다.
 * - askAI: 기관 소속자(orgId 클레임)와 슈퍼관리자만. 화면은 관리자·직원 레이아웃 안에만 있다.
 * - ocrDocument: 슈퍼관리자만. 유일한 호출부가 슈퍼관리자 기관 신청 심사 화면이다.
 */
vi.mock('firebase-functions/v2/https', async () => ({
    ...await vi.importActual('firebase-functions/v2/https'),
    onCall: (_opts: unknown, handler: unknown) => handler,
}));
vi.mock('firebase-functions/params', () => ({ defineString: () => ({ value: () => 'test-key' }) }));
const rateLimit = vi.fn().mockResolvedValue(undefined);
vi.mock('../rateLimit', () => ({ checkRateLimitByUid: (...a: unknown[]) => rateLimit(...a) }));
vi.mock('@google/genai', () => ({
    GoogleGenAI: vi.fn(() => ({ models: { generateContent: vi.fn().mockRejectedValue(new Error('gemini 호출 안 함')) } })),
}));
const getUser = vi.fn();
vi.mock('firebase-admin/auth', () => ({ getAuth: () => ({ getUser }) }));
vi.mock('firebase-admin/storage', () => ({ getStorage: vi.fn() }));

import { askAI } from '../askAI';
import { ocrDocument } from '../ocrDocument';

type Handler = (req: unknown) => Promise<unknown>;
const call = (fn: unknown, req: unknown) => (fn as Handler)(req);
const codeOf = async (p: Promise<unknown>) => p.then(() => 'ok', (e: { code?: string }) => e.code ?? 'error');

beforeEach(() => {
    // mockReset — 한 테스트가 중간에 실패해도 바꿔 둔 구현이 다음 테스트로 새지 않게 매번 되돌린다
    rateLimit.mockReset().mockResolvedValue(undefined);
    getUser.mockReset();
});

describe('askAI 호출 자격', () => {
    it('기관 소속이 없는 일반 계정은 permission-denied, 쿼터도 쓰지 않는다', async () => {
        const req = { auth: { uid: 'u1', token: {} }, data: { question: '질문' } };
        expect(await codeOf(call(askAI, req))).toBe('permission-denied');
        expect(rateLimit).not.toHaveBeenCalled();
    });

    it('기관 소속자는 게이트를 통과한다', async () => {
        const req = { auth: { uid: 'u1', token: { orgId: 'org1', role: 'employee' } }, data: { question: '질문' } };
        expect(await codeOf(call(askAI, req))).not.toBe('permission-denied');
        expect(rateLimit).toHaveBeenCalled();
    });

    it('슈퍼관리자는 기관 없이도 통과한다', async () => {
        const req = { auth: { uid: 's1', token: { role: 'superAdmin' } }, data: { question: '질문' } };
        expect(await codeOf(call(askAI, req))).not.toBe('permission-denied');
    });
});

describe('askAI 하루 상한', () => {
    it('분당 제한에 더해 사람별·기관별 하루 상한을 센다', async () => {
        const req = { auth: { uid: 'u1', token: { orgId: 'org1', role: 'employee' } }, data: { question: '질문' } };
        await codeOf(call(askAI, req));
        expect(rateLimit).toHaveBeenCalledWith('askAI', 'u1', 5, 60);
        expect(rateLimit).toHaveBeenCalledWith('askAIDaily', 'u1', 30, 86400);
        expect(rateLimit).toHaveBeenCalledWith('askAIOrgDaily', 'org1', 300, 86400);
    });

    it('기관 없는 슈퍼관리자는 기관 상한을 세지 않는다', async () => {
        const req = { auth: { uid: 's1', token: { role: 'superAdmin' } }, data: { question: '질문' } };
        await codeOf(call(askAI, req));
        expect(rateLimit).toHaveBeenCalledWith('askAIDaily', 's1', 30, 86400);
        expect(rateLimit.mock.calls.some((c) => c[0] === 'askAIOrgDaily')).toBe(false);
    });

    it('하루 상한을 넘으면 오늘 한도를 다 썼다고 알리고 Gemini를 부르지 않는다', async () => {
        const { HttpsError } = await import('firebase-functions/v2/https');
        rateLimit.mockImplementation(async (name: string) => {
            if (name === 'askAIDaily') throw new HttpsError('resource-exhausted', '요청이 너무 많습니다.');
        });
        const req = { auth: { uid: 'u1', token: { orgId: 'org1', role: 'employee' } }, data: { question: '질문' } };
        const err = await call(askAI, req).catch((e: { code?: string; message?: string }) => e) as { code?: string; message?: string };
        expect(err.code).toBe('resource-exhausted');
        expect(err.message).toContain('오늘');
        // 사람별 한도에서 막히면 기관 카운터는 건드리지 않는다 — 한 사람이 기관 몫을 혼자 소진하지 못하게
        expect(rateLimit.mock.calls.some((c) => c[0] === 'askAIOrgDaily')).toBe(false);
    });
});

describe('ocrDocument 호출 자격', () => {
    it('기관 관리자라도 슈퍼관리자가 아니면 permission-denied', async () => {
        const req = { auth: { uid: 'a1', token: { orgId: 'org1', role: 'admin' } }, data: { imageBase64: 'aGk=' } };
        expect(await codeOf(call(ocrDocument, req))).toBe('permission-denied');
        expect(rateLimit).not.toHaveBeenCalled();
    });

    it('토큰은 superAdmin이어도 최신 클레임이 강등됐으면 거부한다', async () => {
        getUser.mockResolvedValue({ disabled: false, customClaims: { role: 'admin' } });
        const req = { auth: { uid: 's1', token: { role: 'superAdmin' } }, data: { imageBase64: 'aGk=' } };
        expect(await codeOf(call(ocrDocument, req))).toBe('permission-denied');
    });

    it('슈퍼관리자는 게이트를 통과한다', async () => {
        getUser.mockResolvedValue({ disabled: false, customClaims: { role: 'superAdmin' } });
        const req = { auth: { uid: 's1', token: { role: 'superAdmin' } }, data: { imageBase64: 'aGk=' } };
        expect(await codeOf(call(ocrDocument, req))).not.toBe('permission-denied');
        expect(rateLimit).toHaveBeenCalled();
    });
});
