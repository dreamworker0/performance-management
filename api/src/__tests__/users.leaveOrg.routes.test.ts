import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    user: { findUnique: vi.fn(), update: vi.fn() },
  },
}));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));

// Firestore users/{uid} 미러 삭제 흉내
const fsDelete = vi.fn();
vi.mock('firebase-admin/firestore', () => ({
  getFirestore: () => ({
    collection: () => ({ doc: () => ({ delete: fsDelete }) }),
  }),
}));

import { leaveOrgHandler } from '../routes/users.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';

// leaveOrgHandler는 verifyToken이 req.uid만 주입한 상태로 호출된다(authenticate 앞).
function makeApp(uid: string) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { Object.assign(req, { uid }); next(); });
  app.patch('/api/users/leave-org', leaveOrgHandler);
  app.use(errorHandler);
  return app;
}

beforeEach(() => {
  vi.mocked(prisma.user.findUnique).mockReset();
  vi.mocked(prisma.user.update).mockReset();
  fsDelete.mockReset();
});

describe('PATCH /api/users/leave-org', () => {
  it('본인의 organizationId·teamId를 비우고 status를 active로 되돌린다', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ id: 'u1' } as never);
    vi.mocked(prisma.user.update).mockResolvedValueOnce({ id: 'u1' } as never);
    fsDelete.mockResolvedValueOnce(undefined);

    const res = await request(makeApp('u1')).patch('/api/users/leave-org');

    expect(res.status).toBe(200);
    const arg = vi.mocked(prisma.user.update).mock.calls[0]?.[0] as {
      where: { id: string };
      data: Record<string, unknown>;
    };
    expect(arg.where.id).toBe('u1');
    expect(arg.data).toMatchObject({ organizationId: null, teamId: null, status: 'active' });
  });

  it('Firestore 미러 문서도 삭제한다(Claims 초기화·재가입 허용)', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ id: 'u1' } as never);
    vi.mocked(prisma.user.update).mockResolvedValueOnce({ id: 'u1' } as never);
    fsDelete.mockResolvedValueOnce(undefined);

    const res = await request(makeApp('u1')).patch('/api/users/leave-org');

    expect(res.status).toBe(200);
    expect(fsDelete).toHaveBeenCalledOnce();
  });

  it('Firestore 삭제 실패는 성공으로 위장하지 않는다(5xx — 재가입 불가 상태 방지)', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ id: 'u1' } as never);
    vi.mocked(prisma.user.update).mockResolvedValueOnce({ id: 'u1' } as never);
    fsDelete.mockRejectedValueOnce(new Error('firestore down'));

    const res = await request(makeApp('u1')).patch('/api/users/leave-org');

    expect(res.status).toBeGreaterThanOrEqual(500);
  });

  it('존재하지 않는 사용자는 404, update 미호출', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(null);

    const res = await request(makeApp('ghost')).patch('/api/users/leave-org');

    expect(res.status).toBe(404);
    expect(vi.mocked(prisma.user.update)).not.toHaveBeenCalled();
    expect(fsDelete).not.toHaveBeenCalled();
  });
});
