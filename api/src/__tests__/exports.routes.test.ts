// 내보내기 라우트(routes/exports.ts) 입력 검증·조직 격리 단위 테스트
import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    performanceRecord: { findMany: vi.fn() },
    category: { findFirst: vi.fn() },
  },
}));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));

import router from '../routes/exports.js';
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
  app.use('/api/exports', router);
  app.use(errorHandler);
  return app;
}

const adminApp = makeApp({ role: 'admin', uid: 'admin-uid', organizationId: 'org1' });

beforeEach(() => {
  vi.mocked(prisma.performanceRecord.findMany).mockReset().mockResolvedValue([] as never);
  vi.mocked(prisma.category.findFirst).mockReset();
});

describe('GET /api/exports/performance.csv — 입력 검증', () => {
  it('organizationId 없으면 403', async () => {
    const app = makeApp({ role: 'admin', uid: 'x', organizationId: null });
    const res = await request(app).get('/api/exports/performance.csv');
    expect(res.status).toBe(403);
  });

  it('from이 잘못된 날짜 형식이면 400 (findMany 미호출)', async () => {
    const res = await request(adminApp)
      .get('/api/exports/performance.csv')
      .query({ from: 'garbage' });
    expect(res.status).toBe(400);
    expect(vi.mocked(prisma.performanceRecord.findMany)).not.toHaveBeenCalled();
  });

  it('to가 YYYY-MM-DD가 아니면 400', async () => {
    const res = await request(adminApp)
      .get('/api/exports/performance.csv')
      .query({ to: '2026/01/01' });
    expect(res.status).toBe(400);
  });

  it('파라미터 없이 정상 — 200 + CSV 헤더 + organizationId 격리', async () => {
    const res = await request(adminApp).get('/api/exports/performance.csv');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    const arg = vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]?.[0] as {
      where: { organizationId: string };
    };
    expect(arg.where.organizationId).toBe('org1');
  });

  it('유효한 날짜 범위는 200', async () => {
    const res = await request(adminApp)
      .get('/api/exports/performance.csv')
      .query({ from: '2026-01-01', to: '2026-12-31' });
    expect(res.status).toBe(200);
  });
});
