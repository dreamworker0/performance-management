import { defineConfig } from 'vitest/config';

// Firestore 보안 규칙 유닛 테스트 전용 설정.
// 에뮬레이터(firestore:8080)가 필요하므로 `firebase emulators:exec`로 감싸 실행한다.
// 루트 vitest 실행에서는 제외된다(vitest.config.js exclude).
export default defineConfig({
  test: {
    environment: 'node',
    include: ['firestore-tests/**/*.test.ts'],
    globals: true,
    // 규칙 평가 왕복이 있어 기본 타임아웃을 넉넉히.
    testTimeout: 15000,
    hookTimeout: 30000,
  },
});
