import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    user: { update: vi.fn() },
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

function makeApp(auth: { uid: string; role: Role; organizationId: string | null }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { Object.assign(req, auth); next(); });
  app.use('/api/users', usersRouter);
  app.use(errorHandler);
  return app;
}

const employee = { uid: 'u1', role: 'employee' as Role, organizationId: 'org1' };

beforeEach(() => {
  vi.mocked(prisma.user.update).mockReset();
});

describe('PATCH /api/users/me/fcm-token — FCM 토큰 저장 (PG 정본)', () => {
  it('본인 행에 토큰을 저장한다', async () => {
    vi.mocked(prisma.user.update).mockResolvedValueOnce({ id: 'u1' } as never);

    const res = await request(makeApp(employee))
      .patch('/api/users/me/fcm-token')
      .send({ fcmToken: 'a'.repeat(32) });

    expect(res.status).toBe(200);
    expect(vi.mocked(prisma.user.update)).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'u1' }, data: { fcmToken: 'a'.repeat(32) } }),
    );
  });

  it('null로 토큰을 해제할 수 있다', async () => {
    vi.mocked(prisma.user.update).mockResolvedValueOnce({ id: 'u1' } as never);

    const res = await request(makeApp(employee))
      .patch('/api/users/me/fcm-token')
      .send({ fcmToken: null });

    expect(res.status).toBe(200);
    expect(vi.mocked(prisma.user.update).mock.calls[0][0].data).toEqual({ fcmToken: null });
  });

  it('비정상 토큰(너무 김)은 400', async () => {
    const res = await request(makeApp(employee))
      .patch('/api/users/me/fcm-token')
      .send({ fcmToken: 'x'.repeat(600) });

    expect(res.status).toBe(400);
    expect(vi.mocked(prisma.user.update)).not.toHaveBeenCalled();
  });
});
