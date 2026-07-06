import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    user: { findMany: vi.fn(), findFirst: vi.fn(), count: vi.fn(), update: vi.fn() },
  },
}));

const setCustomUserClaims = vi.fn();
vi.mock('../lib/firebaseAdmin.js', () => ({
  auth: { setCustomUserClaims: (...args: unknown[]) => setCustomUserClaims(...args) },
}));

import superAdminsRouter from '../routes/superAdmins.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';
import { requireSuperAdmin, type Role } from '../middleware/auth.js';

function makeApp(auth: { uid: string; role: Role; organizationId: string | null }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { Object.assign(req, auth); next(); });
  app.use('/api/super-admins', requireSuperAdmin, superAdminsRouter);
  app.use(errorHandler);
  return app;
}

const sa = { uid: 'sa1', role: 'superAdmin' as Role, organizationId: null };

beforeEach(() => {
  vi.mocked(prisma.user.findMany).mockReset();
  vi.mocked(prisma.user.findFirst).mockReset();
  vi.mocked(prisma.user.count).mockReset();
  vi.mocked(prisma.user.update).mockReset();
  setCustomUserClaims.mockReset();
  setCustomUserClaims.mockResolvedValue(undefined);
});

describe('/api/super-admins — 슈퍼관리자 관리 (PG 정본)', () => {
  it('GET: PG에서 superAdmin 목록을 반환한다', async () => {
    vi.mocked(prisma.user.findMany).mockResolvedValueOnce([
      { id: 'sa1', name: '관리자1', email: 'a@x.kr' },
    ] as never);

    const res = await request(makeApp(sa)).get('/api/super-admins');

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    const where = vi.mocked(prisma.user.findMany).mock.calls[0][0]?.where as Record<string, unknown>;
    expect(where.role).toBe('superAdmin');
  });

  it('POST: 이메일로 사용자를 찾아 superAdmin으로 승격하고 클레임을 갱신한다', async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce({
      id: 'u2', email: 'new@x.kr', role: 'employee', organizationId: 'org1',
    } as never);
    vi.mocked(prisma.user.update).mockResolvedValueOnce({ id: 'u2' } as never);

    const res = await request(makeApp(sa)).post('/api/super-admins').send({ email: 'new@x.kr' });

    expect(res.status).toBe(200);
    expect(vi.mocked(prisma.user.update)).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'u2' }, data: { role: 'superAdmin' } }),
    );
    expect(setCustomUserClaims).toHaveBeenCalledWith('u2', { role: 'superAdmin', orgId: 'org1' });
  });

  it('POST: 미가입 이메일은 404', async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce(null);

    const res = await request(makeApp(sa)).post('/api/super-admins').send({ email: 'ghost@x.kr' });

    expect(res.status).toBe(404);
  });

  it('POST: 이미 superAdmin이면 409', async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce({ id: 'u2', role: 'superAdmin' } as never);

    const res = await request(makeApp(sa)).post('/api/super-admins').send({ email: 'a@x.kr' });

    expect(res.status).toBe(409);
    expect(vi.mocked(prisma.user.update)).not.toHaveBeenCalled();
  });

  it('DELETE: employee로 강등하고 클레임을 갱신한다', async () => {
    vi.mocked(prisma.user.count).mockResolvedValueOnce(2);
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce({
      id: 'u2', role: 'superAdmin', organizationId: 'org1',
    } as never);
    vi.mocked(prisma.user.update).mockResolvedValueOnce({ id: 'u2' } as never);

    const res = await request(makeApp(sa)).delete('/api/super-admins/u2');

    expect(res.status).toBe(200);
    expect(vi.mocked(prisma.user.update)).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'u2' }, data: { role: 'employee' } }),
    );
    expect(setCustomUserClaims).toHaveBeenCalledWith('u2', { role: 'employee', orgId: 'org1' });
  });

  it('DELETE: 마지막 1명은 제거 불가(400)', async () => {
    vi.mocked(prisma.user.count).mockResolvedValueOnce(1);

    const res = await request(makeApp(sa)).delete('/api/super-admins/u2');

    expect(res.status).toBe(400);
    expect(vi.mocked(prisma.user.update)).not.toHaveBeenCalled();
  });

  it('DELETE: 본인 제거 불가(400)', async () => {
    vi.mocked(prisma.user.count).mockResolvedValueOnce(3);

    const res = await request(makeApp(sa)).delete('/api/super-admins/sa1');

    expect(res.status).toBe(400);
  });

  it('superAdmin이 아니면 403', async () => {
    const res = await request(makeApp({ uid: 'a1', role: 'admin', organizationId: 'org1' }))
      .get('/api/super-admins');

    expect(res.status).toBe(403);
  });
});
