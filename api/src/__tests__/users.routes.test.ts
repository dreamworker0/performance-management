import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    user: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
    team: { findFirst: vi.fn() },
    organization: { findUnique: vi.fn(), upsert: vi.fn() },
  },
}));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));

// Firestore 정본 조회 흉내 — users/{uid}는 가입 문서(joinOrganization이 기록),
// organizations/{id}는 기관 동기화(ensureOrganizationExists)용.
const userGet = vi.fn();
const orgGet = vi.fn();
vi.mock('firebase-admin/firestore', () => ({
  getFirestore: () => ({
    collection: (name: string) => ({
      doc: () => ({ get: name === 'users' ? userGet : orgGet }),
    }),
  }),
}));

import { createUserHandler } from '../routes/users.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';

// verifyToken이 넣어 주는 값 흉내 — 이메일은 구글이 확인한 토큰 값이다.
function makeApp(uid: string, authEmail: string | null = 'member@example.or.kr', authProvider = 'google.com') {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { Object.assign(req, { uid, authEmail, authProvider }); next(); });
  app.post('/api/users', createUserHandler);
  app.use(errorHandler);
  return app;
}

const body = {
  id: 'u1',
  email: 'member@example.or.kr',
  name: '김종원',
  role: 'employee',
  organizationId: 'fsOrg1',
};

// Firestore users/{uid} 가입 문서 스냅샷 헬퍼
function joinDoc(data: Record<string, unknown> | null) {
  return { exists: data !== null, data: () => data ?? undefined };
}

beforeEach(() => {
  vi.mocked(prisma.user.findUnique).mockReset();
  vi.mocked(prisma.user.create).mockReset();
  vi.mocked(prisma.user.update).mockReset();
  vi.mocked(prisma.team.findFirst).mockReset();
  vi.mocked(prisma.organization.findUnique).mockReset();
  vi.mocked(prisma.organization.upsert).mockReset();
  userGet.mockReset();
  orgGet.mockReset();
});

describe('POST /api/users — 가입 등록 (Firestore 가입 문서가 정본)', () => {
  it('body가 admin·타 기관을 주장해도 가입 문서가 없으면 employee·무소속으로 생성한다(권한 상승 차단)', async () => {
    userGet.mockResolvedValueOnce(joinDoc(null));
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(null);
    vi.mocked(prisma.user.create).mockResolvedValueOnce({ id: 'u1' } as never);

    const res = await request(makeApp('u1'))
      .post('/api/users')
      .send({ ...body, role: 'admin', organizationId: 'victimOrg' });

    expect(res.status).toBe(201);
    const created = vi.mocked(prisma.user.create).mock.calls[0][0].data as Record<string, unknown>;
    expect(created.role).toBe('employee');
    expect(created.organizationId).toBeNull();
    // 기관 동기화도 일어나지 않는다
    expect(vi.mocked(prisma.organization.findUnique)).not.toHaveBeenCalled();
  });

  it('가입 문서의 role·organizationId·teamId·name이 body 대신 반영된다', async () => {
    userGet.mockResolvedValueOnce(joinDoc({
      role: 'admin', organizationId: 'fsOrg1', teamId: 't1', name: '사전등록 이름',
    }));
    vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce({ id: 'fsOrg1' } as never);
    vi.mocked(prisma.team.findFirst).mockResolvedValueOnce({ id: 't1', organizationId: 'fsOrg1' } as never);
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(null);
    vi.mocked(prisma.user.create).mockResolvedValueOnce({ id: 'u1' } as never);

    const res = await request(makeApp('u1'))
      .post('/api/users')
      .send({ ...body, role: 'employee', name: '구글표시이름' });

    expect(res.status).toBe(201);
    const created = vi.mocked(prisma.user.create).mock.calls[0][0].data as Record<string, unknown>;
    expect(created).toMatchObject({
      id: 'u1', role: 'admin', organizationId: 'fsOrg1', teamId: 't1', name: '사전등록 이름',
    });
  });

  it('가입 문서의 teamId가 다른 기관 소속이면 무시한다(FK·기관 경계 보호)', async () => {
    userGet.mockResolvedValueOnce(joinDoc({ role: 'employee', organizationId: 'fsOrg1', teamId: 'txx' }));
    vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce({ id: 'fsOrg1' } as never);
    vi.mocked(prisma.team.findFirst).mockResolvedValueOnce({ id: 'txx', organizationId: 'otherOrg' } as never);
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(null);
    vi.mocked(prisma.user.create).mockResolvedValueOnce({ id: 'u1' } as never);

    const res = await request(makeApp('u1')).post('/api/users').send(body);

    expect(res.status).toBe(201);
    const created = vi.mocked(prisma.user.create).mock.calls[0][0].data as Record<string, unknown>;
    expect(created.teamId).toBeNull();
    // 메모리 비교에만 기대지 않고 쿼리 조건으로도 기관을 묶는다
    expect(vi.mocked(prisma.team.findFirst)).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'txx', organizationId: 'fsOrg1' } }),
    );
  });

  it('PG에 기관이 없으면 Firestore에서 같은 id로 동기화한 뒤 사용자를 생성한다(FK 위반 방지)', async () => {
    userGet.mockResolvedValueOnce(joinDoc({ role: 'employee', organizationId: 'fsOrg1' }));
    vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce(null);
    orgGet.mockResolvedValueOnce({
      exists: true,
      data: () => ({ name: '밀알복지관', inviteCode: 'IIOJ1K' }),
    });
    vi.mocked(prisma.organization.upsert).mockResolvedValueOnce({ id: 'fsOrg1' } as never);
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(null);
    vi.mocked(prisma.user.create).mockResolvedValueOnce({ id: 'u1' } as never);

    const res = await request(makeApp('u1')).post('/api/users').send(body);

    expect(res.status).toBe(201);
    expect(vi.mocked(prisma.organization.upsert)).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'fsOrg1' },
        create: expect.objectContaining({ id: 'fsOrg1', name: '밀알복지관', code: 'IIOJ1K' }),
      }),
    );
    expect(vi.mocked(prisma.user.create)).toHaveBeenCalledOnce();
  });

  it('Firestore에도 기관이 없으면 500이 아니라 404로 응답하고 사용자를 만들지 않는다', async () => {
    userGet.mockResolvedValueOnce(joinDoc({ role: 'employee', organizationId: 'ghostOrg' }));
    vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce(null);
    orgGet.mockResolvedValueOnce({ exists: false, data: () => undefined });

    const res = await request(makeApp('u1')).post('/api/users').send(body);

    expect(res.status).toBe(404);
    expect(vi.mocked(prisma.user.create)).not.toHaveBeenCalled();
  });

  it('초대 코드가 다른 기관과 충돌하면(P2002) 코드를 유일화해 재시도한다', async () => {
    userGet.mockResolvedValueOnce(joinDoc({ role: 'employee', organizationId: 'fsOrg1' }));
    vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce(null);
    orgGet.mockResolvedValueOnce({
      exists: true,
      data: () => ({ name: '밀알복지관', inviteCode: 'IIOJ1K' }),
    });
    vi.mocked(prisma.organization.upsert)
      .mockRejectedValueOnce(Object.assign(new Error('unique'), { code: 'P2002' }))
      .mockResolvedValueOnce({ id: 'fsOrg1' } as never);
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(null);
    vi.mocked(prisma.user.create).mockResolvedValueOnce({ id: 'u1' } as never);

    const res = await request(makeApp('u1')).post('/api/users').send(body);

    expect(res.status).toBe(201);
    expect(vi.mocked(prisma.organization.upsert)).toHaveBeenCalledTimes(2);
    const retryArg = vi.mocked(prisma.organization.upsert).mock.calls[1][0];
    expect((retryArg.create as { code: string }).code).toBe('IIOJ1K-FSOR');
  });

  it('본인 uid와 다른 계정은 생성할 수 없다(403)', async () => {
    const res = await request(makeApp('other')).post('/api/users').send(body);
    expect(res.status).toBe(403);
    expect(userGet).not.toHaveBeenCalled();
  });

  // 2026-12-13 보안 점검 #2 — body 이메일을 믿으면 남의 이메일로 계정을 먼저 만들어
  // 진짜 주인의 가입을 막거나 슈퍼관리자 승격을 가로챌 수 있었다.
  it('body가 남의 이메일을 보내도 구글 토큰의 이메일로 저장한다', async () => {
    userGet.mockResolvedValueOnce(joinDoc(null));
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(null);
    vi.mocked(prisma.user.create).mockResolvedValueOnce({ id: 'u1' } as never);

    const res = await request(makeApp('u1', 'me@google.test'))
      .post('/api/users')
      .send({ ...body, email: 'NewStaff@agency.kr' });

    expect(res.status).toBe(201);
    const created = vi.mocked(prisma.user.create).mock.calls[0][0].data as Record<string, unknown>;
    expect(created.email).toBe('me@google.test');
  });

  it('토큰에 이메일이 없거나 익명 로그인이면 403, 계정을 만들지 않는다', async () => {
    for (const app of [makeApp('u1', null), makeApp('u1', 'x@y.kr', 'anonymous')]) {
      const res = await request(app).post('/api/users').send(body);
      expect(res.status).toBe(403);
    }
    expect(userGet).not.toHaveBeenCalled();
    expect(vi.mocked(prisma.user.create)).not.toHaveBeenCalled();
  });

  it('기존 사용자가 다른 기관으로 재가입하면 소속·팀·역할을 갱신하고 이전 차단을 해제한다', async () => {
    userGet.mockResolvedValueOnce(joinDoc({ role: 'employee', organizationId: 'orgB' }));
    vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce({ id: 'orgB' } as never);
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({
      id: 'u1', organizationId: null, role: 'employee', status: 'active',
    } as never);
    vi.mocked(prisma.user.update).mockResolvedValueOnce({ id: 'u1' } as never);

    const res = await request(makeApp('u1')).post('/api/users').send(body);

    expect(res.status).toBe(201);
    expect(vi.mocked(prisma.user.create)).not.toHaveBeenCalled();
    const updated = vi.mocked(prisma.user.update).mock.calls[0][0].data as Record<string, unknown>;
    expect(updated).toMatchObject({
      organizationId: 'orgB', role: 'employee', status: 'active', disabledAt: null,
    });
  });

  it('같은 기관 재시도(멱등)면 이름만 갱신하고 status는 건드리지 않는다(차단 우회 방지)', async () => {
    userGet.mockResolvedValueOnce(joinDoc({ role: 'employee', organizationId: 'orgA', name: '김종원' }));
    vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce({ id: 'orgA' } as never);
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({
      id: 'u1', organizationId: 'orgA', role: 'employee', status: 'disabled',
    } as never);
    vi.mocked(prisma.user.update).mockResolvedValueOnce({ id: 'u1' } as never);

    const res = await request(makeApp('u1')).post('/api/users').send(body);

    expect(res.status).toBe(201);
    const updated = vi.mocked(prisma.user.update).mock.calls[0][0].data as Record<string, unknown>;
    expect(Object.keys(updated)).toEqual(['name']);
  });

  it('superAdmin이 기관에 가입해도 역할은 강등되지 않는다', async () => {
    userGet.mockResolvedValueOnce(joinDoc({ role: 'employee', organizationId: 'orgB' }));
    vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce({ id: 'orgB' } as never);
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({
      id: 'u1', organizationId: null, role: 'superAdmin', status: 'active',
    } as never);
    vi.mocked(prisma.user.update).mockResolvedValueOnce({ id: 'u1' } as never);

    const res = await request(makeApp('u1')).post('/api/users').send(body);

    expect(res.status).toBe(201);
    const updated = vi.mocked(prisma.user.update).mock.calls[0][0].data as Record<string, unknown>;
    expect(updated.organizationId).toBe('orgB');
    expect(updated.role).toBeUndefined();
  });

  it('가입 문서의 role이 허용 목록 밖이면 employee로 강제한다', async () => {
    userGet.mockResolvedValueOnce(joinDoc({ role: 'superAdmin', organizationId: 'fsOrg1' }));
    vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce({ id: 'fsOrg1' } as never);
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(null);
    vi.mocked(prisma.user.create).mockResolvedValueOnce({ id: 'u1' } as never);

    const res = await request(makeApp('u1')).post('/api/users').send(body);

    expect(res.status).toBe(201);
    const created = vi.mocked(prisma.user.create).mock.calls[0][0].data as Record<string, unknown>;
    expect(created.role).toBe('employee');
  });
});
