import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

// 직원 사전 등록 — Firestore preRegistered 에서 PG 로 옮겼다(2026-10-14, Firestore 종결 A2).
// 가입하지 않은 사람의 이름·이메일이라 격리와 역할 게이트를 rules 와 같은 기준으로 고정한다.
//   읽기: superAdmin·admin·teamLeader / 쓰기: superAdmin·admin

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    preRegisteredEmployee: { findMany: vi.fn(), create: vi.fn(), deleteMany: vi.fn() },
    team: { findFirst: vi.fn() },
  },
}));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));

// Firestore 는 더 쓰지 않는다(rules 전면 차단) — 건드리면 바로 드러나게 한다.
vi.mock('firebase-admin/firestore', () => ({
  getFirestore: () => { throw new Error('사전 등록이 Firestore 를 건드렸다'); },
}));

import router from '../routes/users.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';
import type { Role } from '../middleware/auth.js';

function makeApp(role: Role, organizationId: string | null = 'org1') {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { Object.assign(req, { role, uid: 'u-actor', organizationId }); next(); });
  app.use('/api/users', router);
  app.use(errorHandler);
  return app;
}

const pre = prisma.preRegisteredEmployee;

beforeEach(() => {
  vi.mocked(pre.findMany).mockReset();
  vi.mocked(pre.create).mockReset();
  vi.mocked(pre.deleteMany).mockReset();
  vi.mocked(prisma.team.findFirst).mockReset();
});

describe('GET /api/users/pre-registered', () => {
  it('자기 기관 것만 상한을 두고 조회한다', async () => {
    vi.mocked(pre.findMany).mockResolvedValueOnce([{ id: 'p1', name: '김', email: 'kim@x.com', teamId: null }] as never);

    const res = await request(makeApp('admin')).get('/api/users/pre-registered');

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    const arg = vi.mocked(pre.findMany).mock.calls[0]![0]!;
    expect(arg.where).toEqual({ organizationId: 'org1' });
    expect(arg.take).toBeGreaterThan(0);
  });

  it('팀장은 읽을 수 있다 (직원 관리 화면)', async () => {
    vi.mocked(pre.findMany).mockResolvedValueOnce([] as never);
    const res = await request(makeApp('teamLeader')).get('/api/users/pre-registered');
    expect(res.status).toBe(200);
  });

  it.each(['employee', 'instructor', 'nutritionist'] as const)('%s 는 읽을 수 없다 — 미가입자 이름·이메일이다', async (role) => {
    const res = await request(makeApp(role)).get('/api/users/pre-registered');
    expect(res.status).toBe(403);
    expect(pre.findMany).not.toHaveBeenCalled();
  });

  it('기관 정보가 없으면 403', async () => {
    const res = await request(makeApp('admin', null)).get('/api/users/pre-registered');
    expect(res.status).toBe(403);
  });
});

describe('POST /api/users/pre-registered', () => {
  it('이메일을 소문자·trim 으로 저장한다', async () => {
    vi.mocked(pre.create).mockResolvedValueOnce({ id: 'p1' } as never);

    const res = await request(makeApp('admin'))
      .post('/api/users/pre-registered')
      .send({ name: ' 홍길동 ', email: '  Hong@X.COM ' });

    expect(res.status).toBe(201);
    expect(vi.mocked(pre.create).mock.calls[0]![0]!.data).toEqual({
      organizationId: 'org1', name: '홍길동', email: 'hong@x.com', teamId: null,
    });
  });

  it('팀장은 쓸 수 없다 — 쓰기는 관리자만 (rules 와 같다)', async () => {
    const res = await request(makeApp('teamLeader'))
      .post('/api/users/pre-registered')
      .send({ name: '홍길동', email: 'hong@x.com' });
    expect(res.status).toBe(403);
    expect(pre.create).not.toHaveBeenCalled();
  });

  it('다른 기관의 팀이면 400 — 팀은 자기 기관 조건으로 찾는다', async () => {
    vi.mocked(prisma.team.findFirst).mockResolvedValueOnce(null);

    const res = await request(makeApp('admin'))
      .post('/api/users/pre-registered')
      .send({ name: '홍길동', email: 'hong@x.com', teamId: 'team-of-org2' });

    expect(res.status).toBe(400);
    expect(vi.mocked(prisma.team.findFirst).mock.calls[0]![0]!.where).toEqual({ id: 'team-of-org2', organizationId: 'org1' });
    expect(pre.create).not.toHaveBeenCalled();
  });

  it('같은 이메일이 이미 있으면 409', async () => {
    vi.mocked(pre.create).mockRejectedValueOnce(Object.assign(new Error('unique'), { code: 'P2002' }));

    const res = await request(makeApp('admin'))
      .post('/api/users/pre-registered')
      .send({ name: '홍길동', email: 'hong@x.com' });

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('이미 사전 등록된 이메일입니다.');
  });

  it('이메일 형식이 틀리면 400', async () => {
    const res = await request(makeApp('admin'))
      .post('/api/users/pre-registered')
      .send({ name: '홍길동', email: 'not-an-email' });
    expect(res.status).toBe(400);
    expect(pre.create).not.toHaveBeenCalled();
  });
});

describe('DELETE /api/users/pre-registered/:id', () => {
  it('자기 기관 행만 지운다', async () => {
    vi.mocked(pre.deleteMany).mockResolvedValueOnce({ count: 1 } as never);

    const res = await request(makeApp('admin')).delete('/api/users/pre-registered/p1');

    expect(res.status).toBe(204);
    expect(vi.mocked(pre.deleteMany).mock.calls[0]![0]!.where).toEqual({ id: 'p1', organizationId: 'org1' });
  });

  it('다른 기관 행이면 지워지는 것이 없어 404', async () => {
    vi.mocked(pre.deleteMany).mockResolvedValueOnce({ count: 0 } as never);

    const res = await request(makeApp('admin')).delete('/api/users/pre-registered/p-of-org2');

    expect(res.status).toBe(404);
  });

  it('팀장은 지울 수 없다', async () => {
    const res = await request(makeApp('teamLeader')).delete('/api/users/pre-registered/p1');
    expect(res.status).toBe(403);
    expect(pre.deleteMany).not.toHaveBeenCalled();
  });
});
