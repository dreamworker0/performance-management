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
        exclude: ['**/node_modules/**', '**/e2e/**', '**/functions/**', '**/api/**', '**/firestore-tests/**', '**/storage-tests/**'],
        coverage: {
            provider: 'v8',
            reporter: ['text', 'text-summary', 'json', 'lcov'],
            thresholds: {
                // 래칫(ratchet) 기준선 — 현재 실측(2026-07-12: lines 29.98 / stmts 29.11 /
                // funcs 21.97 / branches 20.68)보다 약간 낮게 잡아 커버리지 "하락"을 CI에서 차단한다.
                // 개선 보고서 1차 목표(line 25 / branch 20) 달성·유지. 테스트를 추가할 때마다
                // 이 값을 실측치까지 끌어올려 단계적으로 상향한다(중기 목표 40~45%).
                lines: 29,
                statements: 28,
                functions: 21,
                branches: 20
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
