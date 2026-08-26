import { describe, it, expect, vi, beforeEach } from 'vitest';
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
  AuthenticatedRequest,
} from '../middleware/auth.js';

describe('Auth Middleware', () => {
  let req: Partial<Request>;
  let res: Partial<Response>;
  let next: NextFunction;

  beforeEach(() => {
    vi.clearAllMocks();
    req = { headers: {} };
    res = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis(),
    };
    next = vi.fn();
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

    it('superAdmin 체험 모드 헤더가 있으면 임시 권한을 주입한다', async () => {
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
      vi.mocked(prisma.organization.findFirst).mockResolvedValue({ id: 'org-first' } as never);

      await authenticate(req as Request, res as Response, next);

      const r = req as AuthenticatedRequest;
      expect(r.role).toBe('instructor');
      expect(r.organizationId).toBe('org-first');
      expect(next).toHaveBeenCalled();
    });

    it('superAdmin 체험 모드는 삭제된 기관을 건너뛰고 승인된 기관을 잡는다', async () => {
      req.headers = {
        authorization: 'Bearer valid-token',
        'x-sa-test-role': 'admin',
      };
      vi.mocked(auth.verifyIdToken).mockResolvedValue({ uid: 'super-uid' } as never);
      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: 'super-uid',
        status: 'active',
        role: 'superAdmin',
        organizationId: null,
      } as never);
      vi.mocked(prisma.organization.findFirst).mockResolvedValue({ id: 'org-approved' } as never);

      await authenticate(req as Request, res as Response, next);

      // 승인(approved) 기관만 후보로 조회해야 한다 — deleted/rejected/pending 껍데기 기관 배제
      expect(prisma.organization.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { status: 'approved' } })
      );
      expect((req as AuthenticatedRequest).organizationId).toBe('org-approved');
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
