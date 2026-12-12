import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    organization: { findUnique: vi.fn(), update: vi.fn() },
    user: { findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn() },
  },
}));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));

import router from '../routes/users.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';
import type { Role } from '../middleware/auth.js';

function makeApp(opts: { role: Role; uid: string; organizationId: string | null }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, opts);
    next();
  });
  app.use('/api/users', router);
  app.use(errorHandler);
  return app;
}

const adminApp = makeApp({ role: 'admin', uid: 'admin-uid', organizationId: 'org1' });

beforeEach(() => {
  vi.mocked(prisma.organization.findUnique).mockReset();
  vi.mocked(prisma.organization.update).mockReset();
});

describe('GET /api/users/mobile-permissions', () => {
  it('관리자가 아니면 403', async () => {
    const employeeApp = makeApp({ role: 'employee', uid: 'e1', organizationId: 'org1' });
    const res = await request(employeeApp).get('/api/users/mobile-permissions');
    expect(res.status).toBe(403);
  });

  it('organizationId 없으면 400', async () => {
    const app = makeApp({ role: 'admin', uid: 'x', organizationId: null });
    const res = await request(app).get('/api/users/mobile-permissions');
    expect(res.status).toBe(400);
  });

  it('저장된 템플릿을 반환한다', async () => {
    const tpl = { employee: { today: 'show', stats: 'hide' } };
    vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce({ mobilePagePermissionTemplates: tpl } as never);
    const res = await request(adminApp).get('/api/users/mobile-permissions');
    expect(res.status).toBe(200);
    expect(res.body).toEqual(tpl);
  });

  it('값이 없으면 빈 객체를 반환한다', async () => {
    vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce({ mobilePagePermissionTemplates: null } as never);
    const res = await request(adminApp).get('/api/users/mobile-permissions');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({});
  });
});

describe('PUT /api/users/mobile-permissions', () => {
  it('유효한 페이로드를 저장하고 반환한다', async () => {
    const tpl = { employee: { today: 'show', stats: 'hide' }, teamLeader: { 'my-records': 'show' } };
    vi.mocked(prisma.organization.update).mockResolvedValueOnce({ mobilePagePermissionTemplates: tpl } as never);
    const res = await request(adminApp).put('/api/users/mobile-permissions').send(tpl);
    expect(res.status).toBe(200);
    expect(res.body).toEqual(tpl);
    expect(vi.mocked(prisma.organization.update)).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'org1' }, data: { mobilePagePermissionTemplates: tpl } }),
    );
  });

  it('잘못된 표시값은 zod 400', async () => {
    const res = await request(adminApp)
      .put('/api/users/mobile-permissions')
      .send({ employee: { today: 'always' } });
    expect(res.status).toBe(400);
    expect(vi.mocked(prisma.organization.update)).not.toHaveBeenCalled();
  });

  it('알 수 없는 페이지 키는 zod 400', async () => {
    const res = await request(adminApp)
      .put('/api/users/mobile-permissions')
      .send({ employee: { dashboard: 'show' } });
    expect(res.status).toBe(400);
  });

  it('관리자가 아니면 403', async () => {
    const teamLeaderApp = makeApp({ role: 'teamLeader', uid: 't1', organizationId: 'org1' });
    const res = await request(teamLeaderApp).put('/api/users/mobile-permissions').send({});
    expect(res.status).toBe(403);
  });
});

// 휴대폰 직원 화면에 "이용자" 탭을 더했다(2026-12). 기관이 다른 탭처럼 숨길 수 있어야 한다.
describe('PUT /api/users/mobile-permissions — 이용자 탭', () => {
  it('clients 키(이용자 탭)도 저장한다', async () => {
    const tpl = { employee: { clients: 'hide' } };
    vi.mocked(prisma.organization.update).mockResolvedValueOnce({ mobilePagePermissionTemplates: tpl } as never);
    const res = await request(adminApp).put('/api/users/mobile-permissions').send(tpl);
    expect(res.status).toBe(200);
    expect(vi.mocked(prisma.organization.update)).toHaveBeenCalledWith(
      expect.objectContaining({ data: { mobilePagePermissionTemplates: tpl } }),
    );
  });
});
