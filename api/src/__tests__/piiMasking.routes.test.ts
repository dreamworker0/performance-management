import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

// 이용자 연락처 마스킹(2026-10-17 권한 감사 결정 #24).
// 여러 명을 한꺼번에 돌려주는 응답(목록·명단·중복 확인·내보내기)에서는 관리자가 아니면
// 연락처를 가린다. 한 사람을 여는 상세는 원문 그대로다 — 연락·수정은 상세에서 한다.

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    client: { findMany: vi.fn(), findFirst: vi.fn(), count: vi.fn() },
    category: { findFirst: vi.fn() },
    programEnrollment: { findMany: vi.fn(), findFirst: vi.fn() },
    performanceRecord: { findFirst: vi.fn() },
    clientProfile: { upsert: vi.fn() },
    auditLog: { create: vi.fn().mockResolvedValue({}) },
  },
}));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));

import clientsRouter from '../routes/clients.js';
import enrollmentsRouter from '../routes/enrollments.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';
import { resolveRolePermissions } from '../lib/pagePermissions.js';
import type { Role } from '../middleware/auth.js';

function makeApp(role: Role) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, {
      role, uid: `${role}-uid`, organizationId: 'org1', teamId: null,
      pagePermissions: resolveRolePermissions(role, null, null),
    });
    next();
  });
  app.use('/api/clients', clientsRouter);
  app.use('/api/enrollments', enrollmentsRouter);
  app.use(errorHandler);
  return app;
}

const PHONE = '010-1234-5678';
const MASKED = '010-****-5678';

function clientRow(id: string) {
  return {
    id, clientNumber: `C-${id}`, name: '홍길동', status: 'active',
    profile: { gender: 'male', birthDate: new Date('1950-03-15'), phone: PHONE, address: '서울시 어딘가', note: null, extraValues: null },
  };
}

beforeEach(() => {
  vi.mocked(prisma.client.findMany).mockReset();
  vi.mocked(prisma.client.findFirst).mockReset();
  vi.mocked(prisma.client.count).mockReset();
  vi.mocked(prisma.category.findFirst).mockReset();
  vi.mocked(prisma.programEnrollment.findMany).mockReset();
  vi.mocked(prisma.clientProfile.upsert).mockReset();
});

describe('이용자 목록 GET /clients', () => {
  it('관리자가 아니면(employee) 연락처를 가린다', async () => {
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([clientRow('c1')] as never);
    vi.mocked(prisma.client.count).mockResolvedValueOnce(1 as never);

    const res = await request(makeApp('employee')).get('/api/clients').query({ page: 1, limit: 20 });

    expect(res.status).toBe(200);
    expect(res.body.clients[0].profile.phone).toBe(MASKED);
  });

  it('페이지 없는 옛 경로도 가린다', async () => {
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([clientRow('c1')] as never);

    const res = await request(makeApp('employee')).get('/api/clients');

    expect(res.status).toBe(200);
    expect(res.body[0].profile.phone).toBe(MASKED);
  });

  it('관리자는 원문을 받는다', async () => {
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([clientRow('c1')] as never);
    vi.mocked(prisma.client.count).mockResolvedValueOnce(1 as never);

    const res = await request(makeApp('admin')).get('/api/clients').query({ page: 1, limit: 20 });

    expect(res.body.clients[0].profile.phone).toBe(PHONE);
  });
});

describe('이용자 상세 GET /clients/:id — 원문 그대로', () => {
  it('관리자가 아니어도 상세에서는 연락처·주소 원문을 받는다', async () => {
    vi.mocked(prisma.client.findFirst).mockResolvedValueOnce({ ...clientRow('c1'), organizationId: 'org1', statusChanges: [] } as never);

    const res = await request(makeApp('employee')).get('/api/clients/c1');

    expect(res.status).toBe(200);
    expect(res.body.profile.phone).toBe(PHONE);
    expect(res.body.profile.address).toBe('서울시 어딘가');
  });

  // 목록에서 가린 연락처가 상세에서 풀린다 — 관리자가 아닌 사람이 연 것은 누가 언제 누구를 봤는지 남긴다.
  // (2026-12 휴대폰 "이용자 찾기" 탭이 생기며 직원이 상세를 여는 길이 넓어졌다)
  it('관리자가 아니면 상세 열람을 감사 로그에 남긴다 — 개인정보 원문 없이', async () => {
    vi.mocked(prisma.auditLog.create).mockClear();
    vi.mocked(prisma.client.findFirst).mockResolvedValueOnce({ ...clientRow('c1'), organizationId: 'org1', statusChanges: [] } as never);

    const res = await request(makeApp('employee')).get('/api/clients/c1');

    expect(res.status).toBe(200);
    expect(prisma.auditLog.create).toHaveBeenCalledTimes(1);
    const data = vi.mocked(prisma.auditLog.create).mock.calls[0]![0].data;
    expect(data).toMatchObject({
      organizationId: 'org1', action: 'CLIENT_DETAIL_VIEW', actorUid: 'employee-uid',
      targetType: 'Client', targetId: 'c1',
    });
    expect(JSON.stringify(data)).not.toContain(PHONE);
    expect(JSON.stringify(data)).not.toContain('홍길동');
  });

  it('관리자는 목록에서도 원문을 보므로 상세 열람을 따로 남기지 않는다', async () => {
    vi.mocked(prisma.auditLog.create).mockClear();
    vi.mocked(prisma.client.findFirst).mockResolvedValueOnce({ ...clientRow('c1'), organizationId: 'org1', statusChanges: [] } as never);

    const res = await request(makeApp('admin')).get('/api/clients/c1');

    expect(res.status).toBe(200);
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });

  it('못 찾은 이용자(404)는 남기지 않는다', async () => {
    vi.mocked(prisma.auditLog.create).mockClear();
    vi.mocked(prisma.client.findFirst).mockResolvedValueOnce(null as never);

    const res = await request(makeApp('employee')).get('/api/clients/nope');

    expect(res.status).toBe(404);
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });
});

describe('중복 확인 POST /clients/check-duplicate', () => {
  it('관리자가 아니면 후보의 연락처를 가리되, 연락처 일치 여부는 원문으로 판단한다', async () => {
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([
      { id: 'c1', clientNumber: 'C-1', name: '홍길동', status: 'active', profile: { birthDate: new Date('1950-03-15'), phone: PHONE } },
    ] as never);

    const res = await request(makeApp('employee'))
      .post('/api/clients/check-duplicate')
      .send({ name: '홍길동', birthDate: '1950-03-15', phone: '01012345678' });

    expect(res.status).toBe(200);
    expect(res.body.duplicates[0].phone).toBe(MASKED);
    expect(res.body.duplicates[0].phoneMatches).toBe(true);
  });
});

describe('이용자 내보내기 GET /clients/export', () => {
  it('관리자가 아니면 연락처를 가린다 (clients:read 를 받은 employee)', async () => {
    // 내보내기는 clients:read 가 있어야 한다. 팀장은 담당 범위 계산이 끼어 목이 길어지므로
    // 범위 계산이 없는 employee 에게 그 권한을 준다.
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      Object.assign(req, {
        role: 'employee', uid: 'emp-uid', organizationId: 'org1', teamId: null,
        pagePermissions: { clients: 'read' },
      });
      next();
    });
    app.use('/api/clients', clientsRouter);
    app.use(errorHandler);
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([clientRow('c1')] as never);

    const res = await request(app).get('/api/clients/export');

    expect(res.status).toBe(200);
    expect(res.body[0].profile.phone).toBe(MASKED);
  });
});

describe('명단 GET /enrollments', () => {
  it('관리자가 아니면 명단 이용자의 연락처를 가린다', async () => {
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({
      id: 'cat', organizationId: 'org1', isLeaf: true, assignedUserIds: [], assignedTeamIds: [], instructorUserIds: [],
    } as never);
    vi.mocked(prisma.programEnrollment.findMany).mockResolvedValueOnce([
      { id: 'e1', clientId: 'c1', client: { id: 'c1', clientNumber: 'C-1', name: '홍길동', status: 'active', profile: { gender: 'male', birthDate: null, phone: PHONE } } },
    ] as never);

    const res = await request(makeApp('employee')).get('/api/enrollments').query({ categoryId: 'cat' });

    expect(res.status).toBe(200);
    expect(res.body[0].client.profile.phone).toBe(MASKED);
  });
});

describe('가려진 연락처를 다시 저장하지 않는다', () => {
  it('프로필 저장에 * 가 든 연락처가 오면 400 이고 저장하지 않는다', async () => {
    const res = await request(makeApp('admin')).patch('/api/clients/c1/profile').send({ phone: MASKED });

    expect(res.status).toBe(400);
    expect(prisma.clientProfile.upsert).not.toHaveBeenCalled();
  });

  it('일괄 등록 행에 * 가 든 연락처가 오면 400', async () => {
    const res = await request(makeApp('admin')).post('/api/clients/bulk').send({
      rows: [{ name: '홍길동', phone: MASKED, action: 'updateExisting', existingClientId: 'c1' }],
    });

    expect(res.status).toBe(400);
    expect(prisma.clientProfile.upsert).not.toHaveBeenCalled();
  });
});
