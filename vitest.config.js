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
        // CI(ci.yml frontend 잡)는 --testTimeout=20000 으로 돈다. 로컬 pre-push(npm run test)가
        // 기본 5초였던 탓에 같은 PC에서 셀프호스티드 러너가 돌 때 저장소 전체를 훑는 정적 계약
        // 테스트가 시간 초과로 번갈아 실패했다(2026-09-25). 로컬도 CI 와 같은 값으로 맞춘다.
        testTimeout: 20000,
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
                // 실측 2026-09-12(vitest 5.0.0): lines 43.46 / stmts 42.24 / funcs 34.63 / branches 34.80.
                // (직전 기준선 40/39/31/31은 2026-09-04 실측 41.78/40.68/32.88/32.38에 맞춘 것이다.
                //  그 뒤 테스트가 늘어 실측이 1.7~2.4pt 올랐다.)
                //
                // vitest 4 → 5 업그레이드가 측정값을 바꾸지 않았다. 같은 커밋에서 두 버전으로
                // 재 본 결과 lines 43.44 → 43.46 / stmts 42.30 → 42.24 / funcs·branches 동일이다
                // (분모가 4줄 줄어든 만큼의 차이다). 래칫을 내려서 통과시킨 것이 아니다.
                //
                // 테스트를 추가하면 이 값도 함께 올린다. 중기 목표 50%.
                lines: 42,
                statements: 41,
                functions: 33,
                branches: 33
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
