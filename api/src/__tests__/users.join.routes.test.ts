import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => {
  const prisma: Record<string, unknown> = {
    user: { findUnique: vi.fn(), findFirst: vi.fn(), count: vi.fn(), create: vi.fn(), update: vi.fn() },
    team: { findFirst: vi.fn() },
    organization: { findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn(), upsert: vi.fn() },
    // 사전 등록 정본은 PG(2026-10-14). 사용자 생성과 사전 등록 행 삭제가 한 트랜잭션이다.
    preRegisteredEmployee: { findFirst: vi.fn(), deleteMany: vi.fn() },
  };
  // 트랜잭션 클라이언트는 같은 모의 객체를 쓴다 — user.create 검증이 그대로 유효하다.
  prisma.$transaction = vi.fn(async (cb: (tx: unknown) => unknown) => cb(prisma));
  return { prisma };
});

const setCustomUserClaims = vi.fn();
vi.mock('../lib/firebaseAdmin.js', () => ({
  auth: { setCustomUserClaims: (...args: unknown[]) => setCustomUserClaims(...args) },
}));

// 기관 정본은 PG — Firestore는 preRegistered 서브컬렉션 조회·미러만 남는다.
const mirrorOrgUpdate = vi.fn();
vi.mock('../services/organizationService.js', () => ({
  mirrorOrgUpdate: (...args: unknown[]) => mirrorOrgUpdate(...args),
}));

// [LEGACY] 과도기 Firestore preRegistered — PG 에 없을 때의 폴백 조회와 정리.
const preRegGet = vi.fn();
const preRegDelete = vi.fn();
vi.mock('firebase-admin/firestore', () => ({
  getFirestore: () => ({
    collection: () => ({
      doc: () => ({
        collection: () => ({
          where: () => ({ get: preRegGet }),
          doc: () => ({ delete: preRegDelete }),
        }),
      }),
    }),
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

// PG 기관 행 헬퍼
function pgOrg(overrides: Record<string, unknown> = {}) {
  return {
    id: 'org1',
    name: '밀알복지관',
    inviteCode: 'ABC123',
    status: 'approved',
    firstEmployeeRegisteredAt: null,
    approvedAt: new Date('2026-07-01'),
    createdAt: new Date('2026-06-25'),
    ...overrides,
  };
}

beforeEach(() => {
  vi.mocked(prisma.user.findUnique).mockReset();
  vi.mocked(prisma.user.findFirst).mockReset();
  vi.mocked(prisma.user.count).mockReset();
  vi.mocked(prisma.user.create).mockReset();
  vi.mocked(prisma.user.update).mockReset();
  vi.mocked(prisma.team.findFirst).mockReset();
  vi.mocked(prisma.organization.findFirst).mockReset();
  vi.mocked(prisma.organization.update).mockReset();
  setCustomUserClaims.mockReset();
  setCustomUserClaims.mockResolvedValue(undefined);
  mirrorOrgUpdate.mockReset();
  mirrorOrgUpdate.mockResolvedValue(undefined);
  preRegGet.mockReset();
  preRegGet.mockResolvedValue({ empty: true, docs: [] });
  preRegDelete.mockReset();
  vi.mocked(prisma.preRegisteredEmployee.findFirst).mockReset();
  vi.mocked(prisma.preRegisteredEmployee.findFirst).mockResolvedValue(null);
  vi.mocked(prisma.preRegisteredEmployee.deleteMany).mockReset();
});

describe('POST /api/users/join — 초대 코드 가입 (기관 정본 = PG)', () => {
  it('신규 사용자: PG 초대코드 조회 → 생성 + 클레임 직접 설정 (admin 있으면 employee)', async () => {
    vi.mocked(prisma.organization.findFirst).mockResolvedValueOnce(pgOrg({ firstEmployeeRegisteredAt: new Date() }) as never);
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(null);
    vi.mocked(prisma.user.count).mockResolvedValueOnce(3);
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce({ id: 'admin1' } as never);
    vi.mocked(prisma.user.create).mockResolvedValueOnce({ id: 'u1' } as never);

    const res = await request(makeApp(googleUser)).post('/api/users/join').send({ code: 'abc123' });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ success: true, orgId: 'org1', orgName: '밀알복지관', role: 'employee' });
    const orgWhere = vi.mocked(prisma.organization.findFirst).mock.calls[0][0]?.where as Record<string, unknown>;
    expect(orgWhere).toMatchObject({ inviteCode: 'ABC123', status: 'approved' });
    const created = vi.mocked(prisma.user.create).mock.calls[0][0].data as Record<string, unknown>;
    expect(created).toMatchObject({ id: 'u1', email: 'kim@test.or.kr', role: 'employee', organizationId: 'org1' });
    expect(setCustomUserClaims).toHaveBeenCalledWith('u1', { role: 'employee', orgId: 'org1' });
  });

  it('기관에 admin이 없으면 첫 가입자가 admin이 된다', async () => {
    vi.mocked(prisma.organization.findFirst).mockResolvedValueOnce(pgOrg() as never);
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(null);
    vi.mocked(prisma.user.count).mockResolvedValueOnce(0);
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce(null);
    vi.mocked(prisma.user.create).mockResolvedValueOnce({ id: 'u1' } as never);
    vi.mocked(prisma.organization.update).mockResolvedValueOnce({} as never);

    const res = await request(makeApp(googleUser)).post('/api/users/join').send({ code: 'ABC123' });

    expect(res.status).toBe(201);
    expect(res.body.role).toBe('admin');
    expect(setCustomUserClaims).toHaveBeenCalledWith('u1', { role: 'admin', orgId: 'org1' });
  });

  // 보안: admin이 없는 기관에서는 누구든 초대 코드로 들어오면 admin이 됐다(신청자보다 먼저 가입하거나,
  // admin이 모두 떠난 뒤 직원이 탈퇴·재가입). admin 자동 부여는 신청자 본인으로 좁힌다.
  describe('admin 없는 기관의 역할 결정', () => {
    function arrange(org: Record<string, unknown>, memberCount: number) {
      vi.mocked(prisma.organization.findFirst).mockResolvedValueOnce(pgOrg(org) as never);
      vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(null);
      vi.mocked(prisma.user.count).mockResolvedValueOnce(memberCount);
      vi.mocked(prisma.user.findFirst).mockResolvedValueOnce(null);
      vi.mocked(prisma.user.create).mockResolvedValueOnce({ id: 'u1' } as never);
      vi.mocked(prisma.organization.update).mockResolvedValueOnce({} as never);
    }

    it('신청자가 아닌 사람이 먼저 가입하면 employee가 된다', async () => {
      arrange({ applicantUid: 'applicant-uid', applicantEmail: 'boss@test.or.kr' }, 0);
      const res = await request(makeApp(googleUser)).post('/api/users/join').send({ code: 'ABC123' });
      expect(res.body.role).toBe('employee');
      expect(setCustomUserClaims).toHaveBeenCalledWith('u1', { role: 'employee', orgId: 'org1' });
    });

    it('신청자 본인(uid 일치)은 admin이 된다', async () => {
      arrange({ applicantUid: 'u1' }, 0);
      const res = await request(makeApp(googleUser)).post('/api/users/join').send({ code: 'ABC123' });
      expect(res.body.role).toBe('admin');
    });

    it('신청 이메일과 같은 계정(대소문자 무시)은 admin이 된다', async () => {
      arrange({ applicantUid: 'other-uid', applicantEmail: 'KIM@test.or.kr' }, 0);
      const res = await request(makeApp(googleUser)).post('/api/users/join').send({ code: 'ABC123' });
      expect(res.body.role).toBe('admin');
    });

    it('신청 정보가 없는 기존 기관이라도 멤버가 이미 있으면(admin이 떠난 뒤) employee가 된다', async () => {
      arrange({ applicantUid: null, applicantEmail: null }, 2);
      const res = await request(makeApp(googleUser)).post('/api/users/join').send({ code: 'ABC123' });
      expect(res.body.role).toBe('employee');
    });
  });

  it('첫 멤버 가입 시 PG와 미러에 firstEmployeeRegisteredAt을 스탬프한다', async () => {
    vi.mocked(prisma.organization.findFirst).mockResolvedValueOnce(pgOrg() as never);
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(null);
    vi.mocked(prisma.user.count).mockResolvedValueOnce(0);
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce(null);
    vi.mocked(prisma.user.create).mockResolvedValueOnce({ id: 'u1' } as never);
    vi.mocked(prisma.organization.update).mockResolvedValueOnce({} as never);

    const res = await request(makeApp(googleUser)).post('/api/users/join').send({ code: 'ABC123' });

    expect(res.status).toBe(201);
    const stamp = vi.mocked(prisma.organization.update).mock.calls[0][0].data as Record<string, unknown>;
    expect(stamp.firstEmployeeRegisteredAt).toBeInstanceOf(Date);
    expect(typeof stamp.timeToFirstEmployeeDays).toBe('number');
    expect(mirrorOrgUpdate).toHaveBeenCalledWith('org1', expect.objectContaining({
      firstEmployeeRegisteredAt: expect.any(Date),
    }));
  });

  it('이미 멤버가 있으면 첫 멤버 스탬프를 하지 않는다', async () => {
    vi.mocked(prisma.organization.findFirst).mockResolvedValueOnce(pgOrg() as never);
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(null);
    vi.mocked(prisma.user.count).mockResolvedValueOnce(2);
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce({ id: 'admin1' } as never);
    vi.mocked(prisma.user.create).mockResolvedValueOnce({ id: 'u1' } as never);

    await request(makeApp(googleUser)).post('/api/users/join').send({ code: 'ABC123' });

    expect(vi.mocked(prisma.organization.update)).not.toHaveBeenCalled();
    expect(mirrorOrgUpdate).not.toHaveBeenCalled();
  });

  it('preRegistered 매칭 시 이름·팀을 승계하고 매칭 문서를 삭제한다', async () => {
    vi.mocked(prisma.organization.findFirst).mockResolvedValueOnce(pgOrg({ firstEmployeeRegisteredAt: new Date() }) as never);
    preRegGet.mockReset();
    preRegGet.mockResolvedValueOnce({
      empty: false,
      docs: [{ id: 'pre1', data: () => ({ name: '사전등록김', teamId: 't1', email: 'kim@test.or.kr' }) }],
    });
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(null);
    vi.mocked(prisma.user.count).mockResolvedValueOnce(1);
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce({ id: 'admin1' } as never);
    vi.mocked(prisma.team.findFirst).mockResolvedValueOnce({ id: 't1', organizationId: 'org1' } as never);
    vi.mocked(prisma.user.create).mockResolvedValueOnce({ id: 'u1' } as never);
    preRegDelete.mockResolvedValueOnce(undefined);

    const res = await request(makeApp(googleUser)).post('/api/users/join').send({ code: 'ABC123' });

    expect(res.status).toBe(201);
    const created = vi.mocked(prisma.user.create).mock.calls[0][0].data as Record<string, unknown>;
    expect(created.name).toBe('사전등록김');
    expect(created.teamId).toBe('t1');
    expect(preRegDelete).toHaveBeenCalledOnce();
  });

  it('PG 사전 등록 매칭 시 이름·팀을 승계하고, 사용자 생성과 같은 트랜잭션에서 그 행을 지운다', async () => {
    vi.mocked(prisma.organization.findFirst).mockResolvedValueOnce(pgOrg({ firstEmployeeRegisteredAt: new Date() }) as never);
    vi.mocked(prisma.preRegisteredEmployee.findFirst).mockResolvedValueOnce({ name: 'PG등록김', teamId: 't1' } as never);
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(null);
    vi.mocked(prisma.user.count).mockResolvedValueOnce(1);
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce({ id: 'admin1' } as never);
    vi.mocked(prisma.team.findFirst).mockResolvedValueOnce({ id: 't1', organizationId: 'org1' } as never);
    vi.mocked(prisma.user.create).mockResolvedValueOnce({ id: 'u1' } as never);
    vi.mocked(prisma.preRegisteredEmployee.deleteMany).mockResolvedValueOnce({ count: 1 } as never);
    // 과도기: 같은 이메일의 Firestore 문서도 정리한다(백필 재실행이 되살리지 않게)
    preRegGet.mockResolvedValueOnce({ empty: false, docs: [{ id: 'fs-old' }] });

    const res = await request(makeApp({ ...googleUser, authEmail: 'Kim@Test.or.kr' })).post('/api/users/join').send({ code: 'ABC123' });

    expect(res.status).toBe(201);
    // 매칭은 소문자 이메일·자기 기관으로 찾는다
    expect(vi.mocked(prisma.preRegisteredEmployee.findFirst).mock.calls[0]![0]!.where)
      .toEqual({ organizationId: 'org1', email: 'kim@test.or.kr' });
    const created = vi.mocked(prisma.user.create).mock.calls[0]![0].data as Record<string, unknown>;
    expect(created.name).toBe('PG등록김');
    expect(created.teamId).toBe('t1');
    expect(prisma.$transaction).toHaveBeenCalledOnce();
    expect(vi.mocked(prisma.preRegisteredEmployee.deleteMany).mock.calls[0]![0]!.where)
      .toEqual({ organizationId: 'org1', email: 'kim@test.or.kr' });
    expect(preRegDelete).toHaveBeenCalledOnce();
  });

  it('PG 에 없으면 Firestore 문서를 쓰고, PG 행은 지우지 않는다', async () => {
    vi.mocked(prisma.organization.findFirst).mockResolvedValueOnce(pgOrg({ firstEmployeeRegisteredAt: new Date() }) as never);
    preRegGet.mockResolvedValueOnce({
      empty: false,
      docs: [{ id: 'pre1', data: () => ({ name: '사전등록김', teamId: null, email: 'kim@test.or.kr' }) }],
    });
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(null);
    vi.mocked(prisma.user.count).mockResolvedValueOnce(1);
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce({ id: 'admin1' } as never);
    vi.mocked(prisma.user.create).mockResolvedValueOnce({ id: 'u1' } as never);

    const res = await request(makeApp(googleUser)).post('/api/users/join').send({ code: 'ABC123' });

    expect(res.status).toBe(201);
    expect(prisma.preRegisteredEmployee.deleteMany).not.toHaveBeenCalled();
    expect(preRegDelete).toHaveBeenCalledOnce();
  });

  it('같은 기관 재시도는 멱등 성공 + 클레임 보정', async () => {
    vi.mocked(prisma.organization.findFirst).mockResolvedValueOnce(pgOrg() as never);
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
    vi.mocked(prisma.organization.findFirst).mockResolvedValueOnce(pgOrg() as never);
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({
      id: 'u1', organizationId: 'otherOrg', role: 'employee',
    } as never);

    const res = await request(makeApp(googleUser)).post('/api/users/join').send({ code: 'ABC123' });

    expect(res.status).toBe(409);
    expect(setCustomUserClaims).not.toHaveBeenCalled();
  });

  it('무소속 기존 사용자(탈퇴 후 재가입): 소속 갱신 + 이전 차단 해제', async () => {
    vi.mocked(prisma.organization.findFirst).mockResolvedValueOnce(pgOrg({ firstEmployeeRegisteredAt: new Date() }) as never);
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
    vi.mocked(prisma.organization.findFirst).mockResolvedValueOnce(pgOrg({ firstEmployeeRegisteredAt: new Date() }) as never);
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
    vi.mocked(prisma.organization.findFirst).mockResolvedValueOnce(null);

    const res = await request(makeApp(googleUser)).post('/api/users/join').send({ code: 'ZZZZZZ' });

    expect(res.status).toBe(404);
  });

  it('익명 로그인은 403', async () => {
    const res = await request(makeApp({ uid: 'u1', authEmail: null, authProvider: 'anonymous' }))
      .post('/api/users/join').send({ code: 'ABC123' });

    expect(res.status).toBe(403);
    expect(vi.mocked(prisma.organization.findFirst)).not.toHaveBeenCalled();
  });

  it('코드 길이(5~20) 위반은 400', async () => {
    const res = await request(makeApp(googleUser)).post('/api/users/join').send({ code: 'AB' });
    expect(res.status).toBe(400);
  });
});
