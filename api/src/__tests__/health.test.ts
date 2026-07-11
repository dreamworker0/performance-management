import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../lib/prisma.js', () => ({
  prisma: { $queryRaw: vi.fn() },
}));

import { checkReadiness } from '../lib/health.js';
import { prisma } from '../lib/prisma.js';

describe('checkReadiness — 준비 상태 점검', () => {
  const origEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.FIREBASE_PROJECT_ID = 'proj';
    process.env.PII_ENCRYPTION_KEY = 'key';
  });

  afterEach(() => {
    process.env = { ...origEnv };
  });

  it('DB 연결 성공 + 설정 존재 시 ready=true', async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([{ '?column?': 1 }] as never);

    const result = await checkReadiness();

    expect(result.ready).toBe(true);
    expect(result.checks.database).toBe('ok');
    expect(result.checks.firebaseProjectId).toBe('ok');
    expect(result.checks.piiKey).toBe('ok');
  });

  it('DB 연결 실패 시 ready=false, database 에러 표시', async () => {
    vi.mocked(prisma.$queryRaw).mockRejectedValueOnce(new Error('connection refused'));

    const result = await checkReadiness();

    expect(result.ready).toBe(false);
    expect(result.checks.database).toContain('error');
  });

  it('DB 응답이 지연되면 타임아웃으로 ready=false', async () => {
    // resolve되지 않는 쿼리 → 타임아웃 경로
    vi.mocked(prisma.$queryRaw).mockImplementationOnce(() => new Promise(() => {}) as never);

    const result = await checkReadiness(20);

    expect(result.ready).toBe(false);
    expect(result.checks.database).toContain('timeout');
  });

  it('필수 설정 누락 시 ready=false', async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([{ '?column?': 1 }] as never);
    delete process.env.PII_ENCRYPTION_KEY;

    const result = await checkReadiness();

    expect(result.ready).toBe(false);
    expect(result.checks.piiKey).toBe('missing');
    expect(result.checks.database).toBe('ok'); // DB는 정상이나 설정 누락으로 not ready
  });
});
