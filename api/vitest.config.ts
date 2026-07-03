import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/__tests__/**/*.test.ts'],
    globals: true,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'text-summary', 'json', 'lcov'],
      // 래칫 기준선 — src 전체(테스트 미접촉 파일 포함) 실측(2026-07: lines 45.5 /
      // stmts 44.6 / funcs 55.9 / branches 38.8)보다 약간 낮게 잡아 하락을 차단.
      // 새 파일을 무테스트로 추가하면 커버리지가 떨어져 CI가 잡는다. 테스트 추가 시 상향.
      thresholds: {
        lines: 44,
        statements: 43,
        functions: 54,
        branches: 37,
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
