import type { Mock } from 'vitest';
vi.mock('firebase-admin/auth', () => ({
    getAuth: vi.fn(),
}));

import { getAuth } from 'firebase-admin/auth';
import { log, wrapHttps, wrapHandler, assertSuperAdmin } from '../helpers';

describe('helpers — 공통 유틸리티', () => {
    describe('log()', () => {
        beforeEach(() => {
            vi.spyOn(console, 'log').mockImplementation(() => {});
            vi.spyOn(console, 'warn').mockImplementation(() => {});
            vi.spyOn(console, 'error').mockImplementation(() => {});
        });

        afterEach(() => {
            vi.restoreAllMocks();
        });

        it('INFO → console.log 호출', () => {
            log('INFO', 'testFn', 'info message');
            expect(console.log).toHaveBeenCalledTimes(1);
            const parsed = JSON.parse((console.log as Mock).mock.calls[0][0]);
            expect(parsed.severity).toBe('INFO');
            expect(parsed.function).toBe('testFn');
            expect(parsed.message).toBe('info message');
            expect(parsed.timestamp).toBeDefined();
        });

        it('WARNING → console.warn 호출', () => {
            log('WARNING', 'testFn', 'warn message');
            expect(console.warn).toHaveBeenCalledTimes(1);
            const parsed = JSON.parse((console.warn as Mock).mock.calls[0][0]);
            expect(parsed.severity).toBe('WARNING');
        });

        it('ERROR → console.error 호출', () => {
            log('ERROR', 'testFn', 'error message');
            expect(console.error).toHaveBeenCalledTimes(1);
            const parsed = JSON.parse((console.error as Mock).mock.calls[0][0]);
            expect(parsed.severity).toBe('ERROR');
        });

        it('extra 메타데이터가 포함된다', () => {
            log('INFO', 'testFn', 'msg', { userId: 'u1', orgId: 'org1' });
            const parsed = JSON.parse((console.log as Mock).mock.calls[0][0]);
            expect(parsed.userId).toBe('u1');
            expect(parsed.orgId).toBe('org1');
        });
    });

    describe('wrapHttps()', () => {
        it('핸들러를 정상 실행한다', async () => {
            const handler = vi.fn(async (_req: any, res: any) => {
                res.json({ ok: true });
            });
            const wrapped = wrapHttps('testFn', handler);
            const req = { method: 'GET', path: '/' } as any;
            const res = { json: vi.fn(), status: vi.fn().mockReturnThis(), headersSent: false } as any;

            await wrapped(req, res);

            expect(handler).toHaveBeenCalledWith(req, res);
            expect(res.json).toHaveBeenCalledWith({ ok: true });
        });

        it('에러 발생 시 500 응답과 구조화 로그를 남긴다', async () => {
            vi.spyOn(console, 'error').mockImplementation(() => {});
            const handler = vi.fn(async () => { throw new Error('test error'); });
            const wrapped = wrapHttps('testFn', handler);
            const req = { method: 'POST', path: '/test' } as any;
            const res = { json: vi.fn(), status: vi.fn().mockReturnThis(), headersSent: false } as any;

            await wrapped(req, res);

            expect(res.status).toHaveBeenCalledWith(500);
            expect(res.json).toHaveBeenCalledWith(
                expect.objectContaining({ error: expect.any(String) })
            );
            const logEntry = JSON.parse((console.error as Mock).mock.calls[0][0]);
            expect(logEntry.severity).toBe('ERROR');
            expect(logEntry.method).toBe('POST');
            vi.restoreAllMocks();
        });

        it('이미 헤더가 전송된 경우 추가 응답을 보내지 않는다', async () => {
            vi.spyOn(console, 'error').mockImplementation(() => {});
            const handler = vi.fn(async () => { throw new Error('test'); });
            const wrapped = wrapHttps('testFn', handler);
            const req = { method: 'GET', path: '/' } as any;
            const res = { json: vi.fn(), status: vi.fn().mockReturnThis(), headersSent: true } as any;

            await wrapped(req, res);

            expect(res.status).not.toHaveBeenCalled();
            expect(res.json).not.toHaveBeenCalled();
            vi.restoreAllMocks();
        });
    });

    describe('assertSuperAdmin()', () => {
        const mockGetUser = vi.fn();

        beforeEach(() => {
            mockGetUser.mockReset();
            (getAuth as Mock).mockReturnValue({ getUser: mockGetUser });
        });

        const saRequest = (overrides: Record<string, unknown> = {}) => ({
            auth: { uid: 'sa-1', token: { role: 'superAdmin' }, ...overrides },
        });

        it('미인증 요청은 unauthenticated 에러를 던진다', async () => {
            await expect(assertSuperAdmin({ auth: null })).rejects.toMatchObject({ code: 'unauthenticated' });
            expect(mockGetUser).not.toHaveBeenCalled();
        });

        it('토큰 클레임이 superAdmin이 아니면 getUser 없이 거부한다', async () => {
            await expect(
                assertSuperAdmin({ auth: { uid: 'u1', token: { role: 'admin' } } }),
            ).rejects.toMatchObject({ code: 'permission-denied' });
            expect(mockGetUser).not.toHaveBeenCalled();
        });

        it('토큰은 superAdmin이지만 최신 클레임이 강등됐으면 거부한다 (stale 토큰 창 차단)', async () => {
            mockGetUser.mockResolvedValueOnce({ disabled: false, customClaims: { role: 'employee' } });

            await expect(assertSuperAdmin(saRequest())).rejects.toMatchObject({ code: 'permission-denied' });
            expect(mockGetUser).toHaveBeenCalledWith('sa-1');
        });

        it('비활성화된 계정은 거부한다', async () => {
            mockGetUser.mockResolvedValueOnce({ disabled: true, customClaims: { role: 'superAdmin' } });

            await expect(assertSuperAdmin(saRequest())).rejects.toMatchObject({ code: 'permission-denied' });
        });

        it('최신 클레임도 superAdmin이면 uid를 반환한다', async () => {
            mockGetUser.mockResolvedValueOnce({ disabled: false, customClaims: { role: 'superAdmin' } });

            await expect(assertSuperAdmin(saRequest())).resolves.toBe('sa-1');
        });
    });

    describe('wrapHandler()', () => {
        it('핸들러 반환값을 그대로 반환한다', async () => {
            const handler = vi.fn(async () => ({ result: 'ok' }));
            const wrapped = wrapHandler('testFn', handler);

            const result = await wrapped('arg1', 'arg2');

            expect(result).toEqual({ result: 'ok' });
            expect(handler).toHaveBeenCalledWith('arg1', 'arg2');
        });

        it('에러 발생 시 로깅 후 에러를 재전파한다', async () => {
            vi.spyOn(console, 'error').mockImplementation(() => {});
            const handler = vi.fn(async () => { throw new Error('fail'); });
            const wrapped = wrapHandler('testFn', handler);

            await expect(wrapped()).rejects.toThrow('fail');
            expect(console.error).toHaveBeenCalled();
            vi.restoreAllMocks();
        });
    });
});
