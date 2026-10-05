import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

// 감사·변경 이력의 접속 IP. 브라우저 요청은 Firebase Hosting 을 거쳐 오므로 req.ip 는
// Hosting 의 IP다(2026-10-05 운영 로그 확인). X-Forwarded-For 의 오른쪽 두 번째가 실제 IP다.
vi.mock('../lib/prisma.js', () => ({
  prisma: {
    auditLog: { create: vi.fn() },
    performanceChangeLog: { create: vi.fn(), deleteMany: vi.fn() },
  },
}));

import { prisma } from '../lib/prisma.js';
import { resolveClientIp, resolvePeerIp } from '../lib/clientIp.js';
import { requestContext, getRequestClientIp, getRequestPeerIp } from '../middleware/requestContext.js';
import { recordAudit, AuditAction } from '../services/auditLogService.js';
import {
  recordPerformanceChange,
  resetPurgeThrottleForTest,
} from '../services/performanceChangeLogService.js';

describe('resolveClientIp', () => {
  it('Hosting 경유 — 오른쪽 두 번째(Hosting 이 본 클라이언트)를 고른다', () => {
    expect(resolveClientIp('175.205.123.67, 66.249.82.97', '169.254.1.1')).toBe('175.205.123.67');
  });

  it('클라이언트가 X-Forwarded-For 를 위조해도 Hosting 이 덧붙인 실제 주소를 고른다', () => {
    expect(resolveClientIp('1.1.1.1, 175.205.123.67, 66.249.82.97', null)).toBe('175.205.123.67');
  });

  it('run.app 직접 호출 — 값이 하나면 그것을 쓴다', () => {
    expect(resolveClientIp('175.205.123.67', '169.254.1.1')).toBe('175.205.123.67');
  });

  it('헤더가 없으면 소켓 주소, IPv4-mapped IPv6 는 IPv4 로 줄인다', () => {
    expect(resolveClientIp(undefined, '::ffff:10.0.0.5')).toBe('10.0.0.5');
    expect(resolveClientIp(undefined, undefined)).toBeNull();
  });

  it('컬럼 길이(45)를 넘지 않는다', () => {
    expect(resolveClientIp('x'.repeat(100), null)!.length).toBe(45);
  });
});

describe('resolvePeerIp', () => {
  it('맨 오른쪽(Cloud Run 앞단이 덧붙인 직접 연결 주소)을 고른다', () => {
    expect(resolvePeerIp('175.205.123.67, 66.249.82.97', '169.254.1.1')).toBe('66.249.82.97');
    expect(resolvePeerIp('1.1.1.1, 203.0.113.9', null)).toBe('203.0.113.9');
  });

  it('헤더가 없으면 소켓 주소', () => {
    expect(resolvePeerIp(undefined, '::ffff:10.0.0.5')).toBe('10.0.0.5');
    expect(resolvePeerIp(undefined, undefined)).toBeNull();
  });
});

describe('요청 → 기록까지 IP가 이어진다', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.auditLog.create).mockResolvedValue({} as never);
    vi.mocked(prisma.performanceChangeLog.create).mockResolvedValue({} as never);
    vi.mocked(prisma.performanceChangeLog.deleteMany).mockResolvedValue({ count: 0 } as never);
    resetPurgeThrottleForTest();
  });

  function makeApp() {
    const app = express();
    app.use(requestContext);
    app.post('/act', async (_req, res) => {
      // 비동기 경계를 한 번 넘긴 뒤에도 같은 요청의 IP가 보여야 한다.
      await new Promise((r) => setTimeout(r, 1));
      await recordAudit({ organizationId: 'org1', action: AuditAction.PERFORMANCE_EXPORT, actorUid: 'u' });
      await recordPerformanceChange({
        organizationId: 'org1', action: 'DELETE', source: 'single', actorUid: 'u', record: { id: 'r' },
      });
      res.json({ ip: getRequestClientIp(), peerIp: getRequestPeerIp() });
    });
    return app;
  }

  it('감사 로그와 실적 변경 이력에 실제 클라이언트 IP가 남는다', async () => {
    const res = await request(makeApp())
      .post('/act')
      .set('X-Forwarded-For', '175.205.123.67, 66.249.82.97');

    expect(res.body.ip).toBe('175.205.123.67');
    const audit = (vi.mocked(prisma.auditLog.create).mock.calls[0]![0] as { data: Record<string, unknown> }).data;
    const change = (vi.mocked(prisma.performanceChangeLog.create).mock.calls[0]![0] as { data: Record<string, unknown> }).data;
    expect(audit.ipAddress).toBe('175.205.123.67');
    expect(change.ipAddress).toBe('175.205.123.67');
    // Hosting 경유면 peer 는 Hosting(구글 대역)이다 — ipAddress 를 믿어도 된다는 표시
    expect(res.body.peerIp).toBe('66.249.82.97');
    expect(audit.peerIp).toBe('66.249.82.97');
    expect(change.peerIp).toBe('66.249.82.97');
  });

  it('run.app 직접 호출로 X-Forwarded-For 를 위조해도 peerIp 에 호출자의 진짜 주소가 남는다', async () => {
    // 직접 호출이면 Cloud Run 앞단이 호출자 주소를 맨 오른쪽에 덧붙인다. ipAddress 는 위조값이지만
    // peerIp 가 구글 대역이 아니라는 것으로 위조를 알아보고 진짜 출처를 찾을 수 있다.
    await request(makeApp())
      .post('/act')
      .set('X-Forwarded-For', '1.2.3.4, 203.0.113.9');

    const audit = (vi.mocked(prisma.auditLog.create).mock.calls[0]![0] as { data: Record<string, unknown> }).data;
    const change = (vi.mocked(prisma.performanceChangeLog.create).mock.calls[0]![0] as { data: Record<string, unknown> }).data;
    expect(audit.ipAddress).toBe('1.2.3.4');
    expect(audit.peerIp).toBe('203.0.113.9');
    expect(change.peerIp).toBe('203.0.113.9');
  });

  it('동시에 들어온 요청끼리 IP가 섞이지 않는다', async () => {
    const app = makeApp();
    const [a, b] = await Promise.all([
      request(app).post('/act').set('X-Forwarded-For', '10.0.0.1, 66.249.82.97'),
      request(app).post('/act').set('X-Forwarded-For', '10.0.0.2, 66.249.82.97'),
    ]);
    expect(a.body.ip).toBe('10.0.0.1');
    expect(b.body.ip).toBe('10.0.0.2');
  });

  it('요청 밖(배치)에서는 null 이다', async () => {
    expect(getRequestClientIp()).toBeNull();
    await recordAudit({ organizationId: 'org1', action: AuditAction.PERFORMANCE_EXPORT, actorUid: 'u' });
    const audit = (vi.mocked(prisma.auditLog.create).mock.calls[0]![0] as { data: Record<string, unknown> }).data;
    expect(audit.ipAddress).toBeNull();
    expect(audit.peerIp).toBeNull();
  });
});
