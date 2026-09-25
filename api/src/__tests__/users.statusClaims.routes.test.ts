import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import type { Role } from '../middleware/auth.js';

const { setCustomUserClaims, revokeRefreshTokens } = vi.hoisted(() => ({
  setCustomUserClaims: vi.fn(),
  revokeRefreshTokens: vi.fn(),
}));

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    user: { findUnique: vi.fn(), update: vi.fn() },
    team: { findUnique: vi.fn() },
  },
}));

vi.mock('../lib/firebaseAdmin.js', () => ({ auth: { setCustomUserClaims, revokeRefreshTokens } }));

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
const TARGET = { id: 'memberUid', name: '김종원', role: 'employee', organizationId: 'orgA', teamId: null, status: 'active' };

function mockTarget(target: Record<string, unknown>, updated: Record<string, unknown>) {
  vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(target as never);
  vi.mocked(prisma.user.update).mockResolvedValueOnce(updated as never);
}

beforeEach(() => {
  vi.mocked(prisma.user.findUnique).mockReset();
  vi.mocked(prisma.user.update).mockReset();
  setCustomUserClaims.mockReset().mockResolvedValue(undefined);
  revokeRefreshTokens.mockReset().mockResolvedValue(undefined);
});

// Firestore·Storage 규칙은 PG가 아니라 토큰 클레임(orgId·role)만 본다.
// 차단 상태로 바꿨는데 클레임이 남으면 퇴사자가 규칙 기반 자원(급식일지·증빙서류)에 계속 접근한다.
describe('PATCH /api/users/:id — 차단 상태 변경 시 클레임·세션 회수', () => {
  it.each(['resigned', 'disabled'] as const)('%s로 바꾸면 클레임을 비우고 리프레시 토큰을 회수한다', async (status) => {
    mockTarget(TARGET, { ...TARGET, status });

    const res = await request(makeApp(ADMIN)).patch('/api/users/memberUid').send({ status });

    expect(res.status).toBe(200);
    expect(setCustomUserClaims).toHaveBeenCalledWith('memberUid', {});
    expect(revokeRefreshTokens).toHaveBeenCalledWith('memberUid');
  });

  it('역할 변경과 차단이 함께 오면 역할 클레임을 쓰지 않고 비운다', async () => {
    mockTarget(TARGET, { ...TARGET, role: 'admin', status: 'resigned' });

    await request(makeApp(ADMIN)).patch('/api/users/memberUid').send({ role: 'admin', status: 'resigned' });

    expect(setCustomUserClaims).toHaveBeenCalledTimes(1);
    expect(setCustomUserClaims).toHaveBeenCalledWith('memberUid', {});
  });

  it('차단에서 active로 되돌리면 역할·기관 클레임을 복원한다', async () => {
    mockTarget({ ...TARGET, status: 'disabled' }, { ...TARGET, status: 'active' });

    const res = await request(makeApp(ADMIN)).patch('/api/users/memberUid').send({ status: 'active' });

    expect(res.status).toBe(200);
    expect(setCustomUserClaims).toHaveBeenCalledWith('memberUid', { role: 'employee', orgId: 'orgA' });
    expect(revokeRefreshTokens).not.toHaveBeenCalled();
  });

  it('휴직(onLeave)은 차단이 아니므로 클레임을 건드리지 않는다', async () => {
    mockTarget(TARGET, { ...TARGET, status: 'onLeave' });

    await request(makeApp(ADMIN)).patch('/api/users/memberUid').send({ status: 'onLeave' });

    expect(setCustomUserClaims).not.toHaveBeenCalled();
    expect(revokeRefreshTokens).not.toHaveBeenCalled();
  });

  it('세션 회수가 실패하면 500으로 알려 재시도하게 한다(이미 차단된 대상에 다시 보내도 회수한다)', async () => {
    mockTarget(TARGET, { ...TARGET, status: 'resigned' });
    revokeRefreshTokens.mockRejectedValueOnce(new Error('firebase down'));

    const res = await request(makeApp(ADMIN)).patch('/api/users/memberUid').send({ status: 'resigned' });
    expect(res.status).toBe(500);

    mockTarget({ ...TARGET, status: 'resigned' }, { ...TARGET, status: 'resigned' });
    const retry = await request(makeApp(ADMIN)).patch('/api/users/memberUid').send({ status: 'resigned' });
    expect(retry.status).toBe(200);
    expect(revokeRefreshTokens).toHaveBeenCalledTimes(2);
  });

  it('이름만 바꾸면 클레임을 건드리지 않는다(회귀)', async () => {
    mockTarget(TARGET, { ...TARGET, name: '박종원' });

    await request(makeApp(ADMIN)).patch('/api/users/memberUid').send({ name: '박종원' });

    expect(setCustomUserClaims).not.toHaveBeenCalled();
    expect(revokeRefreshTokens).not.toHaveBeenCalled();
  });
});
