import { prisma } from './prisma.js';

export interface ReadinessResult {
  ready: boolean;
  checks: Record<string, string>;
}

// DB 연결 확인 — SELECT 1에 짧은 타임아웃을 걸어 Neon 콜드스타트/네트워크 지연에
// readiness 프로브가 무한정 매달리지 않게 한다.
async function pingDb(timeoutMs: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      prisma.$queryRaw`SELECT 1`,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('db ping timeout')), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Readiness — 실제 트래픽을 받을 준비가 됐는지 확인한다(liveness와 분리).
 * DB 연결과 필수 설정(Firebase 프로젝트, PII 키)을 점검해 하나라도 실패하면 ready=false.
 * 부팅 시 검증되는 설정도 관측성을 위해 함께 노출한다.
 */
export async function checkReadiness(dbTimeoutMs = 3000): Promise<ReadinessResult> {
  const checks: Record<string, string> = {};
  let ready = true;

  try {
    await pingDb(dbTimeoutMs);
    checks.database = 'ok';
  } catch (e) {
    checks.database = `error: ${(e as Error).message}`;
    ready = false;
  }

  checks.firebaseProjectId = process.env.FIREBASE_PROJECT_ID ? 'ok' : 'missing';
  checks.piiKey = process.env.PII_ENCRYPTION_KEY ? 'ok' : 'missing';
  if (checks.firebaseProjectId !== 'ok' || checks.piiKey !== 'ok') ready = false;

  return { ready, checks };
}
