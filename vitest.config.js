import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'url';

const __dirname = fileURLToPath(new URL('.', import.meta.url));

// window.location·document 를 통째로 바꿔 끼우는 테스트 — vmThreads 에서 재정의가 막힌다(아래 projects).
const VM_INCOMPATIBLE = [
    'src/__tests__/components/AuthGuard.test.tsx',
    'src/__tests__/components/InviteCodePage.test.tsx',
    'src/__tests__/components/MorePage.test.tsx',
    'src/__tests__/components/SaTestMode.test.tsx',
    'src/__tests__/lib/inAppBrowser.test.ts',
    'src/__tests__/lib/lazyWithRetry.test.ts',
];

export default defineConfig({
    plugins: [react()],
    resolve: {
        alias: {
            '@': fileURLToPath(new URL('./src', import.meta.url)),
            // vite-plugin-pwa 의 가상 모듈 — 테스트 설정에는 PWA 플러그인이 없어 해석되지 않는다.
            // 빈 스텁으로 잇고, 동작을 보는 테스트(UpdatePrompt)는 vi.mock 으로 갈아 끼운다.
            'virtual:pwa-register': fileURLToPath(new URL('./src/__tests__/helpers/pwaRegisterStub.ts', import.meta.url)),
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
        // jsdom 을 파일마다 새로 만드는 비용이 전체의 65% 였다(기본 풀 106초). vmThreads 는 워커당
        // 한 번 만든 환경을 VM 컨텍스트로 나눠 써서 같은 1,345건이 18초에 끝난다(2026-09-26 로컬 실측).
        // 셀프호스티드 러너가 한 PC 를 나눠 쓰는 CI 의 CPU 부하를 줄이려는 것이다.
        //
        // 단, VM 컨텍스트에서는 window.location·document 를 재정의할 수 없다. 그걸 바꿔 끼우는 파일은
        // 'isolated' 프로젝트(기존 threads 풀)에서 돈다(extends:true 는 배열을 합치므로 vm 의 exclude 는
        // 위 exclude 에 더해진다). 새로 그런 테스트를 쓰면 VM_INCOMPATIBLE 에 더한다 — 빠뜨리면 "Cannot redefine property: location" 으로 바로 실패하므로 조용히 새지 않는다.
        projects: [
            {
                extends: true,
                test: { name: 'vm', pool: 'vmThreads', exclude: VM_INCOMPATIBLE },
            },
            {
                extends: true,
                test: { name: 'isolated', pool: 'threads', include: VM_INCOMPATIBLE },
            },
        ],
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
