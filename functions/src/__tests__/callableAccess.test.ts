/**
 * Gemini를 부르는 callable의 호출 자격 — 2026-10-03 보안 감사 약한 후보.
 *
 * askAI·ocrDocument는 로그인만 하면 누구나 부를 수 있어(uid당 분당 제한뿐),
 * 구글 계정을 여러 개 만들면 Gemini 비용을 키울 수 있었다.
 * - askAI: 기관 소속자(orgId 클레임)와 슈퍼관리자만. 화면은 관리자·직원 레이아웃 안에만 있다.
 * - ocrDocument: 슈퍼관리자만. 유일한 호출부가 슈퍼관리자 기관 신청 심사 화면이다.
 */
jest.mock('firebase-functions/v2/https', () => ({
    ...jest.requireActual('firebase-functions/v2/https'),
    onCall: (_opts: unknown, handler: unknown) => handler,
}));
jest.mock('firebase-functions/params', () => ({ defineString: () => ({ value: () => 'test-key' }) }));
const rateLimit = jest.fn().mockResolvedValue(undefined);
jest.mock('../rateLimit', () => ({ checkRateLimitByUid: (...a: unknown[]) => rateLimit(...a) }));
jest.mock('@google/genai', () => ({
    GoogleGenAI: jest.fn(() => ({ models: { generateContent: jest.fn().mockRejectedValue(new Error('gemini 호출 안 함')) } })),
}));
const getUser = jest.fn();
jest.mock('firebase-admin/auth', () => ({ getAuth: () => ({ getUser }) }));
jest.mock('firebase-admin/storage', () => ({ getStorage: jest.fn() }));

import { askAI } from '../askAI';
import { ocrDocument } from '../ocrDocument';

type Handler = (req: unknown) => Promise<unknown>;
const call = (fn: unknown, req: unknown) => (fn as Handler)(req);
const codeOf = async (p: Promise<unknown>) => p.then(() => 'ok', (e: { code?: string }) => e.code ?? 'error');

beforeEach(() => {
    rateLimit.mockClear();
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
