import { prisma } from './prisma.js';
import { auth } from './firebaseAdmin.js';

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

// Firebase Auth 확인 — **자격증명이 실제로 필요한** 호출을 쓴다.
// verifyIdToken은 구글 공개키만 필요해 ADC·서비스 계정이 깨져도 성공하므로 검증에 쓸 수 없다.
// listUsers(1)은 읽기 전용이고 페이로드가 작으면서 자격증명으로 토큰을 교환한다.
// 이 API가 운영에서 이미 쓰는 권한 범위(getUser·setCustomUserClaims 등) 안에 있다.
async function pingAuth(timeoutMs: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      auth.listUsers(1),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('auth ping timeout')), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Readiness — 실제 트래픽을 받을 준비가 됐는지 확인한다(liveness와 분리).
 * DB 연결, Firebase Auth 자격증명, 필수 설정(Firebase 프로젝트, PII 키)을 점검해
 * 하나라도 실패하면 ready=false. 부팅 시 검증되는 설정도 관측성을 위해 함께 노출한다.
 *
 * auth 점검을 넣은 이유: 이 엔드포인트는 오랫동안 FIREBASE_PROJECT_ID 환경변수 존재만
 * 확인해, 인증이 죽어도 ready를 반환했다. firebase-admin 13 → 14 모듈러 마이그레이션처럼
 * 인증 초기화를 바꾸는 배포에서 자동 검증 수단이 없었다.
 *
 * 결과를 캐시하지 않는다 — 소비자가 배포 워크플로의 검증 스텝(최대 12회 재시도)뿐이라
 * 호출량이 미미하고, 캐시가 재시도 중 낡은 'ok'를 돌려주면 배포 게이트가 무력해진다.
 * HTTP readiness 프로브를 붙이게 되면 그때 캐시를 다시 검토할 것.
 */
export async function checkReadiness(dbTimeoutMs = 3000, authTimeoutMs = 3000): Promise<ReadinessResult> {
  const checks: Record<string, string> = {};
  let ready = true;

  try {
    await pingDb(dbTimeoutMs);
    checks.database = 'ok';
  } catch (e) {
    checks.database = `error: ${(e as Error).message}`;
    ready = false;
  }

  try {
    await pingAuth(authTimeoutMs);
    checks.auth = 'ok';
  } catch (e) {
    checks.auth = `error: ${(e as Error).message}`;
    ready = false;
  }

  checks.firebaseProjectId = process.env.FIREBASE_PROJECT_ID ? 'ok' : 'missing';
  checks.piiKey = process.env.PII_ENCRYPTION_KEY ? 'ok' : 'missing';
  if (checks.firebaseProjectId !== 'ok' || checks.piiKey !== 'ok') ready = false;

  return { ready, checks };
}
