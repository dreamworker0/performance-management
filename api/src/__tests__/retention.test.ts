import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express from 'express';
import request from 'supertest';

// 보관 기한 정리(계획 2단계) — Cloud Scheduler 가 매일 부른다.
//   - 스케줄러 OIDC 토큰만 통과한다(사용자 토큰·다른 서비스 계정·설정 누락은 닫힌다).
//   - 기본은 시험 실행이다. { dryRun: false } 가 명시돼야만 지운다.
//   - 삭제 30일 지난 기관만 파기하고, 감사 로그(2년)·결제(5년)는 파기된 기관 것만 지운다.
const verifyIdToken = vi.fn();
vi.mock('google-auth-library', () => ({
  OAuth2Client: class { verifyIdToken = (...a: unknown[]) => verifyIdToken(...a); },
}));

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    organization: { findMany: vi.fn(), count: vi.fn(), updateMany: vi.fn() },
    auditLog: { count: vi.fn(), deleteMany: vi.fn() },
    payment: { count: vi.fn(), deleteMany: vi.fn() },
  },
}));
const purgeOrganizationData = vi.fn();
vi.mock('../services/organizationPurgeService.js', () => ({
  purgeOrganizationData: (...a: unknown[]) => purgeOrganizationData(...a),
}));
vi.mock('../services/userService.js', () => ({ removeUserFromOrg: vi.fn() }));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));

import { prisma } from '../lib/prisma.js';
import internalRouter from '../routes/internal.js';
import { runRetention, RETENTION_ACTOR } from '../services/retentionService.js';
import { errorHandler } from '../middleware/errorHandler.js';

const SA = 'retention-scheduler@performance-management-e52ed.iam.gserviceaccount.com';
const AUD = 'https://api.example.run.app';
const NOW = new Date('2026-10-05T00:00:00.000Z');

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/internal', internalRouter);
  app.use(errorHandler);
  return app;
}

function okToken(email = SA, verified = true) {
  verifyIdToken.mockResolvedValue({ getPayload: () => ({ email, email_verified: verified }) });
}

/** findMany 호출 순서: (1) 유예 지난 삭제 기관 (2) 감사 로그 기한 지난 파기 기관 (3) 파기 기관 전체 */
function mockOrgs(expired: string[], auditExpired: string[] = [], purged: string[] = []) {
  vi.mocked(prisma.organization.findMany)
    .mockResolvedValueOnce(expired.map((id) => ({ id })) as never)
    .mockResolvedValueOnce(auditExpired.map((id) => ({ id })) as never)
    .mockResolvedValueOnce(purged.map((id) => ({ id })) as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.RETENTION_JOB_AUDIENCE = AUD;
  process.env.RETENTION_JOB_SA_EMAIL = SA;
  vi.mocked(prisma.auditLog.count).mockResolvedValue(7 as never);
  vi.mocked(prisma.auditLog.deleteMany).mockResolvedValue({ count: 7 } as never);
  vi.mocked(prisma.payment.count).mockResolvedValue(2 as never);
  vi.mocked(prisma.payment.deleteMany).mockResolvedValue({ count: 2 } as never);
  vi.mocked(prisma.organization.count).mockResolvedValue(3 as never);
  vi.mocked(prisma.organization.updateMany).mockResolvedValue({ count: 3 } as never);
  purgeOrganizationData.mockResolvedValue({ ok: true });
  vi.spyOn(console, 'info').mockImplementation(() => {});
});

afterEach(() => {
  delete process.env.RETENTION_JOB_AUDIENCE;
  delete process.env.RETENTION_JOB_SA_EMAIL;
});

describe('스케줄러 OIDC 인증', () => {
  it('설정이 없으면 503 으로 닫힌다', async () => {
    delete process.env.RETENTION_JOB_SA_EMAIL;
    const res = await request(makeApp()).post('/api/internal/retention/run').set('Authorization', 'Bearer t');
    expect(res.status).toBe(503);
    expect(prisma.organization.findMany).not.toHaveBeenCalled();
  });

  it('토큰이 없으면 401', async () => {
    const res = await request(makeApp()).post('/api/internal/retention/run');
    expect(res.status).toBe(401);
  });

  it('검증에 실패한 토큰은 401', async () => {
    verifyIdToken.mockRejectedValue(new Error('bad signature'));
    const res = await request(makeApp()).post('/api/internal/retention/run').set('Authorization', 'Bearer t');
    expect(res.status).toBe(401);
  });

  it('audience 를 지정해 검증한다 — 다른 서비스용 토큰 재사용 차단', async () => {
    okToken();
    mockOrgs([]);
    await request(makeApp()).post('/api/internal/retention/run').set('Authorization', 'Bearer t');
    expect(verifyIdToken).toHaveBeenCalledWith({ idToken: 't', audience: AUD });
  });

  it.each([
    ['다른 서비스 계정', 'someone@evil.iam.gserviceaccount.com', true],
    ['이메일 미확인', SA, false],
  ])('%s 이면 403', async (_label, email, verified) => {
    okToken(email as string, verified as boolean);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const res = await request(makeApp()).post('/api/internal/retention/run').set('Authorization', 'Bearer t');
    expect(res.status).toBe(403);
    expect(prisma.organization.findMany).not.toHaveBeenCalled();
  });
});

describe('기본은 시험 실행이다', () => {
  it('본문이 없으면(Content-Type 누락 포함) 아무것도 지우지 않는다', async () => {
    okToken();
    mockOrgs(['o1'], ['o9'], ['o9']);

    const res = await request(makeApp())
      .post('/api/internal/retention/run')
      .set('Authorization', 'Bearer t')
      .set('Content-Type', 'text/plain')
      .send('{"dryRun":false}');

    expect(res.status).toBe(200);
    expect(res.body.dryRun).toBe(true);
    expect(purgeOrganizationData).not.toHaveBeenCalled();
    expect(prisma.auditLog.deleteMany).not.toHaveBeenCalled();
    expect(prisma.payment.deleteMany).not.toHaveBeenCalled();
  });

  it('{ dryRun: false } 가 명시돼야 실제로 지운다', async () => {
    okToken();
    mockOrgs(['o1']);

    const res = await request(makeApp())
      .post('/api/internal/retention/run')
      .set('Authorization', 'Bearer t')
      .send({ dryRun: false });

    expect(res.body.dryRun).toBe(false);
    expect(purgeOrganizationData).toHaveBeenCalledWith('o1', expect.any(Function), RETENTION_ACTOR);
  });
});

describe('runRetention', () => {
  it('아직 파기되지 않은 기관 중 삭제 30일·반려 90일이 지난 것만 고른다', async () => {
    mockOrgs([]);
    await runRetention({ now: NOW });

    const where = (vi.mocked(prisma.organization.findMany).mock.calls[0]![0] as { where: Record<string, unknown> }).where;
    expect(where).toEqual({
      purgedAt: null,
      OR: [
        { status: 'deleted', deletedAt: { lte: new Date('2026-09-05T00:00:00.000Z') } },
        // 반려 신청서 — 반려 후 90일. 대기로 되돌리면 rejectedAt 이 지워져 빠진다.
        { status: 'rejected', rejectedAt: { lte: new Date('2026-07-07T00:00:00.000Z') } },
      ],
    });
  });

  it('반려 신청서도 같은 파기 기능으로 지운다(파기 기능은 반려 상태를 받는다)', async () => {
    mockOrgs(['rejected-app']);
    await runRetention({ now: NOW, dryRun: false });
    expect(purgeOrganizationData).toHaveBeenCalledWith('rejected-app', expect.any(Function), RETENTION_ACTOR);
  });

  it('한 기관이 실패해도 나머지는 계속한다', async () => {
    mockOrgs(['o1', 'o2', 'o3']);
    purgeOrganizationData
      .mockResolvedValueOnce({ ok: true })
      .mockRejectedValueOnce(new Error('tx timeout'))
      .mockResolvedValueOnce({ ok: false, externalFailures: ['storage:organizations'] });
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const res = await runRetention({ now: NOW, dryRun: false });

    expect(purgeOrganizationData).toHaveBeenCalledTimes(3);
    expect(res.purgedOrganizations).toEqual([
      { id: 'o1', ok: true },
      { id: 'o2', ok: false, error: 'tx timeout' },
      { id: 'o3', ok: false, externalFailures: ['storage:organizations'] },
    ]);
  });

  it('감사 로그는 파기 후 2년 지난 기관 것만 지운다', async () => {
    mockOrgs([], ['old'], ['old', 'recent']);
    const res = await runRetention({ now: NOW, dryRun: false });

    const cutoffWhere = (vi.mocked(prisma.organization.findMany).mock.calls[1]![0] as { where: Record<string, unknown> }).where;
    expect(cutoffWhere).toEqual({ purgedAt: { lte: new Date('2024-10-05T00:00:00.000Z') } });
    expect(prisma.auditLog.deleteMany).toHaveBeenCalledWith({ where: { organizationId: { in: ['old'] } } });
    expect(res.deletedAuditLogs).toBe(7);
  });

  it('결제 기록은 파기된 기관의 5년 지난 것만 지운다', async () => {
    mockOrgs([], [], ['p1']);
    await runRetention({ now: NOW, dryRun: false });

    expect(prisma.payment.deleteMany).toHaveBeenCalledWith({
      where: { organizationId: { in: ['p1'] }, createdAt: { lte: new Date('2021-10-05T00:00:00.000Z') } },
    });
  });

  it('파기된 기관이 없으면 감사 로그·결제를 건드리지 않는다 — 활성 기관 보호', async () => {
    mockOrgs([], [], []);
    await runRetention({ now: NOW, dryRun: false });

    expect(prisma.auditLog.deleteMany).not.toHaveBeenCalled();
    expect(prisma.payment.deleteMany).not.toHaveBeenCalled();
  });

  it('시험 실행은 세기만 한다', async () => {
    mockOrgs(['o1'], ['old'], ['old']);
    const res = await runRetention({ now: NOW, dryRun: true });

    expect(res).toMatchObject({ dryRun: true, purgedOrganizations: [{ id: 'o1', ok: true }], deletedAuditLogs: 7, deletedPayments: 2 });
    expect(purgeOrganizationData).not.toHaveBeenCalled();
    expect(prisma.auditLog.deleteMany).not.toHaveBeenCalled();
    expect(prisma.payment.deleteMany).not.toHaveBeenCalled();
    expect(prisma.organization.updateMany).not.toHaveBeenCalled();
  });
});

// Functions dailyNightlyBatch 가 승인 30일 지난 고유번호증 파일을 Storage 에서 지우고
// Firestore 미러만 비웠다. 정본인 PG 에는 지워진 파일의 URL 이 남아 화면이 404 를 띄웠다.
// Functions 는 PG 에 닿지 않으므로 같은 기준으로 여기서 비운다(배치 04:30 → 이 작업 04:40).
describe('고유번호증 사본 URL 정리', () => {
  const certWhere = {
    status: 'approved',
    approvedAt: { lte: new Date('2026-09-05T00:00:00.000Z') },
    AND: [{ uniqueNumberImageUrl: { not: null } }, { uniqueNumberImageUrl: { not: '' } }],
  };

  it('승인 30일 지난 기관의 URL 을 비운다', async () => {
    mockOrgs([]);
    const res = await runRetention({ now: NOW, dryRun: false });

    expect(prisma.organization.updateMany).toHaveBeenCalledWith({
      where: certWhere,
      data: { uniqueNumberImageUrl: null },
    });
    expect(res.clearedCertificateImageUrls).toBe(3);
  });

  it('시험 실행은 대상만 센다', async () => {
    mockOrgs([]);
    const res = await runRetention({ now: NOW, dryRun: true });

    expect(prisma.organization.count).toHaveBeenCalledWith({ where: certWhere });
    expect(prisma.organization.updateMany).not.toHaveBeenCalled();
    expect(res.clearedCertificateImageUrls).toBe(3);
  });
});
