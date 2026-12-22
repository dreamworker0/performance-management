// 기관 마스터(행정동·소득구간·단체유형·부서) 라우트 — 수정·삭제의 기관 격리
import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    adminDistrict: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
    incomeBracket: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
    partnerType: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
    team: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
  },
}));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));

import router from '../routes/master.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';
import type { Role } from '../middleware/auth.js';

function makeApp(opts: { role: Role; organizationId: string | null }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { Object.assign(req, { uid: 'u1', teamId: null, ...opts }); next(); });
  app.use('/api/master', router);
  app.use(errorHandler);
  return app;
}

const adminApp = makeApp({ role: 'admin', organizationId: 'org1' });

beforeEach(() => vi.clearAllMocks());

// 수정·삭제 전 소속 확인은 prisma[model] 동적 호출이라 orgIsolation 정적 검사가 보지 못한다.
// 쿼리 조건에 기관이 들어가는지를 여기서 고정한다.
describe('PATCH·DELETE /api/master/* — 기관 격리', () => {
  it('수정 전 조회가 쿼리 조건으로 기관을 묶는다', async () => {
    vi.mocked(prisma.team.findFirst).mockResolvedValueOnce({ id: 't1', organizationId: 'org1' } as never);
    vi.mocked(prisma.team.update).mockResolvedValueOnce({ id: 't1', name: '새이름' } as never);

    const res = await request(adminApp).patch('/api/master/teams/t1').send({ name: '새이름' });

    expect(res.status).toBe(200);
    expect(prisma.team.findFirst).toHaveBeenCalledWith({ where: { id: 't1', organizationId: 'org1' } });
    // 쓰기도 where 로 기관을 묶는다 — 앞 조회와 별개로 쿼리 자체를 잠근다
    expect(prisma.team.update).toHaveBeenCalledWith({ where: { id: 't1', organizationId: 'org1' }, data: { name: '새이름' } });
  });

  it('삭제도 where 로 기관을 묶는다', async () => {
    vi.mocked(prisma.team.findFirst).mockResolvedValueOnce({ id: 't1', organizationId: 'org1' } as never);
    vi.mocked(prisma.team.delete).mockResolvedValueOnce({ id: 't1' } as never);

    const res = await request(adminApp).delete('/api/master/teams/t1');

    expect(res.status).toBe(204);
    expect(prisma.team.delete).toHaveBeenCalledWith({ where: { id: 't1', organizationId: 'org1' } });
  });

  it('다른 기관 항목이면 404 이고 수정하지 않는다', async () => {
    vi.mocked(prisma.team.findFirst).mockResolvedValueOnce(null);

    const res = await request(adminApp).patch('/api/master/teams/t9').send({ name: 'x' });

    expect(res.status).toBe(404);
    expect(prisma.team.update).not.toHaveBeenCalled();
  });

  it('삭제도 같은 조건으로 확인한 뒤에만 지운다', async () => {
    vi.mocked(prisma.incomeBracket.findFirst).mockResolvedValueOnce(null);

    const res = await request(adminApp).delete('/api/master/income-brackets/b9');

    expect(res.status).toBe(404);
    expect(prisma.incomeBracket.findFirst).toHaveBeenCalledWith({ where: { id: 'b9', organizationId: 'org1' } });
    expect(prisma.incomeBracket.delete).not.toHaveBeenCalled();
  });
});
