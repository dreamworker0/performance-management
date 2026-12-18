import { defineConfig } from 'vitest/config';

/**
 * functions 테스트 설정 — 2026-10-14 Jest(ts-jest)에서 옮겼다. 루트·api와 같은 Vitest다.
 *
 * 모드 두 개로 Jest 시절 스크립트 인터페이스를 그대로 유지한다.
 *   npm test               (--mode unit)     에뮬레이터 테스트 제외
 *   npm run test:emulator  (--mode emulator) *.emulator.test.ts 만, 파일 직렬
 * 지금 *.emulator.test.ts 는 하나도 없어 test:emulator 는 "No test files found"(exit 1)로
 * 끝난다. 일부러 --passWithNoTests 를 붙이지 않았다 — 도는 테스트가 없다는 사실을 숨기지 않는다.
 * (Jest 시절에는 더 나빴다: Jest 30에서 없어진 --testPathPattern 옵션 때문에 시작도 못 했다.
 *  CI는 이 스크립트를 부르지 않는다.)
 *
 * jose 스텁(jest/jose-stub.cjs)은 지웠다. Jest 30의 모듈 런타임이 Node 24.9 미만에서
 * require(esm)을 못 해 firebase-admin 14 → jose 6(ESM 전용)을 읽지 못한 우회였다.
 * Vitest는 node_modules를 Node에 맡기고, Node 22는 require(esm)을 한다.
 * (스텁이 하던 "실제 JWT 검증 경로를 타면 실패" 경보는 사라진다 — 테스트는 여전히
 *  firebase-admin/auth 를 전부 모킹한다.)
 */
export default defineConfig(({ mode }) => {
  const emulator = mode === 'emulator';
  return {
    test: {
      environment: 'node',
      globals: true,
      // 루트(vitest.config.js)와 api(CI의 --testTimeout=20000)와 같은 20초. 기본 5초로는 같은 PC에서
      // 셀프호스티드 러너가 돌 때 helpers.test.ts 가 시간 초과로 한 번 실패했다(2026-10-16).
      // CI functions 잡은 플래그 없이 npm test 를 부르므로 여기 값이 로컬·CI 양쪽에 적용된다.
      testTimeout: 20000,
      include: emulator ? ['src/**/*.emulator.test.ts'] : ['src/**/__tests__/**/*.test.ts'],
      exclude: emulator ? ['node_modules/**', 'lib/**'] : ['node_modules/**', 'lib/**', '**/*emulator*'],
    },
  };
});
