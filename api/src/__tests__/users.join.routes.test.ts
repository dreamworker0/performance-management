import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    user: { findUnique: vi.fn(), findFirst: vi.fn(), count: vi.fn(), create: vi.fn(), update: vi.fn() },
    team: { findUnique: vi.fn() },
    organization: { findUnique: vi.fn(), upsert: vi.fn() },
  },
}));

const setCustomUserClaims = vi.fn();
vi.mock('../lib/firebaseAdmin.js', () => ({
  auth: { setCustomUserClaims: (...args: unknown[]) => setCustomUserClaims(...args) },
}));

// Firestore mock — organizations(초대 코드 조회·첫멤버 스탬프)와 preRegistered 서브컬렉션.
const orgQueryGet = vi.fn();
const preRegGet = vi.fn();
const preRegDelete = vi.fn();
const orgDocUpdate = vi.fn();
const orgDocGet = vi.fn();

vi.mock('firebase-admin/firestore', () => ({
  getFirestore: () => ({
    collection: (name: string) => {
      if (name !== 'organizations') throw new Error(`unexpected collection: ${name}`);
      return {
        where: () => ({ where: () => ({ limit: () => ({ get: orgQueryGet }) }) }),
        doc: () => ({
          get: orgDocGet,
          collection: () => ({
            where: () => ({ get: preRegGet }),
            doc: () => ({ delete: preRegDelete }),
          }),
        }),
      };
    },
  }),
}));

import { joinOrgHandler } from '../routes/users.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';

// verifyToken이 uid·이메일·표시이름·프로바이더를 주입한 상태를 흉내낸다.
function makeApp(authCtx: { uid: string; authEmail?: string | null; authName?: string; authProvider?: string }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { Object.assign(req, authCtx); next(); });
  app.post('/api/users/join', joinOrgHandler);
  app.use(errorHandler);
  return app;
}

const googleUser = { uid: 'u1', authEmail: 'kim@test.or.kr', authName: '김구글', authProvider: 'google.com' };

// 승인된 기관 스냅샷 헬퍼
function approvedOrgSnap(orgId = 'org1', data: Record<string, unknown> = {}) {
  return {
    empty: false,
    docs: [{
      id: orgId,
      data: () => ({ name: '밀알복지관', inviteCode: 'ABC123', status: 'approved', ...data }),
      ref: { update: orgDocUpdate },
    }],
  };
}

beforeEach(() => {
  vi.mocked(prisma.user.findUnique).mockReset();
  vi.mocked(prisma.user.findFirst).mockReset();
  vi.mocked(prisma.user.count).mockReset();
  vi.mocked(prisma.user.create).mockReset();
  vi.mocked(prisma.user.update).mockReset();
  vi.mocked(prisma.team.findUnique).mockReset();
  vi.mocked(prisma.organization.findUnique).mockReset();
  vi.mocked(prisma.organization.upsert).mockReset();
  setCustomUserClaims.mockReset();
  orgQueryGet.mockReset();
  preRegGet.mockReset();
  preRegDelete.mockReset();
  orgDocUpdate.mockReset();
  orgDocGet.mockReset();
  // 공통 기본값: PG에 기관 행 존재, preRegistered 매칭 없음
  vi.mocked(prisma.organization.findUnique).mockResolvedValue({ id: 'org1' } as never);
  preRegGet.mockResolvedValue({ empty: true, docs: [] });
});

describe('POST /api/users/join — 초대 코드 가입 (Cloud Run 이관)', () => {
  it('신규 사용자: PG 생성 + 클레임 직접 설정 (admin 있으면 employee)', async () => {
    orgQueryGet.mockResolvedValueOnce(approvedOrgSnap());
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(null);
    vi.mocked(prisma.user.count).mockResolvedValueOnce(3);
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce({ id: 'admin1' } as never); // admin 존재
    vi.mocked(prisma.user.create).mockResolvedValueOnce({ id: 'u1' } as never);

    const res = await request(makeApp(googleUser)).post('/api/users/join').send({ code: 'abc123' });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ success: true, orgId: 'org1', orgName: '밀알복지관', role: 'employee' });
    const created = vi.mocked(prisma.user.create).mock.calls[0][0].data as Record<string, unknown>;
    expect(created).toMatchObject({ id: 'u1', email: 'kim@test.or.kr', role: 'employee', organizationId: 'org1' });
    expect(setCustomUserClaims).toHaveBeenCalledWith('u1', { role: 'employee', orgId: 'org1' });
  });

  it('기관에 admin이 없으면 첫 가입자가 admin이 된다', async () => {
    orgQueryGet.mockResolvedValueOnce(approvedOrgSnap());
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(null);
    vi.mocked(prisma.user.count).mockResolvedValueOnce(0);
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce(null); // admin 없음
    vi.mocked(prisma.user.create).mockResolvedValueOnce({ id: 'u1' } as never);
    orgDocUpdate.mockResolvedValueOnce(undefined);

    const res = await request(makeApp(googleUser)).post('/api/users/join').send({ code: 'ABC123' });

    expect(res.status).toBe(201);
    expect(res.body.role).toBe('admin');
    expect(setCustomUserClaims).toHaveBeenCalledWith('u1', { role: 'admin', orgId: 'org1' });
  });

  it('첫 멤버 가입 시 기관 문서에 firstEmployeeRegisteredAt을 스탬프한다(trackFirstEmployee 대체)', async () => {
    orgQueryGet.mockResolvedValueOnce(approvedOrgSnap('org1', { approvedAt: new Date('2026-07-01') }));
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(null);
    vi.mocked(prisma.user.count).mockResolvedValueOnce(0);
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce(null);
    vi.mocked(prisma.user.create).mockResolvedValueOnce({ id: 'u1' } as never);
    orgDocUpdate.mockResolvedValueOnce(undefined);

    const res = await request(makeApp(googleUser)).post('/api/users/join').send({ code: 'ABC123' });

    expect(res.status).toBe(201);
    const stamp = orgDocUpdate.mock.calls[0][0] as Record<string, unknown>;
    expect(stamp.firstEmployeeRegisteredAt).toBeInstanceOf(Date);
    expect(typeof stamp.timeToFirstEmployeeDays).toBe('number');
  });

  it('이미 멤버가 있으면 첫 멤버 스탬프를 하지 않는다', async () => {
    orgQueryGet.mockResolvedValueOnce(approvedOrgSnap());
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(null);
    vi.mocked(prisma.user.count).mockResolvedValueOnce(2);
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce({ id: 'admin1' } as never);
    vi.mocked(prisma.user.create).mockResolvedValueOnce({ id: 'u1' } as never);

    await request(makeApp(googleUser)).post('/api/users/join').send({ code: 'ABC123' });

    expect(orgDocUpdate).not.toHaveBeenCalled();
  });

  it('preRegistered 매칭 시 이름·팀을 승계하고 매칭 문서를 삭제한다', async () => {
    orgQueryGet.mockResolvedValueOnce(approvedOrgSnap());
    preRegGet.mockReset();
    preRegGet.mockResolvedValueOnce({
      empty: false,
      docs: [{ id: 'pre1', data: () => ({ name: '사전등록김', teamId: 't1', email: 'kim@test.or.kr' }) }],
    });
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(null);
    vi.mocked(prisma.user.count).mockResolvedValueOnce(1);
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce({ id: 'admin1' } as never);
    vi.mocked(prisma.team.findUnique).mockResolvedValueOnce({ id: 't1', organizationId: 'org1' } as never);
    vi.mocked(prisma.user.create).mockResolvedValueOnce({ id: 'u1' } as never);
    preRegDelete.mockResolvedValueOnce(undefined);

    const res = await request(makeApp(googleUser)).post('/api/users/join').send({ code: 'ABC123' });

    expect(res.status).toBe(201);
    const created = vi.mocked(prisma.user.create).mock.calls[0][0].data as Record<string, unknown>;
    expect(created.name).toBe('사전등록김');
    expect(created.teamId).toBe('t1');
    expect(preRegDelete).toHaveBeenCalledOnce();
  });

  it('같은 기관 재시도는 멱등 성공 + 클레임 보정', async () => {
    orgQueryGet.mockResolvedValueOnce(approvedOrgSnap());
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({
      id: 'u1', organizationId: 'org1', role: 'employee',
    } as never);

    const res = await request(makeApp(googleUser)).post('/api/users/join').send({ code: 'ABC123' });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, orgId: 'org1', role: 'employee' });
    expect(vi.mocked(prisma.user.create)).not.toHaveBeenCalled();
    expect(setCustomUserClaims).toHaveBeenCalledWith('u1', { role: 'employee', orgId: 'org1' });
  });

  it('다른 기관 소속이면 409', async () => {
    orgQueryGet.mockResolvedValueOnce(approvedOrgSnap());
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({
      id: 'u1', organizationId: 'otherOrg', role: 'employee',
    } as never);

    const res = await request(makeApp(googleUser)).post('/api/users/join').send({ code: 'ABC123' });

    expect(res.status).toBe(409);
    expect(setCustomUserClaims).not.toHaveBeenCalled();
  });

  it('무소속 기존 사용자(탈퇴 후 재가입): 소속 갱신 + 이전 차단 해제', async () => {
    orgQueryGet.mockResolvedValueOnce(approvedOrgSnap());
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({
      id: 'u1', organizationId: null, role: 'employee', status: 'active',
    } as never);
    vi.mocked(prisma.user.count).mockResolvedValueOnce(5);
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce({ id: 'admin1' } as never);
    vi.mocked(prisma.user.update).mockResolvedValueOnce({ id: 'u1' } as never);

    const res = await request(makeApp(googleUser)).post('/api/users/join').send({ code: 'ABC123' });

    expect(res.status).toBe(201);
    const updated = vi.mocked(prisma.user.update).mock.calls[0][0].data as Record<string, unknown>;
    expect(updated).toMatchObject({ organizationId: 'org1', status: 'active', disabledAt: null });
  });

  it('superAdmin이 가입해도 강등되지 않고 클레임도 superAdmin 유지', async () => {
    orgQueryGet.mockResolvedValueOnce(approvedOrgSnap());
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({
      id: 'u1', organizationId: null, role: 'superAdmin', status: 'active',
    } as never);
    vi.mocked(prisma.user.count).mockResolvedValueOnce(5);
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce({ id: 'admin1' } as never);
    vi.mocked(prisma.user.update).mockResolvedValueOnce({ id: 'u1' } as never);

    const res = await request(makeApp(googleUser)).post('/api/users/join').send({ code: 'ABC123' });

    expect(res.status).toBe(201);
    const updated = vi.mocked(prisma.user.update).mock.calls[0][0].data as Record<string, unknown>;
    expect(updated.role).toBeUndefined();
    expect(setCustomUserClaims).toHaveBeenCalledWith('u1', { role: 'superAdmin', orgId: 'org1' });
  });

  it('유효하지 않은 초대 코드는 404', async () => {
    orgQueryGet.mockResolvedValueOnce({ empty: true, docs: [] });

    const res = await request(makeApp(googleUser)).post('/api/users/join').send({ code: 'ZZZZZZ' });

    expect(res.status).toBe(404);
  });

  it('익명 로그인은 403', async () => {
    const res = await request(makeApp({ uid: 'u1', authEmail: null, authProvider: 'anonymous' }))
      .post('/api/users/join').send({ code: 'ABC123' });

    expect(res.status).toBe(403);
    expect(orgQueryGet).not.toHaveBeenCalled();
  });

  it('코드 길이(5~20) 위반은 400', async () => {
    const res = await request(makeApp(googleUser)).post('/api/users/join').send({ code: 'AB' });
    expect(res.status).toBe(400);
  });
});
