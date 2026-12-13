import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    user: { findMany: vi.fn(), findFirst: vi.fn(), count: vi.fn(), update: vi.fn() },
  },
}));

const setCustomUserClaims = vi.fn();
const revokeRefreshTokens = vi.fn();
const getUser = vi.fn();
vi.mock('../lib/firebaseAdmin.js', () => ({
  auth: {
    setCustomUserClaims: (...args: unknown[]) => setCustomUserClaims(...args),
    revokeRefreshTokens: (...args: unknown[]) => revokeRefreshTokens(...args),
    getUser: (...args: unknown[]) => getUser(...args),
  },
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
  revokeRefreshTokens.mockReset();
  revokeRefreshTokens.mockResolvedValue(undefined);
  getUser.mockReset();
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
    vi.mocked(prisma.user.findMany).mockResolvedValueOnce([{
      id: 'u2', email: 'new@x.kr', role: 'employee', organizationId: 'org1',
    }] as never);
    vi.mocked(prisma.user.update).mockResolvedValueOnce({ id: 'u2' } as never);

    const res = await request(makeApp(sa)).post('/api/super-admins').send({ email: 'new@x.kr' });

    expect(res.status).toBe(200);
    expect(vi.mocked(prisma.user.update)).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'u2' }, data: { role: 'superAdmin' } }),
    );
    expect(setCustomUserClaims).toHaveBeenCalledWith('u2', { role: 'superAdmin', orgId: 'org1' });
  });

  it('POST: 미가입 이메일은 404', async () => {
    vi.mocked(prisma.user.findMany).mockResolvedValueOnce([] as never);

    const res = await request(makeApp(sa)).post('/api/super-admins').send({ email: 'ghost@x.kr' });

    expect(res.status).toBe(404);
  });

  // 2026-12-13 보안 점검 #2 — 대소문자만 바꿔 같은 이메일을 등록해 둔 다른 계정이 승격되던 틈
  it('POST: 대소문자만 다른 같은 이메일 계정이 둘 이상이면 409, 아무도 승격하지 않는다', async () => {
    vi.mocked(prisma.user.findMany).mockResolvedValueOnce([
      { id: 'real', email: 'new@x.kr', role: 'employee', organizationId: 'org1' },
      { id: 'fake', email: 'New@x.kr', role: 'employee', organizationId: null },
    ] as never);

    const res = await request(makeApp(sa)).post('/api/super-admins').send({ email: 'new@x.kr' });

    expect(res.status).toBe(409);
    expect(vi.mocked(prisma.user.update)).not.toHaveBeenCalled();
    expect(setCustomUserClaims).not.toHaveBeenCalled();
  });

  it('POST: 이미 superAdmin이면 409', async () => {
    vi.mocked(prisma.user.findMany).mockResolvedValueOnce([{ id: 'u2', role: 'superAdmin' }] as never);

    const res = await request(makeApp(sa)).post('/api/super-admins').send({ email: 'a@x.kr' });

    expect(res.status).toBe(409);
    expect(vi.mocked(prisma.user.update)).not.toHaveBeenCalled();
  });

  it('DELETE: employee로 강등하고 클레임 갱신 + 세션을 회수한다', async () => {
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
    expect(revokeRefreshTokens).toHaveBeenCalledWith('u2');
  });

  it('DELETE: 마지막 1명은 제거 불가(400)', async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce({
      id: 'u2', role: 'superAdmin', organizationId: 'org1',
    } as never);
    vi.mocked(prisma.user.count).mockResolvedValueOnce(1);

    const res = await request(makeApp(sa)).delete('/api/super-admins/u2');

    expect(res.status).toBe(400);
    expect(vi.mocked(prisma.user.update)).not.toHaveBeenCalled();
  });

  it('DELETE: 세션 회수 실패 시 500과 재시도 안내를 반환한다 (PG 강등은 유지)', async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce({
      id: 'u2', role: 'superAdmin', organizationId: 'org1',
    } as never);
    vi.mocked(prisma.user.count).mockResolvedValueOnce(2);
    vi.mocked(prisma.user.update).mockResolvedValueOnce({ id: 'u2' } as never);
    revokeRefreshTokens.mockRejectedValueOnce(new Error('firebase down'));

    const res = await request(makeApp(sa)).delete('/api/super-admins/u2');

    expect(res.status).toBe(500);
    expect(res.body.error).toContain('세션 회수');
    expect(vi.mocked(prisma.user.update)).toHaveBeenCalled(); // PG 강등은 이미 반영
  });

  it('DELETE: 이미 강등됐지만 클레임이 남은 대상은 재시도로 클레임·세션을 회수한다', async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce({
      id: 'u2', role: 'employee', organizationId: 'org1',
    } as never);
    getUser.mockResolvedValueOnce({ customClaims: { role: 'superAdmin' } });

    const res = await request(makeApp(sa)).delete('/api/super-admins/u2');

    expect(res.status).toBe(200);
    expect(vi.mocked(prisma.user.update)).not.toHaveBeenCalled(); // PG는 이미 강등됨
    expect(setCustomUserClaims).toHaveBeenCalledWith('u2', { role: 'employee', orgId: 'org1' });
    expect(revokeRefreshTokens).toHaveBeenCalledWith('u2');
  });

  it('DELETE: superAdmin이 아니고 클레임도 정상이면 404', async () => {
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce({
      id: 'u2', role: 'employee', organizationId: 'org1',
    } as never);
    getUser.mockResolvedValueOnce({ customClaims: { role: 'employee' } });

    const res = await request(makeApp(sa)).delete('/api/super-admins/u2');

    expect(res.status).toBe(404);
    expect(setCustomUserClaims).not.toHaveBeenCalled();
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
