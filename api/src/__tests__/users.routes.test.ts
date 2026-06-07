import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    user: { upsert: vi.fn() },
    organization: { findUnique: vi.fn(), upsert: vi.fn() },
  },
}));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));

// joinOrganization이 돌려주는 Firestore 기관 문서 조회를 흉내낸다.
const getDoc = vi.fn();
vi.mock('firebase-admin/firestore', () => ({
  getFirestore: () => ({
    collection: () => ({ doc: () => ({ get: getDoc }) }),
  }),
}));

import { createUserHandler } from '../routes/users.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';

function makeApp(uid: string) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { Object.assign(req, { uid }); next(); });
  app.post('/api/users', createUserHandler);
  app.use(errorHandler);
  return app;
}

const body = {
  id: 'u1',
  email: 'member@example.or.kr',
  name: '김종원',
  role: 'admin',
  organizationId: 'fsOrg1', // Firestore 문서 id
};

beforeEach(() => {
  vi.mocked(prisma.user.upsert).mockReset();
  vi.mocked(prisma.organization.findUnique).mockReset();
  vi.mocked(prisma.organization.upsert).mockReset();
  getDoc.mockReset();
});

describe('POST /api/users — 초대 코드 가입(기관 동기화)', () => {
  it('PG에 기관이 없으면 Firestore에서 같은 id로 동기화한 뒤 사용자를 생성한다(FK 위반 방지)', async () => {
    vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce(null);
    getDoc.mockResolvedValueOnce({
      exists: true,
      data: () => ({ name: '밀알복지관', inviteCode: 'IIOJ1K' }),
    });
    vi.mocked(prisma.organization.upsert).mockResolvedValueOnce({ id: 'fsOrg1' } as never);
    vi.mocked(prisma.user.upsert).mockResolvedValueOnce({ id: 'u1' } as never);

    const res = await request(makeApp('u1')).post('/api/users').send(body);

    expect(res.status).toBe(201);
    expect(vi.mocked(prisma.organization.upsert)).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'fsOrg1' },
        create: expect.objectContaining({ id: 'fsOrg1', name: '밀알복지관', code: 'IIOJ1K' }),
      }),
    );
    // 기관 동기화가 사용자 생성보다 먼저 일어났는지(생성 자체도 성공)
    expect(vi.mocked(prisma.user.upsert)).toHaveBeenCalledOnce();
  });

  it('PG에 기관이 이미 있으면 Firestore를 읽거나 동기화하지 않는다', async () => {
    vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce({ id: 'fsOrg1' } as never);
    vi.mocked(prisma.user.upsert).mockResolvedValueOnce({ id: 'u1' } as never);

    const res = await request(makeApp('u1')).post('/api/users').send(body);

    expect(res.status).toBe(201);
    expect(getDoc).not.toHaveBeenCalled();
    expect(vi.mocked(prisma.organization.upsert)).not.toHaveBeenCalled();
  });

  it('Firestore에도 기관이 없으면 500이 아니라 404로 응답하고 사용자를 만들지 않는다', async () => {
    vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce(null);
    getDoc.mockResolvedValueOnce({ exists: false, data: () => undefined });

    const res = await request(makeApp('u1')).post('/api/users').send(body);

    expect(res.status).toBe(404);
    expect(vi.mocked(prisma.user.upsert)).not.toHaveBeenCalled();
  });

  it('초대 코드가 다른 기관과 충돌하면(P2002) 코드를 유일화해 재시도한다', async () => {
    vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce(null);
    getDoc.mockResolvedValueOnce({
      exists: true,
      data: () => ({ name: '밀알복지관', inviteCode: 'IIOJ1K' }),
    });
    vi.mocked(prisma.organization.upsert)
      .mockRejectedValueOnce(Object.assign(new Error('unique'), { code: 'P2002' }))
      .mockResolvedValueOnce({ id: 'fsOrg1' } as never);
    vi.mocked(prisma.user.upsert).mockResolvedValueOnce({ id: 'u1' } as never);

    const res = await request(makeApp('u1')).post('/api/users').send(body);

    expect(res.status).toBe(201);
    expect(vi.mocked(prisma.organization.upsert)).toHaveBeenCalledTimes(2);
    const retryArg = vi.mocked(prisma.organization.upsert).mock.calls[1][0];
    expect((retryArg.create as { code: string }).code).toBe('IIOJ1K-FSOR');
  });

  it('본인 uid와 다른 계정은 생성할 수 없다(403)', async () => {
    const res = await request(makeApp('other')).post('/api/users').send(body);
    expect(res.status).toBe(403);
    expect(vi.mocked(prisma.organization.findUnique)).not.toHaveBeenCalled();
  });
});
