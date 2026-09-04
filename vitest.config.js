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
                // 실측 2026-09-04: lines 41.78 / stmts 40.68 / funcs 32.88 / branches 32.38.
                // (직전 기준선 32/31/23/21은 2026-08-22 실측에 맞춘 것이다. 거대 컴포넌트 3종을
                //  훅·순수 함수로 분해하고 테스트 41건을 붙이면서 실측이 8~10pt 올랐다.)
                // 테스트를 추가하면 이 값도 함께 올린다. 중기 목표 50%.
                lines: 40,
                statements: 39,
                functions: 31,
                branches: 31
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
