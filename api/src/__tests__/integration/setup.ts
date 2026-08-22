/**
 * DB 통합 테스트 공통 설정.
 *
 * TEST_DATABASE_URL이 없으면 통합 테스트를 전부 skip한다 — CI·로컬 기본 실행을 막지 않기 위해서다.
 * 자세한 배경과 실행 방법은 같은 폴더의 README.md 참고.
 */
import { randomUUID } from 'node:crypto';

/** 통합 테스트 대상 DB 접속 문자열. 미설정이면 null. */
export const TEST_DB_URL = process.env.TEST_DATABASE_URL ?? null;

/** describe.skipIf(SKIP_DB_TESTS) 형태로 사용한다. */
export const SKIP_DB_TESTS = !TEST_DB_URL;

/**
 * 실수로 운영 DB에 붙는 것을 막는 가드.
 *
 * 통합 테스트는 데이터를 만들고 지우므로 운영 DB에 붙으면 즉시 사고다.
 * 로컬 api/.env가 오랫동안 운영 DB를 가리켜 왔던 이력이 있어(README 참고)
 * "설정을 실수해도 안전"하도록 접속 전에 한 번 더 확인한다.
 */
export function assertNotProductionDb(url: string): void {
  if (process.env.ALLOW_PROD_DB_TESTS === 'true') return;

  const looksProduction = /prod|production|main(?![a-z])/i.test(url);
  if (looksProduction) {
    throw new Error(
      `[통합 테스트] TEST_DATABASE_URL이 운영 DB로 보입니다 — 접속을 중단합니다.\n` +
        `테스트 전용 브랜치를 사용하세요. 의도한 것이라면 ALLOW_PROD_DB_TESTS=true로 우회할 수 있습니다.`,
    );
  }
}

/**
 * 확장(soft delete 자동 제외 + PII 암·복호화)이 적용된 실제 Prisma 클라이언트를 만든다.
 *
 * lib/prisma.ts는 import 시점에 DATABASE_URL을 읽으므로, 그 전에 TEST_DATABASE_URL로 바꿔 둔다.
 * 동적 import를 쓰는 이유 — 모듈 최상단 import면 DB가 없는 환경에서도 클라이언트가
 * 생성되어 skip이 무의미해진다.
 */
export async function makeTestPrisma() {
  if (!TEST_DB_URL) throw new Error('TEST_DATABASE_URL 미설정');
  assertNotProductionDb(TEST_DB_URL);

  process.env.DATABASE_URL = TEST_DB_URL;
  const { prisma } = await import('../../lib/prisma.js');
  return prisma;
}

/** 픽스처 ID 접두사 — 사고 시 식별·정리를 쉽게 한다. */
export const FIXTURE_PREFIX = 'it-';

/** 충돌하지 않는 픽스처 ID를 만든다. */
export function fixtureId(label: string): string {
  return `${FIXTURE_PREFIX}${label}-${randomUUID().slice(0, 8)}`;
}
