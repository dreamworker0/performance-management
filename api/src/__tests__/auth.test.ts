import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Request, Response, NextFunction } from 'express';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    organization: { findFirst: vi.fn() },
    category: { findFirst: vi.fn(), findMany: vi.fn() },
  },
}));

vi.mock('../lib/firebaseAdmin.js', () => ({
  auth: { verifyIdToken: vi.fn() },
}));

import { prisma } from '../lib/prisma.js';
import { auth } from '../lib/firebaseAdmin.js';
import {
  verifyToken,
  authenticate,
  requireSuperAdmin,
  requireAdmin,
  requireRole,
  canEditRecord,
  checkCategoryAccess,
  scopeCategoriesForRole,
  AuthenticatedRequest,
} from '../middleware/auth.js';
import { clearAuthUserCache, invalidateAuthUser, AUTH_USER_CACHE_TTL_MS } from '../lib/authUserCache.js';

describe('Auth Middleware', () => {
  let req: Partial<Request>;
  let res: Partial<Response>;
  let next: NextFunction;

  beforeEach(() => {
    vi.clearAllMocks();
    // 인증 캐시가 테스트 사이에 남으면 앞 테스트의 사용자가 다음 테스트에 새어 든다
    clearAuthUserCache();
    req = { headers: {} };
    res = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis(),
    };
    next = vi.fn();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe('verifyToken', () => {
    it('헤더에 토큰이 없으면 401을 반환한다', async () => {
      await verifyToken(req as Request, res as Response, next);
      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({ error: '인증 토큰이 없습니다.' });
      expect(next).not.toHaveBeenCalled();
    });

    it('토큰 검증에 실패하면 401을 반환한다', async () => {
      req.headers = { authorization: 'Bearer invalid-token' };
      vi.mocked(auth.verifyIdToken).mockRejectedValue(new Error('Invalid token'));

      await verifyToken(req as Request, res as Response, next);
      expect(res.status).toHaveBeenCalledWith(401);
      expect(next).not.toHaveBeenCalled();
    });

    it('정상 토큰이면 req.uid를 설정하고 next를 호출한다', async () => {
      req.headers = { authorization: 'Bearer valid-token' };
      vi.mocked(auth.verifyIdToken).mockResolvedValue({ uid: 'user-uid' } as never);

      await verifyToken(req as Request, res as Response, next);
      expect((req as never).uid).toBe('user-uid');
      expect(next).toHaveBeenCalled();
    });

    // verifyToken 경로(가입·초대 코드 가입·기관 신청·탈퇴)는 PG 사용자 조회를 거치지 않는다.
    // 서명만 보면 삭제·폐기된 사용자의 남은 토큰(최대 1시간)으로 다시 가입할 수 있었다.
    it('폐기·삭제 여부까지 확인한다(checkRevoked)', async () => {
      req.headers = { authorization: 'Bearer valid-token' };
      vi.mocked(auth.verifyIdToken).mockResolvedValue({ uid: 'user-uid' } as never);

      await verifyToken(req as Request, res as Response, next);
      expect(auth.verifyIdToken).toHaveBeenCalledWith('valid-token', true);
    });

    // 2026-12-13 보안 점검 #2·#3 — 확인 안 된 이메일로 가입·신청·초대 코드 매칭을 하면 남을 사칭할 수 있다.
    it('확인된 이메일만 authEmail로 넣고, 확인 안 된 이메일은 null로 둔다', async () => {
      req.headers = { authorization: 'Bearer valid-token' };
      vi.mocked(auth.verifyIdToken).mockResolvedValue({ uid: 'u1', email: 'me@google.test', email_verified: true } as never);
      await verifyToken(req as Request, res as Response, next);
      expect((req as never as { authEmail: string | null }).authEmail).toBe('me@google.test');

      const req2: Partial<Request> = { headers: { authorization: 'Bearer valid-token' } };
      vi.mocked(auth.verifyIdToken).mockResolvedValue({ uid: 'u2', email: 'victim@agency.kr', email_verified: false } as never);
      await verifyToken(req2 as Request, res as Response, next);
      expect((req2 as never as { authEmail: string | null }).authEmail).toBeNull();
    });
  });

  describe('authenticate', () => {
    it('헤더에 토큰이 없으면 401을 반환한다', async () => {
      await authenticate(req as Request, res as Response, next);
      expect(res.status).toHaveBeenCalledWith(401);
    });

    it('DB에 사용자가 없으면 404를 반환한다', async () => {
      req.headers = { authorization: 'Bearer valid-token' };
      vi.mocked(auth.verifyIdToken).mockResolvedValue({ uid: 'user-uid' } as never);
      vi.mocked(prisma.user.findUnique).mockResolvedValue(null);

      await authenticate(req as Request, res as Response, next);
      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({ error: '등록되지 않은 사용자입니다.' });
    });

    it('비활성화되거나 퇴사 처리된 계정은 403을 반환한다', async () => {
      req.headers = { authorization: 'Bearer valid-token' };
      vi.mocked(auth.verifyIdToken).mockResolvedValue({ uid: 'user-uid' } as never);
      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: 'user-uid',
        status: 'disabled',
        role: 'employee',
        organizationId: 'org-id',
        teamId: null,
      } as never);

      await authenticate(req as Request, res as Response, next);
      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ error: expect.stringContaining('비활성화') })
      );
    });

    it('정상 사용자는 req에 권한 및 소속 정보를 주입하고 next를 호출한다', async () => {
      req.headers = { authorization: 'Bearer valid-token' };
      vi.mocked(auth.verifyIdToken).mockResolvedValue({ uid: 'user-uid' } as never);
      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: 'user-uid',
        status: 'active',
        role: 'teamLeader',
        organizationId: 'org-123',
        teamId: 'team-1',
      } as never);

      await authenticate(req as Request, res as Response, next);
      
      const r = req as AuthenticatedRequest;
      expect(r.uid).toBe('user-uid');
      expect(r.role).toBe('teamLeader');
      expect(r.organizationId).toBe('org-123');
      expect(r.teamId).toBe('team-1');
      expect(next).toHaveBeenCalled();
    });

    describe('사용자 조회 캐시(30초)', () => {
      const active = {
        id: 'user-uid', status: 'active', role: 'employee', organizationId: 'org-1', teamId: null,
      };

      async function call() {
        const r = { headers: { authorization: 'Bearer valid-token' } } as Partial<Request>;
        const n = vi.fn();
        await authenticate(r as Request, res as Response, n);
        return { r: r as AuthenticatedRequest, n };
      }

      beforeEach(() => {
        vi.useRealTimers();
        vi.mocked(auth.verifyIdToken).mockResolvedValue({ uid: 'user-uid' } as never);
      });

      it('30초 안의 두 번째 요청은 DB를 다시 읽지 않는다', async () => {
        vi.mocked(prisma.user.findUnique).mockResolvedValue(active as never);
        await call();
        const { r, n } = await call();
        expect(prisma.user.findUnique).toHaveBeenCalledTimes(1);
        expect(r.organizationId).toBe('org-1');
        expect(n).toHaveBeenCalled();
      });

      it('30초가 지나면 다시 읽는다', async () => {
        vi.useFakeTimers();
        vi.mocked(prisma.user.findUnique).mockResolvedValue(active as never);
        await call();
        vi.advanceTimersByTime(AUTH_USER_CACHE_TTL_MS);
        await call();
        expect(prisma.user.findUnique).toHaveBeenCalledTimes(2);
        vi.useRealTimers();
      });

      it('무효화되면 곧바로 다시 읽어 퇴사를 반영한다', async () => {
        vi.mocked(prisma.user.findUnique)
          .mockResolvedValueOnce(active as never)
          .mockResolvedValueOnce({ ...active, status: 'resigned' } as never);
        await call();
        invalidateAuthUser('user-uid');
        await call();
        expect(prisma.user.findUnique).toHaveBeenCalledTimes(2);
        expect(res.status).toHaveBeenCalledWith(403);
      });

      it('차단 사용자와 미등록 사용자는 캐시하지 않는다(매번 DB 확인)', async () => {
        vi.mocked(prisma.user.findUnique).mockResolvedValue({ ...active, status: 'disabled' } as never);
        await call();
        await call();
        vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
        await call();
        await call();
        expect(prisma.user.findUnique).toHaveBeenCalledTimes(4);
      });

      it('superAdmin 체험 모드가 캐시된 값을 바꾸지 않는다', async () => {
        vi.stubEnv('SA_TEST_ORG_ID', 'org-demo');
        vi.mocked(prisma.user.findUnique).mockResolvedValue({ ...active, role: 'superAdmin' } as never);
        vi.mocked(prisma.organization.findFirst).mockResolvedValue({ id: 'org-demo' } as never);
        const r1 = { method: 'GET', headers: { authorization: 'Bearer valid-token', 'x-sa-test-role': 'instructor' } } as Partial<Request>;
        await authenticate(r1 as Request, res as Response, vi.fn());
        const { r } = await call();
        expect(r.role).toBe('superAdmin');
        expect(r.organizationId).toBe('org-1');
      });
    });

    it('superAdmin 체험 모드 헤더가 있으면 임시 권한을 주입한다', async () => {
      vi.stubEnv('SA_TEST_ORG_ID', 'org-demo');
      req.method = 'GET';
      req.headers = {
        authorization: 'Bearer valid-token',
        'x-sa-test-role': 'instructor',
      };
      // For mock return values:
      vi.mocked(auth.verifyIdToken).mockResolvedValue({ uid: 'super-uid' } as never);
      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: 'super-uid',
        status: 'active',
        role: 'superAdmin',
        organizationId: null,
      } as never);
      vi.mocked(prisma.organization.findFirst).mockResolvedValue({ id: 'org-demo' } as never);

      await authenticate(req as Request, res as Response, next);

      const r = req as AuthenticatedRequest;
      expect(r.role).toBe('instructor');
      expect(r.organizationId).toBe('org-demo');
      expect(next).toHaveBeenCalled();
    });

    it('superAdmin 체험 모드 로그에는 Hosting 이 아니라 실제 클라이언트 IP가 남는다', async () => {
      // 브라우저 요청은 Firebase Hosting 을 거쳐 와서 req.ip 가 Hosting IP다(2026-10-05 운영 로그).
      const info = vi.fn();
      req = {
        headers: {
          authorization: 'Bearer valid-token',
          'x-sa-test-role': 'admin',
          'x-forwarded-for': '175.205.123.67, 66.249.82.97',
        },
        ip: '66.249.82.97',
        method: 'GET',
        log: { info, error: vi.fn(), warn: vi.fn() },
      } as unknown as Partial<Request>;
      vi.stubEnv('SA_TEST_ORG_ID', 'org-demo');
      vi.mocked(auth.verifyIdToken).mockResolvedValue({ uid: 'super-uid' } as never);
      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: 'super-uid',
        status: 'active',
        role: 'superAdmin',
        organizationId: null,
      } as never);
      vi.mocked(prisma.organization.findFirst).mockResolvedValue({ id: 'org-demo' } as never);

      await authenticate(req as Request, res as Response, next);

      const call = info.mock.calls.find((c) => (c[0] as { event?: string }).event === 'sa_test_mode');
      expect(call).toBeDefined();
      expect((call![0] as { ip: string }).ip).toBe('175.205.123.67');
    });

    // ── 체험 모드 제한 (2026-10-17 권한 감사 결정 #22·#23) ─────────────────────
    // 예전에는 "가장 먼저 승인된 기관"의 실데이터를 임시 소속으로 잡고 쓰기까지 허용했고,
    // 헤더 값을 검증 없이 역할로 썼다. 이제 데모 기관(SA_TEST_ORG_ID)만, 조회만, 다섯 역할만.
    describe('체험 모드 제한', () => {
      const superAdmin = { id: 'super-uid', status: 'active', role: 'superAdmin', organizationId: null };

      function asSuperAdmin(headers: Record<string, string>, extra: Partial<Request> = {}) {
        req = { method: 'GET', originalUrl: '/api/clients', headers: { authorization: 'Bearer valid-token', ...headers }, ...extra };
        vi.mocked(auth.verifyIdToken).mockResolvedValue({ uid: 'super-uid' } as never);
        vi.mocked(prisma.user.findUnique).mockResolvedValue(superAdmin as never);
      }

      it('데모 기관(SA_TEST_ORG_ID)을 승인 상태일 때만 임시 소속으로 잡는다 — 가장 오래된 실기관이 아니다', async () => {
        vi.stubEnv('SA_TEST_ORG_ID', 'org-demo');
        asSuperAdmin({ 'x-sa-test-role': 'admin' });
        vi.mocked(prisma.organization.findFirst).mockResolvedValue({ id: 'org-demo' } as never);

        await authenticate(req as Request, res as Response, next);

        expect(prisma.organization.findFirst).toHaveBeenCalledWith(
          expect.objectContaining({ where: { id: 'org-demo', status: 'approved' } }),
        );
        expect((req as AuthenticatedRequest).organizationId).toBe('org-demo');
        expect(next).toHaveBeenCalled();
      });

      it('데모 기관이 설정되지 않았으면 503 이고 어떤 기관도 잡지 않는다', async () => {
        vi.stubEnv('SA_TEST_ORG_ID', '');
        asSuperAdmin({ 'x-sa-test-role': 'admin' });

        await authenticate(req as Request, res as Response, next);

        expect(res.status).toHaveBeenCalledWith(503);
        expect(prisma.organization.findFirst).not.toHaveBeenCalled();
        expect(next).not.toHaveBeenCalled();
      });

      it('데모 기관이 없거나 승인 상태가 아니면 503', async () => {
        vi.stubEnv('SA_TEST_ORG_ID', 'org-gone');
        asSuperAdmin({ 'x-sa-test-role': 'admin' });
        vi.mocked(prisma.organization.findFirst).mockResolvedValue(null);

        await authenticate(req as Request, res as Response, next);

        expect(res.status).toHaveBeenCalledWith(503);
        expect(next).not.toHaveBeenCalled();
      });

      it.each(['POST', 'PATCH', 'PUT', 'DELETE'])('%s 요청은 403 — 체험 모드는 조회만 한다', async (method) => {
        vi.stubEnv('SA_TEST_ORG_ID', 'org-demo');
        asSuperAdmin({ 'x-sa-test-role': 'admin' }, { method });
        vi.mocked(prisma.organization.findFirst).mockResolvedValue({ id: 'org-demo' } as never);

        await authenticate(req as Request, res as Response, next);

        expect(res.status).toHaveBeenCalledWith(403);
        expect(next).not.toHaveBeenCalled();
      });

      it.each(['superAdmin', 'owner', 'ADMIN'])('정의되지 않은 역할 값(%s)은 400', async (role) => {
        vi.stubEnv('SA_TEST_ORG_ID', 'org-demo');
        asSuperAdmin({ 'x-sa-test-role': role });

        await authenticate(req as Request, res as Response, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(next).not.toHaveBeenCalled();
      });

      it.each([
        ['GET', '/api/users/me'],
        ['PATCH', '/api/users/me/fcm-token'],
      ])('본인 계정 경로(%s %s)는 체험 모드를 적용하지 않는다 — 데모 기관이 없어도 로그인이 풀리지 않는다', async (method, path) => {
        vi.stubEnv('SA_TEST_ORG_ID', '');
        asSuperAdmin({ 'x-sa-test-role': 'admin' }, { originalUrl: path, method });

        await authenticate(req as Request, res as Response, next);

        expect(next).toHaveBeenCalled();
        expect((req as AuthenticatedRequest).role).toBe('superAdmin');
      });

      it('superAdmin 이 아닌 사용자가 보낸 체험 헤더는 무시한다', async () => {
        vi.stubEnv('SA_TEST_ORG_ID', 'org-demo');
        req = { method: 'POST', originalUrl: '/api/clients', headers: { authorization: 'Bearer valid-token', 'x-sa-test-role': 'admin' } };
        vi.mocked(auth.verifyIdToken).mockResolvedValue({ uid: 'emp-uid' } as never);
        vi.mocked(prisma.user.findUnique).mockResolvedValue({
          id: 'emp-uid', status: 'active', role: 'employee', organizationId: 'org-1',
        } as never);

        await authenticate(req as Request, res as Response, next);

        expect(next).toHaveBeenCalled();
        expect((req as AuthenticatedRequest).role).toBe('employee');
        expect((req as AuthenticatedRequest).organizationId).toBe('org-1');
        expect(prisma.organization.findFirst).not.toHaveBeenCalled();
      });
    });
  });

  describe('requireSuperAdmin', () => {
    it('슈퍼관리자면 통과한다', () => {
      (req as AuthenticatedRequest).role = 'superAdmin';
      requireSuperAdmin(req as Request, res as Response, next);
      expect(next).toHaveBeenCalled();
    });

    it('슈퍼관리자가 아니면 403을 반환한다', () => {
      (req as AuthenticatedRequest).role = 'admin';
      requireSuperAdmin(req as Request, res as Response, next);
      expect(res.status).toHaveBeenCalledWith(403);
    });
  });

  describe('requireAdmin', () => {
    it('superAdmin, admin이면 통과한다', () => {
      (req as AuthenticatedRequest).role = 'admin';
      requireAdmin(req as Request, res as Response, next);
      expect(next).toHaveBeenCalledTimes(1);

      (req as AuthenticatedRequest).role = 'superAdmin';
      requireAdmin(req as Request, res as Response, next);
      expect(next).toHaveBeenCalledTimes(2);
    });

    it('관리자가 아니면 403을 반환한다', () => {
      (req as AuthenticatedRequest).role = 'employee';
      requireAdmin(req as Request, res as Response, next);
      expect(res.status).toHaveBeenCalledWith(403);
    });
  });

  describe('requireRole', () => {
    it('허용된 역할 중 하나면 통과한다', () => {
      (req as AuthenticatedRequest).role = 'teamLeader';
      const middleware = requireRole('superAdmin', 'admin', 'teamLeader');
      middleware(req as Request, res as Response, next);
      expect(next).toHaveBeenCalled();
    });

    it('허용된 역할이 아니면 403을 반환한다', () => {
      (req as AuthenticatedRequest).role = 'employee';
      const middleware = requireRole('superAdmin', 'admin', 'teamLeader');
      middleware(req as Request, res as Response, next);
      expect(res.status).toHaveBeenCalledWith(403);
    });
  });

  describe('canEditRecord', () => {
    const record = { createdById: 'author-1' };

    it('superAdmin, admin, teamLeader는 자신이 작성하지 않아도 true를 반환한다', () => {
      expect(canEditRecord(record, { role: 'superAdmin' } as never)).toBe(true);
      expect(canEditRecord(record, { role: 'admin' } as never)).toBe(true);
      expect(canEditRecord(record, { role: 'teamLeader' } as never)).toBe(true);
    });

    it('employee, instructor는 본인이 작성자일 때만 true를 반환한다', () => {
      expect(canEditRecord(record, { role: 'employee', uid: 'author-1' } as never)).toBe(true);
      expect(canEditRecord(record, { role: 'instructor', uid: 'author-1' } as never)).toBe(true);
    });

    it('employee, instructor가 작성자가 아니면 false를 반환한다', () => {
      expect(canEditRecord(record, { role: 'employee', uid: 'other-uid' } as never)).toBe(false);
    });
  });

  describe('checkCategoryAccess', () => {
    it('카테고리가 존재하지 않으면 404 예외를 던진다', async () => {
      vi.mocked(prisma.category.findFirst).mockResolvedValue(null);
      await expect(
        checkCategoryAccess('cat-1', 'org-1', 'employee', 'user-1')
      ).rejects.toMatchObject({ status: 404 });
    });

    it('admin은 배정과 무관하게 추가 확인 없이 통과한다', async () => {
      const mockCategory = {
        id: 'cat-1',
        assignedUserIds: ['other-uid'],
        instructorUserIds: [],
        assignedTeamIds: [],
      };
      vi.mocked(prisma.category.findFirst).mockResolvedValue(mockCategory as never);

      const result = await checkCategoryAccess('cat-1', 'org-1', 'admin', 'user-1');
      expect(result).toEqual(mockCategory);
    });

    it('employee도 담당 검사를 받는다 — 미지정은 통과', async () => {
      // 정책 변경: 예전에는 employee가 검사에서 아예 빠져 남의 담당 사업에도 쓸 수 있었다.
      const mockCategory = {
        id: 'cat-1',
        assignedUserIds: [],
        instructorUserIds: [],
        assignedTeamIds: [],
      };
      vi.mocked(prisma.category.findFirst).mockResolvedValue(mockCategory as never);

      const result = await checkCategoryAccess('cat-1', 'org-1', 'employee', 'user-1');
      expect(result).toEqual(mockCategory);
    });

    it('employee가 남에게 배정된 사업에 접근하면 403', async () => {
      const mockCategory = {
        id: 'cat-1',
        assignedUserIds: ['other-uid'],
        instructorUserIds: [],
        assignedTeamIds: [],
      };
      vi.mocked(prisma.category.findFirst).mockResolvedValue(mockCategory as never);
      vi.mocked(prisma.user.findUnique).mockResolvedValue({ teamId: null } as never);

      await expect(
        checkCategoryAccess('cat-1', 'org-1', 'employee', 'user-1')
      ).rejects.toMatchObject({ status: 403 });
    });

    it('nutritionist도 같은 기준으로 막힌다', async () => {
      const mockCategory = {
        id: 'cat-1',
        assignedUserIds: ['other-uid'],
        instructorUserIds: [],
        assignedTeamIds: [],
      };
      vi.mocked(prisma.category.findFirst).mockResolvedValue(mockCategory as never);
      vi.mocked(prisma.user.findUnique).mockResolvedValue({ teamId: null } as never);

      await expect(
        checkCategoryAccess('cat-1', 'org-1', 'nutritionist', 'user-1')
      ).rejects.toMatchObject({ status: 403 });
    });

    it('instructor: 본인이 담당자로 지정된 경우 통과한다', async () => {
      const mockCategory = {
        id: 'cat-1',
        assignedUserIds: ['user-1'],
        instructorUserIds: [],
        assignedTeamIds: [],
      };
      vi.mocked(prisma.category.findFirst).mockResolvedValue(mockCategory as never);

      const result = await checkCategoryAccess('cat-1', 'org-1', 'instructor', 'user-1');
      expect(result).toEqual(mockCategory);
    });

    it('instructor: 지정되지 않은 전원 허용 사업인 경우 통과한다', async () => {
      const mockCategory = {
        id: 'cat-1',
        assignedUserIds: [],
        instructorUserIds: [],
        assignedTeamIds: [],
      };
      vi.mocked(prisma.category.findFirst).mockResolvedValue(mockCategory as never);

      const result = await checkCategoryAccess('cat-1', 'org-1', 'instructor', 'user-1');
      expect(result).toEqual(mockCategory);
    });

    it('instructor: 담당자, 강사, 팀도 아닌 경우 403 예외를 던진다', async () => {
      const mockCategory = {
        id: 'cat-1',
        assignedUserIds: ['other-user'],
        instructorUserIds: [],
        assignedTeamIds: ['other-team'],
      };
      vi.mocked(prisma.category.findFirst).mockResolvedValue(mockCategory as never);
      vi.mocked(prisma.user.findUnique).mockResolvedValue({ teamId: 'my-team' } as never);

      await expect(
        checkCategoryAccess('cat-1', 'org-1', 'instructor', 'user-1')
      ).rejects.toMatchObject({ status: 403 });
    });
  });
});

// 미들웨어가 이미 읽은 teamId(null 포함)를 넘기면 사용자를 다시 읽지 않는다.
// 예전에는 null 을 "모름"으로 봐서, 팀이 없는 팀장·강사는 호출마다 DB 를 한 번 더 왕복했다.
describe('scopeCategoriesForRole — teamId 재조회', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.category.findMany).mockResolvedValue([] as never);
  });

  it('teamId 를 null 로 넘기면(팀 없음) 사용자를 다시 읽지 않는다', async () => {
    await scopeCategoriesForRole('org-1', 'teamLeader', 'u1', undefined, null);
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it('teamId 를 넘기지 않았을 때만 사용자에게서 읽는다', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ teamId: 't1' } as never);
    await scopeCategoriesForRole('org-1', 'teamLeader', 'u1');
    expect(prisma.user.findUnique).toHaveBeenCalledTimes(1);
  });
});
