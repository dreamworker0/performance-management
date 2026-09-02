import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../lib/prisma.js', () => ({
  prisma: { $queryRaw: vi.fn() },
}));

vi.mock('../lib/firebaseAdmin.js', () => ({
  auth: { listUsers: vi.fn() },
}));

import { checkReadiness } from '../lib/health.js';
import { prisma } from '../lib/prisma.js';
import { auth } from '../lib/firebaseAdmin.js';

describe('checkReadiness — 준비 상태 점검', () => {
  const origEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.FIREBASE_PROJECT_ID = 'proj';
    process.env.PII_ENCRYPTION_KEY = 'key';
    // 기본은 인증 정상 — 각 테스트가 필요할 때만 실패로 덮는다.
    vi.mocked(auth.listUsers).mockResolvedValue({ users: [], pageToken: undefined } as never);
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

// FIREBASE_PROJECT_ID 환경변수 존재 확인만으로는 인증이 살아있는지 알 수 없었다.
// firebase-admin 13 → 14 모듈러 마이그레이션을 배포할 때, 인증 초기화를 고치는
// 변경인데도 이 엔드포인트가 계속 ready를 반환해 자동 검증이 불가능했다.
// 자격증명이 실제로 필요한 호출을 넣어 그 공백을 막는다.
describe('checkReadiness — Firebase Auth 점검', () => {
  const origEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.FIREBASE_PROJECT_ID = 'proj';
    process.env.PII_ENCRYPTION_KEY = 'key';
    vi.mocked(prisma.$queryRaw).mockResolvedValue([{ '?column?': 1 }] as never);
    vi.mocked(auth.listUsers).mockResolvedValue({ users: [], pageToken: undefined } as never);
  });

  afterEach(() => {
    process.env = { ...origEnv };
  });

  it('자격증명이 필요한 호출로 점검한다', async () => {
    // verifyIdToken은 구글 공개키만 필요해 자격증명이 깨져도 성공한다.
    // 자격증명을 실제로 쓰는 호출이어야 ADC/서비스 계정 문제를 잡을 수 있다.
    const result = await checkReadiness();

    expect(auth.listUsers).toHaveBeenCalledWith(1);
    expect(result.checks.auth).toBe('ok');
    expect(result.ready).toBe(true);
  });

  it('인증 호출이 실패하면 ready=false', async () => {
    vi.mocked(auth.listUsers).mockRejectedValue(
      new Error('Could not load the default credentials') as never,
    );

    const result = await checkReadiness();

    expect(result.ready).toBe(false);
    expect(result.checks.auth).toContain('error');
    expect(result.checks.database).toBe('ok'); // DB는 정상 — 인증만 문제
  });

  it('인증 응답이 지연되면 타임아웃으로 ready=false', async () => {
    vi.mocked(auth.listUsers).mockImplementation(() => new Promise(() => {}) as never);

    const result = await checkReadiness(3000, 20);

    expect(result.ready).toBe(false);
    expect(result.checks.auth).toContain('timeout');
  });

  it('DB와 인증을 함께 점검해 각각 따로 보고한다', async () => {
    vi.mocked(prisma.$queryRaw).mockRejectedValue(new Error('connection refused') as never);
    vi.mocked(auth.listUsers).mockRejectedValue(new Error('bad credentials') as never);

    const result = await checkReadiness();

    expect(result.ready).toBe(false);
    expect(result.checks.database).toContain('error');
    expect(result.checks.auth).toContain('error');
  });
});
