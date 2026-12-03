import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    organization: { findUnique: vi.fn(), update: vi.fn() },
    user: { findFirst: vi.fn(), findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn() },
  },
}));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));

import router from '../routes/users.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';
import type { Role } from '../middleware/auth.js';

function makeApp(opts: { role: Role; uid: string; organizationId: string | null }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, opts);
    next();
  });
  app.use('/api/users', router);
  app.use(errorHandler);
  return app;
}

const adminApp = makeApp({ role: 'admin', uid: 'admin-uid', organizationId: 'org1' });
const perms = { dashboard: 'write', records: 'read' };

beforeEach(() => {
  vi.mocked(prisma.user.findFirst).mockReset();
  vi.mocked(prisma.user.update).mockReset();
});

function targetIs(role: string) {
  vi.mocked(prisma.user.findFirst).mockResolvedValueOnce({ id: 'u1', role, organizationId: 'org1' } as never);
  vi.mocked(prisma.user.update).mockResolvedValueOnce({ id: 'u1', adminPagePermissions: perms } as never);
}

describe('PATCH /api/users/:id/page-permissions', () => {
  it('관리자가 아니면 403', async () => {
    const tlApp = makeApp({ role: 'teamLeader', uid: 't1', organizationId: 'org1' });
    const res = await request(tlApp).patch('/api/users/u1/page-permissions').send({ permissions: perms });
    expect(res.status).toBe(403);
  });

  // 직원 관리 화면은 팀장에게도 "이 직원만 따로 설정" 패널을 보여 주고,
  // 권한 해석(resolveRolePermissions)도 팀장의 개별 설정을 반영한다.
  // 저장만 400으로 막혀 Sentry(JAVASCRIPT-REACT-6W)에 잡혔다.
  it.each(['employee', 'instructor', 'nutritionist', 'teamLeader'])('%s 대상은 저장된다', async (role) => {
    targetIs(role);
    const res = await request(adminApp).patch('/api/users/u1/page-permissions').send({ permissions: perms });
    expect(res.status).toBe(200);
    expect(vi.mocked(prisma.user.update)).toHaveBeenCalledWith({
      where: { id: 'u1', organizationId: 'org1' },
      data: { adminPagePermissions: perms },
    });
  });

  it('팀장의 개별 설정을 해제(null)할 수 있다', async () => {
    targetIs('teamLeader');
    const res = await request(adminApp).patch('/api/users/u1/page-permissions').send({ permissions: null });
    expect(res.status).toBe(200);
    expect(vi.mocked(prisma.user.update)).toHaveBeenCalledTimes(1);
  });

  it('관리자 대상은 400 — 관리자는 항상 전체 권한이라 개별 설정이 의미 없다', async () => {
    targetIs('admin');
    const res = await request(adminApp).patch('/api/users/u1/page-permissions').send({ permissions: perms });
    expect(res.status).toBe(400);
    expect(vi.mocked(prisma.user.update)).not.toHaveBeenCalled();
  });

  it('다른 기관 사용자는 404', async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce(null);
    const res = await request(adminApp).patch('/api/users/u1/page-permissions').send({ permissions: perms });
    expect(res.status).toBe(404);
  });
});
