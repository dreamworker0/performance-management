import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/__tests__/**/*.test.ts'],
    globals: true,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'text-summary', 'json', 'lcov'],
      // 래칫 기준선 — src 전체(테스트 미접촉 파일 포함) 실측보다 1pt 아래로 잡아 하락을 차단.
      // 실측 2026-09-12(vitest 5.0.0): lines 65.01 / stmts 62.90 / funcs 71.29 / branches 55.47.
      // CI와 같은 조건으로 쟀다 — npx vitest run --coverage --exclude "**/integration/**".
      // (직전 기준선 58/56/64/49는 2026-08-22 실측 59.73/57.97/65.45/50.78 기준이다.
      //  그 뒤 테스트가 늘어 실측이 4.7~5.9pt 올라 기준선과 벌어져 있었다.)
      //
      // vitest 4 → 5 업그레이드가 측정값을 바꾸지 않았다. 같은 커밋에서 두 버전으로 재 본 결과
      // lines 65.00 → 65.01 / stmts 62.94 → 62.90 / funcs·branches 동일이다.
      //
      // 새 파일을 무테스트로 추가하면 커버리지가 떨어져 CI가 잡는다. 테스트 추가 시 상향.
      thresholds: {
        lines: 64,
        statements: 61,
        functions: 70,
        branches: 54,
      },
      include: ['src/**/*.ts'],
      exclude: [
        'src/**/__tests__/**',
        'src/index.ts',
        'src/**/*.d.ts',
      ],
    },
  },
});
