import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import type { Role } from '../middleware/auth.js';

// 2026-10-17 권한 감사에서 나온 직원 관리 경계 세 가지를 고정한다.
//   ① 기관 admin 이 그 기관에 소속된 superAdmin 을 강등·차단·삭제하던 경로
//   ② 팀장이 자기 팀에 속한 admin(또는 자기 자신)의 재직 상태를 바꾸던 경로
//   ③ PATCH /users/:id 로 역할을 바꾸면 감사 로그가 남지 않던 경로(절대 규칙 9)

const { setCustomUserClaims, revokeRefreshTokens, deleteUser, auditCreate } = vi.hoisted(() => ({
  setCustomUserClaims: vi.fn(),
  revokeRefreshTokens: vi.fn(),
  deleteUser: vi.fn(),
  auditCreate: vi.fn(),
}));

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    user: { findFirst: vi.fn(), update: vi.fn(), delete: vi.fn() },
    team: { findFirst: vi.fn() },
    auditLog: { create: auditCreate },
  },
}));

vi.mock('../lib/firebaseAdmin.js', () => ({
  auth: { setCustomUserClaims, revokeRefreshTokens, deleteUser },
}));

vi.mock('firebase-admin/firestore', () => ({
  getFirestore: () => ({ collection: () => ({ doc: () => ({ delete: vi.fn() }) }) }),
}));

import usersRouter from '../routes/users.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';

function makeApp(auth: { uid: string; role: Role; organizationId: string | null; teamId?: string | null }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { Object.assign(req, { teamId: null, ...auth }); next(); });
  app.use('/api/users', usersRouter);
  app.use(errorHandler);
  return app;
}

const ADMIN = { uid: 'adminUid', role: 'admin' as Role, organizationId: 'orgA' };
const SA = { uid: 'saUid', role: 'superAdmin' as Role, organizationId: null };
const LEADER = { uid: 'leaderUid', role: 'teamLeader' as Role, organizationId: 'orgA', teamId: 'team1' };

// 기관에 가입한 superAdmin(승격해도 소속은 그대로 남는다 — superAdminService.promoteSuperAdmin)
const SA_MEMBER = { id: 'saMemberUid', name: '운영자', role: 'superAdmin', organizationId: 'orgA', teamId: 'team1', status: 'active' };
const EMPLOYEE = { id: 'empUid', name: '직원', role: 'employee', organizationId: 'orgA', teamId: 'team1', status: 'active' };
const TEAM_ADMIN = { id: 'teamAdminUid', name: '관리자', role: 'admin', organizationId: 'orgA', teamId: 'team1', status: 'active' };
const SELF_LEADER = { id: 'leaderUid', name: '팀장', role: 'teamLeader', organizationId: 'orgA', teamId: 'team1', status: 'active' };

beforeEach(() => {
  vi.mocked(prisma.user.findFirst).mockReset();
  vi.mocked(prisma.user.update).mockReset();
  vi.mocked(prisma.user.delete).mockReset();
  vi.mocked(prisma.team.findFirst).mockReset();
  setCustomUserClaims.mockReset().mockResolvedValue(undefined);
  revokeRefreshTokens.mockReset().mockResolvedValue(undefined);
  deleteUser.mockReset().mockResolvedValue(undefined);
  auditCreate.mockReset().mockResolvedValue({ id: 'audit-1' });
});

describe('① superAdmin 계정은 직원 관리 경로로 바꾸지 않는다', () => {
  it('기관 admin 이 같은 기관 소속 superAdmin 의 역할을 바꾸면 403 이고 아무것도 쓰지 않는다', async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce(SA_MEMBER as never);

    const res = await request(makeApp(ADMIN)).patch('/api/users/saMemberUid/role').send({ role: 'employee' });

    expect(res.status).toBe(403);
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(setCustomUserClaims).not.toHaveBeenCalled();
  });

  it('superAdmin 도 /role 로 다른 superAdmin 을 강등하지 못한다 — 마지막 1명 보호·세션 회수는 /api/super-admins 에 있다', async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce(SA_MEMBER as never);

    const res = await request(makeApp(SA)).patch('/api/users/saMemberUid/role').send({ role: 'employee' });

    expect(res.status).toBe(403);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('기관 admin 이 superAdmin 을 차단(PATCH status)하면 403', async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce(SA_MEMBER as never);

    const res = await request(makeApp(ADMIN)).patch('/api/users/saMemberUid').send({ status: 'disabled' });

    expect(res.status).toBe(403);
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(revokeRefreshTokens).not.toHaveBeenCalled();
  });

  it('기관 admin 이 superAdmin 을 삭제하면 403 이고 PG·Auth 어느 쪽도 지우지 않는다', async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce(SA_MEMBER as never);

    const res = await request(makeApp(ADMIN)).delete('/api/users/saMemberUid');

    expect(res.status).toBe(403);
    expect(prisma.user.delete).not.toHaveBeenCalled();
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it('일반 직원의 역할 변경·삭제는 그대로 된다(회귀)', async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce(EMPLOYEE as never);
    vi.mocked(prisma.user.update).mockResolvedValueOnce({ ...EMPLOYEE, role: 'instructor' } as never);
    const role = await request(makeApp(ADMIN)).patch('/api/users/empUid/role').send({ role: 'instructor' });
    expect(role.status).toBe(200);

    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce(EMPLOYEE as never);
    const del = await request(makeApp(ADMIN)).delete('/api/users/empUid');
    expect(del.status).toBe(204);
    expect(deleteUser).toHaveBeenCalledWith('empUid');
  });
});

describe('② 팀장이 고칠 수 있는 범위', () => {
  it('자기 팀에 속한 admin 을 차단하면 403', async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce(TEAM_ADMIN as never);

    const res = await request(makeApp(LEADER)).patch('/api/users/teamAdminUid').send({ status: 'disabled' });

    expect(res.status).toBe(403);
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(setCustomUserClaims).not.toHaveBeenCalled();
  });

  it('자기 팀 admin 의 이름·연락처도 고치지 못한다', async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce(TEAM_ADMIN as never);

    const res = await request(makeApp(LEADER)).patch('/api/users/teamAdminUid').send({ phone: '010-0000-0000' });

    expect(res.status).toBe(403);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('자기 자신의 재직 상태는 바꾸지 못한다', async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce(SELF_LEADER as never);

    const res = await request(makeApp(LEADER)).patch('/api/users/leaderUid').send({ status: 'onLeave' });

    expect(res.status).toBe(403);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('자기 이름·연락처는 고칠 수 있다(회귀)', async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce(SELF_LEADER as never);
    vi.mocked(prisma.user.update).mockResolvedValueOnce({ ...SELF_LEADER, phone: '010-1111-2222' } as never);

    const res = await request(makeApp(LEADER)).patch('/api/users/leaderUid').send({ phone: '010-1111-2222' });

    expect(res.status).toBe(200);
  });

  it('자기 팀 직원의 상태는 바꿀 수 있다(회귀)', async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce(EMPLOYEE as never);
    vi.mocked(prisma.user.update).mockResolvedValueOnce({ ...EMPLOYEE, status: 'onLeave' } as never);

    const res = await request(makeApp(LEADER)).patch('/api/users/empUid').send({ status: 'onLeave' });

    expect(res.status).toBe(200);
  });
});

describe('③ PATCH /users/:id 로 역할을 바꾸면 감사 로그가 남는다', () => {
  function auditRows() {
    return auditCreate.mock.calls.map((c) => (c[0] as { data: Record<string, unknown> }).data);
  }

  it('역할이 바뀌면 USER_ROLE_CHANGE 를 이전·새 역할과 함께 남긴다', async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce(EMPLOYEE as never);
    vi.mocked(prisma.user.update).mockResolvedValueOnce({ ...EMPLOYEE, role: 'teamLeader' } as never);

    const res = await request(makeApp(ADMIN)).patch('/api/users/empUid').send({ role: 'teamLeader', name: '직원' });

    expect(res.status).toBe(200);
    // 응답 모양은 그대로 — 갱신된 사용자
    expect(res.body.role).toBe('teamLeader');
    const rows = auditRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      organizationId: 'orgA',
      action: 'USER_ROLE_CHANGE',
      actorUid: 'adminUid',
      targetType: 'User',
      targetId: 'empUid',
      metadata: { newRole: 'teamLeader', previousRole: 'employee', actorRole: 'admin', source: 'profile' },
    });
  });

  it('같은 역할을 다시 보내거나 역할 외 항목만 바꾸면 남기지 않는다', async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce(EMPLOYEE as never);
    vi.mocked(prisma.user.update).mockResolvedValueOnce(EMPLOYEE as never);
    await request(makeApp(ADMIN)).patch('/api/users/empUid').send({ role: 'employee' });

    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce(EMPLOYEE as never);
    vi.mocked(prisma.user.update).mockResolvedValueOnce({ ...EMPLOYEE, name: '새이름' } as never);
    await request(makeApp(ADMIN)).patch('/api/users/empUid').send({ name: '새이름' });

    expect(auditCreate).not.toHaveBeenCalled();
  });
});
