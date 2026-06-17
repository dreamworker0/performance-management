import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import type { Role } from '../middleware/auth.js';

const { setCustomUserClaims, fsUpdate } = vi.hoisted(() => ({
  setCustomUserClaims: vi.fn(),
  fsUpdate: vi.fn(),
}));

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    user: { findUnique: vi.fn(), update: vi.fn() },
  },
}));

vi.mock('../lib/firebaseAdmin.js', () => ({ auth: { setCustomUserClaims } }));

// Firestore users 문서 동기화(슈퍼관리자 뷰·승인 흐름 일관성) 흉내
vi.mock('firebase-admin/firestore', () => ({
  getFirestore: () => ({
    collection: () => ({ doc: () => ({ update: fsUpdate }) }),
  }),
}));

import usersRouter from '../routes/users.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';

function makeApp(auth: { uid: string; role: Role; organizationId: string | null }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { Object.assign(req, auth); next(); });
  app.use('/api/users', usersRouter);
  app.use(errorHandler);
  return app;
}

const TARGET = { id: 'memberUid', name: '김종원', role: 'employee', organizationId: 'orgA', teamId: null };

beforeEach(() => {
  vi.mocked(prisma.user.findUnique).mockReset();
  vi.mocked(prisma.user.update).mockReset();
  setCustomUserClaims.mockReset().mockResolvedValue(undefined);
  fsUpdate.mockReset().mockResolvedValue(undefined);
});

describe('PATCH /api/users/:id/role — 역할 변경 3중 동기화', () => {
  it('슈퍼관리자는 타 기관 멤버 역할을 바꿀 수 있고, 클레임 orgId는 대상의 기관으로 설정한다', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(TARGET as never);
    vi.mocked(prisma.user.update).mockResolvedValueOnce({ ...TARGET, role: 'admin' } as never);

    // superAdmin은 organizationId=null
    const res = await request(makeApp({ uid: 'saUid', role: 'superAdmin', organizationId: null }))
      .patch('/api/users/memberUid/role')
      .send({ role: 'admin' });

    expect(res.status).toBe(200);
    // ① Postgres role 갱신
    expect(vi.mocked(prisma.user.update)).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'memberUid' }, data: { role: 'admin' } }),
    );
    // ② 클레임 orgId는 null이 아니라 대상의 기관(orgA)
    expect(setCustomUserClaims).toHaveBeenCalledWith('memberUid', { role: 'admin', orgId: 'orgA' });
    // ③ Firestore 문서도 동기화
    expect(fsUpdate).toHaveBeenCalledWith(expect.objectContaining({ role: 'admin' }));
  });

  it('admin은 같은 기관 멤버 역할을 바꿀 수 있다(회귀)', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(TARGET as never);
    vi.mocked(prisma.user.update).mockResolvedValueOnce({ ...TARGET, role: 'teamLeader' } as never);

    const res = await request(makeApp({ uid: 'adminUid', role: 'admin', organizationId: 'orgA' }))
      .patch('/api/users/memberUid/role')
      .send({ role: 'teamLeader' });

    expect(res.status).toBe(200);
    expect(setCustomUserClaims).toHaveBeenCalledWith('memberUid', { role: 'teamLeader', orgId: 'orgA' });
  });

  it('admin이 다른 기관 멤버를 바꾸려 하면 404 (격리 유지)', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(TARGET as never);

    const res = await request(makeApp({ uid: 'adminUid', role: 'admin', organizationId: 'orgB' }))
      .patch('/api/users/memberUid/role')
      .send({ role: 'admin' });

    expect(res.status).toBe(404);
    expect(vi.mocked(prisma.user.update)).not.toHaveBeenCalled();
    expect(setCustomUserClaims).not.toHaveBeenCalled();
  });
});
