import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    user: { findUnique: vi.fn(), update: vi.fn() },
  },
}));
const setCustomUserClaims = vi.fn();
vi.mock('../lib/firebaseAdmin.js', () => ({
  auth: { setCustomUserClaims: (...args: unknown[]) => setCustomUserClaims(...args) },
}));

const fsDelete = vi.fn();
vi.mock('firebase-admin/firestore', () => ({
  getFirestore: () => ({
    collection: () => ({ doc: () => ({ delete: fsDelete }) }),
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
  vi.mocked(prisma.user.update).mockReset();
  fsDelete.mockReset();
  setCustomUserClaims.mockReset();
  setCustomUserClaims.mockResolvedValue(undefined);
});

describe('PATCH /api/users/:id/remove-from-org (슈퍼관리자 직원 제거)', () => {
  it('PG 소속을 비우고 Firestore 미러 문서를 삭제한다', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ id: 'member1' } as never);
    vi.mocked(prisma.user.update).mockResolvedValueOnce({ id: 'member1' } as never);
    fsDelete.mockResolvedValueOnce(undefined);

    const res = await request(makeApp(superAdmin)).patch('/api/users/member1/remove-from-org');

    expect(res.status).toBe(200);
    const arg = vi.mocked(prisma.user.update).mock.calls[0]?.[0] as {
      where: { id: string };
      data: Record<string, unknown>;
    };
    expect(arg.where.id).toBe('member1');
    expect(arg.data).toMatchObject({ organizationId: null, teamId: null, status: 'active' });
    expect(setCustomUserClaims).toHaveBeenCalledWith('member1', {});
    expect(fsDelete).toHaveBeenCalledOnce();
  });

  it('superAdmin이 아니면 403 — admin도 불가', async () => {
    const res = await request(
      makeApp({ uid: 'a1', role: 'admin', organizationId: 'org1' }),
    ).patch('/api/users/member1/remove-from-org');

    expect(res.status).toBe(403);
    expect(vi.mocked(prisma.user.update)).not.toHaveBeenCalled();
    expect(fsDelete).not.toHaveBeenCalled();
  });

  it('대상 사용자가 없으면 404', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(null);

    const res = await request(makeApp(superAdmin)).patch('/api/users/ghost/remove-from-org');

    expect(res.status).toBe(404);
    expect(vi.mocked(prisma.user.update)).not.toHaveBeenCalled();
  });
});
