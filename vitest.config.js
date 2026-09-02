import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'url';

const __dirname = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
    plugins: [react()],
    resolve: {
        alias: {
            '@': fileURLToPath(new URL('./src', import.meta.url)),
        },
    },
    test: {
        env: {
            VITE_FIREBASE_API_KEY: 'test-api-key',
            VITE_FIREBASE_AUTH_DOMAIN: 'test.firebaseapp.com',
            VITE_FIREBASE_PROJECT_ID: 'test-project',
            VITE_FIREBASE_STORAGE_BUCKET: 'test-project.appspot.com',
            VITE_FIREBASE_MESSAGING_SENDER_ID: '123456789012',
            VITE_FIREBASE_APP_ID: '1:123456789012:web:1234567890abcdef',
            VITE_FIREBASE_MEASUREMENT_ID: 'G-TEST123456',
        },
        environment: 'jsdom',
        globals: true,
        setupFiles: ['./src/__tests__/setup.ts'],
        // api/는 자체 vitest 환경(자체 node_modules + Prisma client)에서 실행 — cd api && npx vitest run
        // firestore-tests/·storage-tests/는 에뮬레이터 필요 — npm run test:rules(:storage)로 별도 실행
        // .claude/worktrees/·.worktrees/는 저장소 안에 놓인 git worktree다. git은 무시하지만
        // vitest는 gitignore를 보지 않아, 빼지 않으면 남의 워크트리 테스트까지 수집한다
        // (82 → 225파일). 그쪽 실패가 pre-push 훅을 깨뜨려 모든 push를 막은 적이 있다.
        exclude: ['**/node_modules/**', '**/e2e/**', '**/functions/**', '**/api/**', '**/firestore-tests/**', '**/storage-tests/**', '**/.claude/worktrees/**', '**/.worktrees/**'],
        coverage: {
            provider: 'v8',
            reporter: ['text', 'text-summary', 'json', 'lcov'],
            thresholds: {
                // 래칫(ratchet) 기준선 — 실측보다 1pt 아래로 잡아 커버리지 "하락"을 CI에서 차단한다.
                // 실측 2026-08-22: lines 33.30 / stmts 32.34 / funcs 24.45 / branches 22.92.
                // (직전 기준선은 2026-07-12 실측에 맞춰 둔 뒤 갱신되지 않아 실측과 3~4pt 벌어져
                //  있었다 — 그 폭만큼은 하락해도 CI가 잡지 못했다.)
                // 테스트를 추가하면 이 값도 함께 올린다. 중기 목표 40~45%.
                lines: 32,
                statements: 31,
                functions: 23,
                branches: 21
            },
            include: ['src/**/*.{ts,tsx}'],
            exclude: [
                'src/__tests__/**',
                'src/types/**',
                'src/main.tsx',
                'src/sw.ts',
                'src/vite-env.d.ts',
                'src/components/common/UpdatePrompt.tsx',
                'src/components/common/InstallPrompt.tsx',
                'src/components/common/IOSInstallPrompt.tsx',
            ],
        },
    },
});
