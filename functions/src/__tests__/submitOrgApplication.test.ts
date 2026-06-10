/**
 * submitOrgApplication.test.ts
 * - 비인증 기관 가입 신청 함수의 스팸 방어 로직 테스트
 *   (Rate Limit, 동일 이메일 중복 신청 차단)
 * - Firestore/Storage/rateLimit은 mock 처리
 */

// ── onCall 핸들러 캡처 ──
let capturedHandler: any;

jest.mock('firebase-functions/v2/https', () => {
    const actual = jest.requireActual('firebase-functions/v2/https');
    return {
        ...actual,
        onCall: (_options: any, handler: any) => {
            capturedHandler = handler;
            return handler;
        },
    };
});

jest.mock('../helpers', () => ({
    log: jest.fn(),
    wrapHandler: (_name: string, fn: any) => fn,
}));

// ── Rate Limit Mock ──
const mockCheckRateLimitByUid = jest.fn().mockResolvedValue(undefined);
jest.mock('../rateLimit', () => ({
    checkRateLimitByUid: (...args: any[]) => mockCheckRateLimitByUid(...args),
}));

// ── Firestore Mock ──
const mockExistingGet = jest.fn();
const mockOrgSet = jest.fn().mockResolvedValue(undefined);
const mockCollection: any = {};
mockCollection.doc = jest.fn(() => ({ id: 'org-test-id', set: mockOrgSet }));
mockCollection.where = jest.fn(() => mockCollection);
mockCollection.limit = jest.fn(() => mockCollection);
mockCollection.get = mockExistingGet;

jest.mock('firebase-admin/firestore', () => ({
    getFirestore: jest.fn(() => ({
        collection: jest.fn(() => mockCollection),
    })),
    FieldValue: {
        serverTimestamp: jest.fn(() => 'mock-timestamp'),
        increment: jest.fn(),
    },
}));

// ── Storage Mock ──
const mockFileSave = jest.fn().mockResolvedValue(undefined);
jest.mock('firebase-admin/storage', () => ({
    getStorage: jest.fn(() => ({
        bucket: jest.fn(() => ({
            name: 'test-bucket',
            file: jest.fn(() => ({ save: mockFileSave })),
        })),
    })),
}));

import { HttpsError } from 'firebase-functions/v2/https';

// 모듈 로드 (capturedHandler에 핸들러 저장)
require('../submitOrgApplication');

const validPayload = {
    orgName: '테스트복지관',
    applicantName: '홍길동',
    applicantEmail: 'Test@Example.com',
    applicantPhone: '010-1234-5678',
    message: '가입 신청합니다.',
    imageBase64: Buffer.from('dummy-image').toString('base64'),
    imageMimeType: 'image/jpeg',
};

describe('submitOrgApplication — 스팸 방어 로직', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockCheckRateLimitByUid.mockResolvedValue(undefined);
        mockExistingGet.mockResolvedValue({ empty: true });
    });

    it('Rate Limit 검사를 소문자 정규화된 이메일로 호출한다 (1시간 3회)', async () => {
        await capturedHandler({ data: validPayload });

        expect(mockCheckRateLimitByUid).toHaveBeenCalledWith(
            'submitOrgApplication',
            'test@example.com',
            3,
            3600
        );
    });

    it('Rate Limit 초과 시 에러가 전파되고 문서가 생성되지 않는다', async () => {
        mockCheckRateLimitByUid.mockRejectedValue(
            new HttpsError('resource-exhausted', '요청이 너무 많습니다.')
        );

        await expect(capturedHandler({ data: validPayload })).rejects.toMatchObject({
            code: 'resource-exhausted',
        });
        expect(mockOrgSet).not.toHaveBeenCalled();
        expect(mockFileSave).not.toHaveBeenCalled();
    });

    it('동일 이메일로 pending/approved 기관이 있으면 already-exists 에러', async () => {
        mockExistingGet.mockResolvedValue({ empty: false });

        await expect(capturedHandler({ data: validPayload })).rejects.toMatchObject({
            code: 'already-exists',
        });
        expect(mockOrgSet).not.toHaveBeenCalled();
        expect(mockFileSave).not.toHaveBeenCalled();
    });

    it('중복 신청 검사가 pending/approved 상태만 대상으로 한다 (rejected는 재신청 허용)', async () => {
        await capturedHandler({ data: validPayload });

        expect(mockCollection.where).toHaveBeenCalledWith('applicantEmail', '==', 'test@example.com');
        expect(mockCollection.where).toHaveBeenCalledWith('status', 'in', ['pending', 'approved']);
    });

    it('방어 로직 통과 시 신청이 정상 처리된다', async () => {
        const result = await capturedHandler({ data: validPayload });

        expect(result.success).toBe(true);
        expect(result.orgId).toBe('org-test-id');
        expect(mockFileSave).toHaveBeenCalledTimes(1);
        expect(mockOrgSet).toHaveBeenCalledTimes(1);
    });

    it('필수 값 누락 시 invalid-argument 에러 (방어 로직 이전 차단)', async () => {
        await expect(
            capturedHandler({ data: { ...validPayload, orgName: '' } })
        ).rejects.toMatchObject({ code: 'invalid-argument' });
        expect(mockCheckRateLimitByUid).not.toHaveBeenCalled();
    });
});
