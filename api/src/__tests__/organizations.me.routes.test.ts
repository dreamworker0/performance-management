import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    organization: { findUnique: vi.fn(), update: vi.fn() },
  },
}));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));

// Firestore organizations/{id} 미러 갱신 흉내
const fsUpdate = vi.fn();
vi.mock('firebase-admin/firestore', () => ({
  getFirestore: () => ({
    collection: () => ({ doc: () => ({ update: fsUpdate }) }),
  }),
}));

import organizationsRouter from '../routes/organizations.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';
import type { Role } from '../middleware/auth.js';

function makeApp(auth: { uid: string; role: Role; organizationId: string | null }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { Object.assign(req, auth); next(); });
  app.use('/api/organizations', organizationsRouter);
  app.use(errorHandler);
  return app;
}

const admin = { uid: 'a1', role: 'admin' as Role, organizationId: 'org1' };

beforeEach(() => {
  vi.mocked(prisma.organization.findUnique).mockReset();
  vi.mocked(prisma.organization.update).mockReset();
  fsUpdate.mockReset();
});

describe('PATCH /api/organizations/me — 기관 정보 쓰기 단일 창구', () => {
  it('name·address·phone은 PG에 반영하고 Firestore 문서에도 미러한다', async () => {
    vi.mocked(prisma.organization.update).mockResolvedValueOnce({ id: 'org1' } as never);
    fsUpdate.mockResolvedValueOnce(undefined);

    const res = await request(makeApp(admin))
      .patch('/api/organizations/me')
      .send({ name: '새이름복지관', address: '서울시', phone: '02-123-4567' });

    expect(res.status).toBe(200);
    const pgData = vi.mocked(prisma.organization.update).mock.calls[0][0].data as Record<string, unknown>;
    expect(pgData).toMatchObject({ name: '새이름복지관', address: '서울시', phone: '02-123-4567' });
    expect(fsUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ name: '새이름복지관', address: '서울시', phone: '02-123-4567' }),
    );
  });

  // 결재 라인은 PG에도 쓴다 — 화면(GET /me)이 PG를 읽기 때문이다. 예전에는 미러에만 써서
  // 기관 설정에서 바꾼 결재 라인이 새로고침하면 되돌아갔고, 결재용 출력에도 반영되지 않았다.
  it('결재 라인(approvalLine·hideApprovalLine)은 PG에 저장하고 미러에도 보낸다', async () => {
    vi.mocked(prisma.organization.update).mockResolvedValueOnce({ id: 'org1' } as never);
    fsUpdate.mockResolvedValueOnce(undefined);

    const res = await request(makeApp(admin))
      .patch('/api/organizations/me')
      .send({
        approvalLine: [{ title: '담당' }, { title: '팀장' }, { title: '관장' }],
        hideApprovalLine: false,
      });

    expect(res.status).toBe(200);
    const pgData = vi.mocked(prisma.organization.update).mock.calls[0][0].data as Record<string, unknown>;
    expect(pgData.approvalLine).toEqual([{ title: '담당' }, { title: '팀장' }, { title: '관장' }]);
    expect(pgData.hideApprovalLine).toBe(false);
    expect(fsUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        approvalLine: [{ title: '담당' }, { title: '팀장' }, { title: '관장' }],
        hideApprovalLine: false,
      }),
    );
  });

  it('Firestore 전용 필드(adminEmail)는 PG에 넣지 않고 미러에만 보낸다', async () => {
    vi.mocked(prisma.organization.update).mockResolvedValueOnce({ id: 'org1' } as never);
    fsUpdate.mockResolvedValueOnce(undefined);

    const res = await request(makeApp(admin))
      .patch('/api/organizations/me')
      .send({
        name: '복지관',
        adminEmail: 'admin@x.or.kr',
        approvalLine: [{ title: '담당' }, { title: '팀장' }],
        hideApprovalLine: true,
      });

    expect(res.status).toBe(200);
    const pgData = vi.mocked(prisma.organization.update).mock.calls[0][0].data as Record<string, unknown>;
    expect(pgData.adminEmail).toBeUndefined();
    expect(fsUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        adminEmail: 'admin@x.or.kr',
        approvalLine: [{ title: '담당' }, { title: '팀장' }],
        hideApprovalLine: true,
      }),
    );
  });

  it('도메인 설정만 바꾸면(activeFiscalYear 등) Firestore 미러를 호출하지 않는다', async () => {
    vi.mocked(prisma.organization.update).mockResolvedValueOnce({ id: 'org1' } as never);

    const res = await request(makeApp(admin))
      .patch('/api/organizations/me')
      .send({ activeFiscalYear: 2027 });

    expect(res.status).toBe(200);
    expect(fsUpdate).not.toHaveBeenCalled();
  });

  it('Firestore 미러 실패는 5xx로 드러낸다(정본·미러 불일치를 성공으로 위장하지 않음)', async () => {
    vi.mocked(prisma.organization.update).mockResolvedValueOnce({ id: 'org1' } as never);
    fsUpdate.mockRejectedValueOnce(new Error('firestore down'));

    const res = await request(makeApp(admin))
      .patch('/api/organizations/me')
      .send({ name: '복지관' });

    expect(res.status).toBeGreaterThanOrEqual(500);
  });

  it('admin이 아니면 403', async () => {
    const res = await request(
      makeApp({ uid: 'e1', role: 'employee', organizationId: 'org1' }),
    ).patch('/api/organizations/me').send({ name: 'x' });

    expect(res.status).toBe(403);
    expect(vi.mocked(prisma.organization.update)).not.toHaveBeenCalled();
  });
});

const superAdmin = { uid: 'sa1', role: 'superAdmin' as Role, organizationId: null };

describe('PATCH /api/organizations/:id — 슈퍼관리자 임의 기관 수정', () => {
  it('PG 갱신 + Firestore 미러를 함께 처리한다', async () => {
    vi.mocked(prisma.organization.update).mockResolvedValueOnce({ id: 'orgX' } as never);
    fsUpdate.mockResolvedValueOnce(undefined);

    const res = await request(makeApp(superAdmin))
      .patch('/api/organizations/orgX')
      .send({ name: '수정된복지관', address: '부산시' });

    expect(res.status).toBe(200);
    expect(vi.mocked(prisma.organization.update).mock.calls[0][0].where).toEqual({ id: 'orgX' });
    expect(fsUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ name: '수정된복지관', address: '부산시' }),
    );
  });

  it('PG에 사본이 없는 기관(미가입)은 Firestore만 갱신하고 성공한다', async () => {
    vi.mocked(prisma.organization.update).mockRejectedValueOnce(
      Object.assign(new Error('not found'), { code: 'P2025' }),
    );
    fsUpdate.mockResolvedValueOnce(undefined);

    const res = await request(makeApp(superAdmin))
      .patch('/api/organizations/orgY')
      .send({ name: '미가입기관' });

    expect(res.status).toBe(200);
    expect(fsUpdate).toHaveBeenCalledWith(expect.objectContaining({ name: '미가입기관' }));
  });

  it('superAdmin이 아니면 403', async () => {
    const res = await request(makeApp(admin)).patch('/api/organizations/orgX').send({ name: 'x' });

    expect(res.status).toBe(403);
    expect(vi.mocked(prisma.organization.update)).not.toHaveBeenCalled();
    expect(fsUpdate).not.toHaveBeenCalled();
  });
});

// 보안: 행 전체를 돌려줘 초대 코드·신청자 연락처·고유번호증 경로가 강사·영양사에게까지 갔다.
describe('GET /api/organizations/me — 역할별 응답 필드', () => {
  const fullRow = {
    id: 'org1', name: '복지관', address: '서울시', phone: '02-1', activeFiscalYear: 2026,
    inviteCode: 'ABC123', applicantUid: 'u0', applicantEmail: 'a@x.kr', applicantName: '신청자',
    applicantPhone: '010-0000-0000', message: '신청 메시지', adminEmail: 'admin@x.kr',
    uniqueNumber: '123-82-00000', uniqueNumberImageUrl: 'organizations/org1/uniqueNumberImage.jpg',
    aiVerified: true, aiVerifyDetail: { raw: '...' }, rejectReason: null,
    _count: { users: 3 },
  };
  const SENSITIVE = [
    'inviteCode', 'applicantUid', 'applicantEmail', 'applicantName', 'applicantPhone', 'message',
    'adminEmail', 'uniqueNumber', 'uniqueNumberImageUrl', 'aiVerified', 'aiVerifyDetail', 'rejectReason',
  ];

  it.each(['employee', 'instructor', 'nutritionist'] as Role[])('%s(직원 관리 권한 없음)에게는 민감 필드를 빼고 준다', async (role) => {
    vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce(fullRow as never);
    const app = makeApp({ uid: 'e1', role, organizationId: 'org1' });
    const res = await request(app).get('/api/organizations/me');
    expect(res.status).toBe(200);
    for (const k of SENSITIVE) expect(res.body).not.toHaveProperty(k);
    expect(res.body).toMatchObject({ id: 'org1', name: '복지관', activeFiscalYear: 2026 });
  });

  it.each(['admin', 'teamLeader', 'superAdmin'] as Role[])('%s에게는 전체를 준다', async (role) => {
    vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce(fullRow as never);
    const res = await request(makeApp({ uid: 'a1', role, organizationId: 'org1' })).get('/api/organizations/me');
    expect(res.body.inviteCode).toBe('ABC123');
    expect(res.body.applicantPhone).toBe('010-0000-0000');
  });

  it('직원 관리 페이지 권한이 있는 직원에게는 초대 코드를 준다', async () => {
    vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce(fullRow as never);
    const app = express();
    app.use((req, _res, next) => {
      Object.assign(req, { uid: 'e1', role: 'employee', organizationId: 'org1', pagePermissions: { employees: 'read' } });
      next();
    });
    app.use('/api/organizations', organizationsRouter);
    const res = await request(app).get('/api/organizations/me');
    expect(res.body.inviteCode).toBe('ABC123');
  });
});
