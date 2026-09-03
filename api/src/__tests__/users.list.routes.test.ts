/**
 * GET /api/users — 직원 목록의 조회 범위.
 *
 * superAdmin이 organizationId 없이 호출하면 where가 비어 전 기관 사용자의
 * email·phone이 상한 없이 전부 나갔다(2026-09-03 전수 감사). 관리자 화면
 * (useEmployeeManager 등)은 orgId 없이 호출하므로, superAdmin이 그 화면을 열면
 * 그대로 플랫폼 전체 명부가 됐다.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    user: { findMany: vi.fn() },
  },
}));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));
vi.mock('firebase-admin/firestore', () => ({
  getFirestore: () => ({ collection: () => ({}) }),
}));

import usersRouter from '../routes/users.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';
import type { Role } from '../middleware/auth.js';

function makeApp(auth: { uid: string; role: Role; organizationId: string | null; teamId?: string | null }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { Object.assign(req, { teamId: null, ...auth }); next(); });
  app.use('/api/users', usersRouter);
  app.use(errorHandler);
  return app;
}

function lastFindManyArgs(): Record<string, unknown> {
  return vi.mocked(prisma.user.findMany).mock.calls[0]?.[0] as unknown as Record<string, unknown>;
}

beforeEach(() => {
  vi.mocked(prisma.user.findMany).mockReset();
  vi.mocked(prisma.user.findMany).mockResolvedValue([] as never);
});

describe('GET /api/users — 직원 목록 조회 범위', () => {
  it('superAdmin이 기관을 특정하지 않고 호출하면 400', async () => {
    const app = makeApp({ uid: 'sa1', role: 'superAdmin', organizationId: null });

    const res = await request(app).get('/api/users');

    expect(res.status).toBe(400);
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });

  it('superAdmin이 organizationId를 주면 그 기관으로 좁혀 조회한다', async () => {
    const app = makeApp({ uid: 'sa1', role: 'superAdmin', organizationId: null });

    const res = await request(app).get('/api/users?organizationId=orgX');

    expect(res.status).toBe(200);
    expect(lastFindManyArgs()).toMatchObject({ where: { organizationId: 'orgX' } });
  });

  it('기관에 소속된 superAdmin은 쿼리가 없으면 자기 기관으로 조회한다', async () => {
    const app = makeApp({ uid: 'sa1', role: 'superAdmin', organizationId: 'org1' });

    const res = await request(app).get('/api/users');

    expect(res.status).toBe(200);
    expect(lastFindManyArgs()).toMatchObject({ where: { organizationId: 'org1' } });
  });

  it('admin은 항상 자기 기관으로 좁혀지고 상한이 걸린다', async () => {
    const app = makeApp({ uid: 'a1', role: 'admin', organizationId: 'org1' });

    const res = await request(app).get('/api/users?organizationId=other-org');

    expect(res.status).toBe(200);
    // 쿼리로 남의 기관을 지정해도 무시된다
    expect(lastFindManyArgs()).toMatchObject({ where: { organizationId: 'org1' }, take: 500 });
  });

  it('teamLeader는 자기 팀으로 좁혀진다', async () => {
    const app = makeApp({ uid: 'tl1', role: 'teamLeader', organizationId: 'org1', teamId: 'team-1' });

    const res = await request(app).get('/api/users');

    expect(res.status).toBe(200);
    expect(lastFindManyArgs()).toMatchObject({ where: { organizationId: 'org1', teamId: 'team-1' } });
  });

  it('employee는 403', async () => {
    const app = makeApp({ uid: 'e1', role: 'employee', organizationId: 'org1' });

    const res = await request(app).get('/api/users');

    expect(res.status).toBe(403);
  });
});
