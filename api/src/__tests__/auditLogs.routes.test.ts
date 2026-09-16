import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    auditLog: { findMany: vi.fn(), count: vi.fn() },
    user: { findMany: vi.fn() },
  },
}));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));

import router from '../routes/auditLogs.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';
import { resolveRolePermissions } from '../lib/pagePermissions.js';
import type { Role } from '../middleware/auth.js';

function makeApp(opts: { role: Role; uid: string; organizationId: string | null }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, {
      ...opts,
      teamId: null,
      pagePermissions: resolveRolePermissions(opts.role, null, null),
    });
    next();
  });
  app.use('/api/audit-logs', router);
  app.use(errorHandler);
  return app;
}

const adminApp = makeApp({ role: 'admin', uid: 'admin-1', organizationId: 'org1' });

const ROW = {
  id: 'a1',
  organizationId: 'org1',
  action: 'PERFORMANCE_EXPORT',
  actorUid: 'u-1',
  actorName: null,
  actorEmail: null,
  targetType: 'PerformanceRecord',
  targetId: null,
  targetCount: 280,
  metadata: { reason: '구청 분기 보고 제출', scope: 'all' },
  createdAt: new Date('2026-09-16T01:00:00.000Z'),
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(prisma.auditLog.findMany).mockResolvedValue([ROW] as never);
  vi.mocked(prisma.auditLog.count).mockResolvedValue(1 as never);
  vi.mocked(prisma.user.findMany).mockResolvedValue([] as never);
});

describe('GET /api/audit-logs', () => {
  it('기관 관리자만 본다 — 직원은 막힌다', async () => {
    const employeeApp = makeApp({ role: 'employee', uid: 'e-1', organizationId: 'org1' });
    const res = await request(employeeApp).get('/api/audit-logs');
    expect(res.status).toBe(403);
    expect(vi.mocked(prisma.auditLog.findMany)).not.toHaveBeenCalled();
  });

  it('자기 기관 것만 조회한다', async () => {
    const res = await request(adminApp).get('/api/audit-logs');

    expect(res.status).toBe(200);
    const where = (vi.mocked(prisma.auditLog.findMany).mock.calls[0]![0] as { where: Record<string, unknown> }).where;
    expect(where.organizationId).toBe('org1');
    expect(res.body.total).toBe(1);
    expect(res.body.rows[0]).toMatchObject({
      action: 'PERFORMANCE_EXPORT',
      targetCount: 280,
      metadata: { reason: '구청 분기 보고 제출' },
    });
  });

  it('행위·기간으로 좁힐 수 있다', async () => {
    await request(adminApp).get('/api/audit-logs?action=PERFORMANCE_EXPORT&from=2026-09-01&to=2026-09-16');

    const where = (vi.mocked(prisma.auditLog.findMany).mock.calls[0]![0] as { where: Record<string, unknown> }).where;
    expect(where.action).toBe('PERFORMANCE_EXPORT');
    const createdAt = where.createdAt as { gte: Date; lte: Date };
    expect(createdAt.gte.toISOString()).toBe('2026-09-01T00:00:00.000Z');
    // 마지막 날을 포함한다 — 사용자는 날짜를 고르지 시각을 고르지 않는다.
    expect(createdAt.lte.toISOString()).toBe('2026-09-16T23:59:59.999Z');
  });

  it('기록 당시 이름이 없으면 지금 직원 명부에서 채워 보여준다', async () => {
    vi.mocked(prisma.user.findMany).mockResolvedValueOnce([
      { id: 'u-1', name: '손오공', email: 'a@banghwa11.or.kr' },
    ] as never);

    const res = await request(adminApp).get('/api/audit-logs');

    expect(res.body.rows[0].actorName).toBe('손오공');
    // 명부 조회도 기관으로 좁힌다.
    const userWhere = (vi.mocked(prisma.user.findMany).mock.calls[0]![0] as { where: Record<string, unknown> }).where;
    expect(userWhere.organizationId).toBe('org1');
  });

  it('알 수 없는 행위 이름은 400으로 막는다', async () => {
    const res = await request(adminApp).get('/api/audit-logs?action=NOPE');
    expect(res.status).toBe(400);
  });
});
