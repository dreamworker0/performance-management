import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

// 실적 변경 이력 — 입력·수정·삭제가 "누가 언제 무엇을"로 남는지, 기록 실패가 본 작업을
// 막지 않는지, 조회가 기관으로 좁혀지는지를 본다.
vi.mock('../services/performanceBulkService.js', () => ({
  bulkCreateAggregate: vi.fn(),
  bulkCreateIndividual: vi.fn(),
  bulkCreatePartner: vi.fn(),
}));

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    category: { findUnique: vi.fn(), findMany: vi.fn(), findFirst: vi.fn() },
    performanceRecord: {
      create: vi.fn(), createMany: vi.fn(), findMany: vi.fn(), findFirst: vi.fn(),
      update: vi.fn(), updateMany: vi.fn(),
    },
    performanceChangeLog: { create: vi.fn(), findMany: vi.fn(), count: vi.fn(), deleteMany: vi.fn() },
    auditLog: { create: vi.fn() },
    programEnrollment: { findUnique: vi.fn(), findMany: vi.fn() },
    client: { findFirst: vi.fn(), findMany: vi.fn() },
    partnerOrganization: { findFirst: vi.fn(), findMany: vi.fn() },
    user: { findFirst: vi.fn(), findMany: vi.fn(), findUnique: vi.fn() },
  },
}));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));

import recordsRouter from '../routes/performanceRecords.js';
import auditRouter from '../routes/auditLogs.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';
import { resolveRolePermissions } from '../lib/pagePermissions.js';
import type { Role } from '../middleware/auth.js';
import {
  diffPerformanceFields,
  describeBulkPatch,
  recordPerformanceChange,
  purgeExpiredPerformanceChanges,
  resetPurgeThrottleForTest,
} from '../services/performanceChangeLogService.js';

function makeApp(opts: { role: Role; uid: string; organizationId: string | null }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, { ...opts, teamId: null, pagePermissions: resolveRolePermissions(opts.role, null, null) });
    next();
  });
  app.use('/api/performance-records', recordsRouter);
  app.use('/api/audit-logs', auditRouter);
  app.use(errorHandler);
  return app;
}

const adminApp = makeApp({ role: 'admin', uid: 'admin-uid', organizationId: 'org1' });

const EXISTING = {
  id: 'rec1',
  organizationId: 'org1',
  categoryId: 'cat-leaf',
  createdById: 'emp-uid',
  recordType: 'INDIVIDUAL',
  date: new Date('2026-09-01T00:00:00.000Z'),
  session: 1,
  clientId: 'client-1',
  partnerId: null,
  participantUserId: null,
  isPaid: false,
  note: '김OO 어르신 상담',
};

function lastChangeData() {
  const calls = vi.mocked(prisma.performanceChangeLog.create).mock.calls;
  return (calls[calls.length - 1]![0] as { data: Record<string, unknown> }).data;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(prisma.performanceChangeLog.create).mockResolvedValue({} as never);
  vi.mocked(prisma.performanceChangeLog.deleteMany).mockResolvedValue({ count: 0 } as never);
  resetPurgeThrottleForTest();
});

describe('diffPerformanceFields', () => {
  it('바뀐 필드만 from/to 로 남기고, 같은 값은 건너뛴다', () => {
    const out = diffPerformanceFields(EXISTING, { session: 2, isPaid: false, date: '2026-09-01' });
    expect(out).toEqual({ session: { from: 1, to: 2 } });
  });

  it('날짜는 YYYY-MM-DD 로 비교한다', () => {
    expect(diffPerformanceFields(EXISTING, { date: '2026-09-03' })).toEqual({
      date: { from: '2026-09-01', to: '2026-09-03' },
    });
  });

  it('메모는 자유 입력이라 값을 남기지 않는다 — 개인정보 유출 경로가 되면 안 된다', () => {
    const out = diffPerformanceFields(EXISTING, { note: '박OO 어르신' });
    expect(out).toEqual({ note: { changed: true } });
    expect(JSON.stringify(out)).not.toContain('어르신');
  });

  it('일괄 수정은 바꾼 값만 남기고 메모 값은 숨긴다', () => {
    expect(describeBulkPatch({ session: 3, note: '비밀' })).toEqual({
      session: { to: 3 },
      note: { changed: true },
    });
  });
});

describe('recordPerformanceChange', () => {
  it('기록 실패는 삼킨다 — 본 작업을 막지 않는다', async () => {
    vi.mocked(prisma.performanceChangeLog.create).mockRejectedValueOnce(new Error('db down'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(
      recordPerformanceChange({ organizationId: 'org1', action: 'DELETE', source: 'single', actorUid: 'u', record: { id: 'r' } }),
    ).resolves.toBeUndefined();
    spy.mockRestore();
  });

  it('0건 일괄 작업은 남기지 않는다', async () => {
    await recordPerformanceChange({ organizationId: 'org1', action: 'DELETE', source: 'bulk-delete', actorUid: 'u', recordCount: 0 });
    expect(prisma.performanceChangeLog.create).not.toHaveBeenCalled();
  });
});

describe('실적 쓰기 경로가 이력을 남긴다', () => {
  it('단건 수정 — 누가, 어떤 실적을, 무엇에서 무엇으로', async () => {
    vi.mocked(prisma.performanceRecord.findFirst).mockResolvedValueOnce(EXISTING as never);
    vi.mocked(prisma.performanceRecord.update).mockResolvedValueOnce({ ...EXISTING, session: 2 } as never);

    const res = await request(adminApp).patch('/api/performance-records/rec1').send({ session: 2 });

    expect(res.status).toBe(200);
    expect(lastChangeData()).toMatchObject({
      organizationId: 'org1',
      action: 'UPDATE',
      source: 'single',
      actorUid: 'admin-uid',
      recordId: 'rec1',
      recordCount: 1,
      clientId: 'client-1',
      changes: { session: { from: 1, to: 2 } },
    });
  });

  it('같은 값으로 저장하면 이력을 남기지 않는다', async () => {
    vi.mocked(prisma.performanceRecord.findFirst).mockResolvedValueOnce(EXISTING as never);
    vi.mocked(prisma.performanceRecord.update).mockResolvedValueOnce(EXISTING as never);

    await request(adminApp).patch('/api/performance-records/rec1').send({ session: 1 });

    expect(prisma.performanceChangeLog.create).not.toHaveBeenCalled();
  });

  it('단건 삭제 — 지운 실적의 모습을 남긴다', async () => {
    vi.mocked(prisma.performanceRecord.findFirst).mockResolvedValueOnce(EXISTING as never);
    vi.mocked(prisma.performanceRecord.update).mockResolvedValueOnce({} as never);

    const res = await request(adminApp).delete('/api/performance-records/rec1');

    expect(res.status).toBe(204);
    expect(lastChangeData()).toMatchObject({
      action: 'DELETE',
      source: 'single',
      actorUid: 'admin-uid',
      recordId: 'rec1',
      categoryId: 'cat-leaf',
    });
  });

  it('기록이 실패해도 삭제는 성공한다', async () => {
    vi.mocked(prisma.performanceRecord.findFirst).mockResolvedValueOnce(EXISTING as never);
    vi.mocked(prisma.performanceRecord.update).mockResolvedValueOnce({} as never);
    vi.mocked(prisma.performanceChangeLog.create).mockRejectedValueOnce(new Error('db down'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const res = await request(adminApp).delete('/api/performance-records/rec1');

    expect(res.status).toBe(204);
    spy.mockRestore();
  });

  it('일괄 삭제 — 실제로 지운 건수로 한 줄 남긴다', async () => {
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([
      { id: 'r1', categoryId: 'cat-leaf', createdById: 'x' },
      { id: 'r2', categoryId: 'cat-leaf', createdById: 'x' },
    ] as never);
    vi.mocked(prisma.performanceRecord.updateMany).mockResolvedValueOnce({ count: 2 } as never);

    const res = await request(adminApp).post('/api/performance-records/bulk-delete').send({ ids: ['r1', 'r2', 'r3'] });

    expect(res.status).toBe(200);
    expect(prisma.performanceChangeLog.create).toHaveBeenCalledTimes(1);
    expect(lastChangeData()).toMatchObject({ action: 'DELETE', source: 'bulk-delete', recordId: null, recordCount: 2 });
  });
});

describe('GET /api/audit-logs/performance-changes', () => {
  it('기관 관리자만 본다 — 직원은 막힌다', async () => {
    const employeeApp = makeApp({ role: 'employee', uid: 'e-1', organizationId: 'org1' });
    const res = await request(employeeApp).get('/api/audit-logs/performance-changes');
    expect(res.status).toBe(403);
    expect(prisma.performanceChangeLog.findMany).not.toHaveBeenCalled();
  });

  it('자기 기관 것만 조회하고, 이름은 지금 명부에서 기관으로 좁혀 붙인다', async () => {
    vi.mocked(prisma.performanceChangeLog.findMany).mockResolvedValueOnce([
      {
        id: 'c1', organizationId: 'org1', action: 'UPDATE', source: 'single', actorUid: 'u-1',
        recordId: 'rec1', recordCount: 1, recordType: 'INDIVIDUAL', categoryId: 'cat-1',
        recordDate: new Date('2026-09-01T00:00:00.000Z'), clientId: 'client-1', partnerId: null,
        participantUserId: null, changes: { session: { from: 1, to: 2 } },
        createdAt: new Date('2026-10-05T01:00:00.000Z'),
      },
    ] as never);
    vi.mocked(prisma.performanceChangeLog.count).mockResolvedValueOnce(1 as never);
    vi.mocked(prisma.user.findMany).mockResolvedValueOnce([{ id: 'u-1', name: '손오공', email: 'a@x' }] as never);
    vi.mocked(prisma.category.findMany).mockResolvedValueOnce([{ id: 'cat-1', name: '경로식당' }] as never);
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([{ id: 'client-1', name: '홍길동' }] as never);

    const res = await request(adminApp).get('/api/audit-logs/performance-changes?action=UPDATE&from=2026-10-01');

    expect(res.status).toBe(200);
    const where = (vi.mocked(prisma.performanceChangeLog.findMany).mock.calls[0]![0] as { where: Record<string, unknown> }).where;
    expect(where.organizationId).toBe('org1');
    expect(where.action).toBe('UPDATE');
    for (const fn of [prisma.user.findMany, prisma.category.findMany, prisma.client.findMany]) {
      const w = (vi.mocked(fn).mock.calls[0]![0] as { where: Record<string, unknown> }).where;
      expect(w.organizationId).toBe('org1');
    }
    expect(res.body.rows[0]).toMatchObject({
      actorName: '손오공',
      categoryName: '경로식당',
      targetName: '홍길동',
      recordDate: '2026-09-01',
      changes: { session: { from: 1, to: 2 } },
    });
  });

  it('사업 삭제 이력은 사업이 지워졌어도 기록 당시 이름으로 보여준다', async () => {
    vi.mocked(prisma.performanceChangeLog.findMany).mockResolvedValueOnce([
      {
        id: 'c9', organizationId: 'org1', action: 'DELETE', source: 'category-delete', actorUid: 'u-1',
        recordId: null, recordCount: 12, recordType: null, categoryId: 'gone', recordDate: null,
        clientId: null, partnerId: null, participantUserId: null,
        changes: { categoryName: '경로식당' }, createdAt: new Date('2026-10-05T01:00:00.000Z'),
      },
    ] as never);
    vi.mocked(prisma.performanceChangeLog.count).mockResolvedValueOnce(1 as never);
    vi.mocked(prisma.user.findMany).mockResolvedValueOnce([] as never);
    vi.mocked(prisma.category.findMany).mockResolvedValueOnce([] as never); // 사업은 이미 없다

    const res = await request(adminApp).get('/api/audit-logs/performance-changes');

    expect(res.body.rows[0]).toMatchObject({
      source: 'category-delete',
      categoryName: '경로식당',
      recordCount: 12,
      changes: null,
    });
  });

  it('알 수 없는 행위는 400', async () => {
    const res = await request(adminApp).get('/api/audit-logs/performance-changes?action=NOPE');
    expect(res.status).toBe(400);
  });
});

// 보관 기간 3년 — 처리방침 제7조와 같다. 고위험 감사 로그(audit_logs)에는 적용하지 않는다.
describe('보관 기간', () => {
  it('3년이 지난 이력만, 그 기관 것만 지운다', async () => {
    vi.mocked(prisma.performanceChangeLog.deleteMany).mockResolvedValueOnce({ count: 4 } as never);

    const removed = await purgeExpiredPerformanceChanges('org1', new Date('2026-10-05T03:00:00.000Z'));

    expect(removed).toBe(4);
    const where = (vi.mocked(prisma.performanceChangeLog.deleteMany).mock.calls[0]![0] as {
      where: { organizationId: string; createdAt: { lt: Date } };
    }).where;
    expect(where.organizationId).toBe('org1');
    expect(where.createdAt.lt.toISOString()).toBe('2023-10-05T03:00:00.000Z');
  });

  it('기록할 때 기관별로 하루 한 번만 정리한다', async () => {
    const entry = { action: 'DELETE' as const, source: 'single' as const, actorUid: 'u', record: { id: 'r' } };
    await recordPerformanceChange({ ...entry, organizationId: 'org1' });
    await recordPerformanceChange({ ...entry, organizationId: 'org1' });
    await recordPerformanceChange({ ...entry, organizationId: 'org2' });

    const orgs = vi.mocked(prisma.performanceChangeLog.deleteMany).mock.calls.map(
      (c) => (c[0] as { where: { organizationId: string } }).where.organizationId,
    );
    expect(orgs).toEqual(['org1', 'org2']);
  });

  it('정리가 실패해도 기록·본 작업을 막지 않는다', async () => {
    vi.mocked(prisma.performanceChangeLog.deleteMany).mockRejectedValueOnce(new Error('db down'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});

    await expect(
      recordPerformanceChange({ organizationId: 'org1', action: 'DELETE', source: 'single', actorUid: 'u', record: { id: 'r' } }),
    ).resolves.toBeUndefined();
    expect(prisma.performanceChangeLog.create).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});
