import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    user: { findUnique: vi.fn(), upsert: vi.fn() },
    organization: { findUnique: vi.fn(), upsert: vi.fn() },
  },
}));

const getUserByEmail = vi.fn();
const updateAuthUser = vi.fn();
const setCustomUserClaims = vi.fn();
vi.mock('../lib/firebaseAdmin.js', () => ({
  auth: {
    getUserByEmail: (...args: unknown[]) => getUserByEmail(...args),
    updateUser: (...args: unknown[]) => updateAuthUser(...args),
    setCustomUserClaims: (...args: unknown[]) => setCustomUserClaims(...args),
  },
}));

// Firestore organizations/{id} 조회(승인 상태 검증) 흉내
const orgDocGet = vi.fn();
vi.mock('firebase-admin/firestore', () => ({
  getFirestore: () => ({
    collection: () => ({ doc: () => ({ get: orgDocGet }) }),
  }),
}));

import usersRouter from '../routes/users.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';
import type { Role } from '../middleware/auth.js';

function makeApp(auth: { uid: string; role: Role; organizationId: string | null }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { Object.assign(req, auth); next(); });
  app.use('/api/users', usersRouter);
  app.use(errorHandler);
  return app;
}

const superAdmin = { uid: 'sa1', role: 'superAdmin' as Role, organizationId: null };

beforeEach(() => {
  vi.mocked(prisma.user.findUnique).mockReset();
  vi.mocked(prisma.user.upsert).mockReset();
  vi.mocked(prisma.organization.findUnique).mockReset();
  getUserByEmail.mockReset();
  updateAuthUser.mockReset();
  setCustomUserClaims.mockReset();
  orgDocGet.mockReset();
  // 기본: 승인된 기관 + PG 행 존재
  orgDocGet.mockResolvedValue({ exists: true, data: () => ({ status: 'approved', name: '복지관' }) });
  vi.mocked(prisma.organization.findUnique).mockResolvedValue({ id: 'org1' } as never);
  setCustomUserClaims.mockResolvedValue(undefined);
});

describe('POST /api/users/restore — 비활성 계정 복원 (Functions restoreUser 이관)', () => {
  it('Auth re-enable + PG upsert + 클레임 설정을 수행한다', async () => {
    getUserByEmail.mockResolvedValueOnce({ uid: 'u9', disabled: true, displayName: '김복원' });
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(null);
    vi.mocked(prisma.user.upsert).mockResolvedValueOnce({ id: 'u9' } as never);
    updateAuthUser.mockResolvedValueOnce(undefined);

    const res = await request(makeApp(superAdmin))
      .post('/api/users/restore')
      .send({ email: 'kim@test.or.kr', organizationId: 'org1' });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, uid: 'u9' });
    expect(updateAuthUser).toHaveBeenCalledWith('u9', { disabled: false });
    const upsert = vi.mocked(prisma.user.upsert).mock.calls[0][0];
    expect(upsert.where).toEqual({ id: 'u9' });
    expect(upsert.create).toMatchObject({ id: 'u9', email: 'kim@test.or.kr', organizationId: 'org1', role: 'employee' });
    expect(setCustomUserClaims).toHaveBeenCalledWith('u9', { role: 'employee', orgId: 'org1' });
  });

  it('활성 계정 + PG 소속 존재면 409', async () => {
    getUserByEmail.mockResolvedValueOnce({ uid: 'u9', disabled: false });
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ id: 'u9', organizationId: 'org1' } as never);

    const res = await request(makeApp(superAdmin))
      .post('/api/users/restore')
      .send({ email: 'kim@test.or.kr', organizationId: 'org1' });

    expect(res.status).toBe(409);
    expect(vi.mocked(prisma.user.upsert)).not.toHaveBeenCalled();
  });

  it('승인되지 않은 기관이면 404', async () => {
    orgDocGet.mockReset();
    orgDocGet.mockResolvedValueOnce({ exists: true, data: () => ({ status: 'pending' }) });

    const res = await request(makeApp(superAdmin))
      .post('/api/users/restore')
      .send({ email: 'kim@test.or.kr', organizationId: 'orgP' });

    expect(res.status).toBe(404);
    expect(getUserByEmail).not.toHaveBeenCalled();
  });

  it('Auth 계정이 없으면 404', async () => {
    getUserByEmail.mockRejectedValueOnce(Object.assign(new Error('nf'), { code: 'auth/user-not-found' }));

    const res = await request(makeApp(superAdmin))
      .post('/api/users/restore')
      .send({ email: 'ghost@test.or.kr', organizationId: 'org1' });

    expect(res.status).toBe(404);
  });

  it('superAdmin이 아니면 403', async () => {
    const res = await request(makeApp({ uid: 'a1', role: 'admin', organizationId: 'org1' }))
      .post('/api/users/restore')
      .send({ email: 'kim@test.or.kr', organizationId: 'org1' });

    expect(res.status).toBe(403);
  });
});
