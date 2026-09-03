import { defineConfig } from '@playwright/test';

const isCI = !!process.env.CI;

// 인증 시나리오는 로컬 API + 테스트 DB + Auth 에뮬레이터가 있어야 돈다.
// 없으면 setup·authenticated 프로젝트가 통째로 skip되고, 기존 비인증 55건은 그대로 돈다.
const hasAuthEnv = !!process.env.E2E_API_BASE;

export default defineConfig({
    testDir: './e2e',
    timeout: 30000,
    retries: isCI ? 2 : 1,
    use: {
        baseURL: 'http://localhost:5178',
        headless: true,
        screenshot: 'only-on-failure',
    },
    projects: [
        // 에뮬레이터 계정 생성 + ID 토큰 발급. 인증 시나리오의 선행 단계.
        {
            name: 'setup',
            testMatch: /auth\.setup\.ts$/,
        },
        // 로그인 없이 도는 기존 표면 — 랜딩·약관·기관신청·a11y 등.
        {
            name: 'public',
            testIgnore: [/auth\.setup\.ts$/, /authenticated-flows\.spec\.ts$/],
        },
        // 로그인 뒤 흐름. setup이 만든 토큰을 쓴다.
        {
            name: 'authenticated',
            testMatch: /authenticated-flows\.spec\.ts$/,
            dependencies: hasAuthEnv ? ['setup'] : [],
        },
    ],
    webServer: {
        command: 'npx vite preview --port 5178',
        port: 5178,
        reuseExistingServer: false,
    },
});
