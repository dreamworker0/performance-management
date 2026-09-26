import { readFileSync } from 'node:fs';
import { defineConfig } from '@playwright/test';

const isCI = !!process.env.CI;

// 인증 시나리오는 로컬 API + 테스트 DB + Auth 에뮬레이터가 있어야 돈다.
// 없으면 setup·authenticated 프로젝트가 통째로 skip되고, 기존 비인증 55건은 그대로 돈다.
const hasAuthEnv = !!process.env.E2E_API_BASE;

// 셀프호스티드 CI 는 한 PC 에서 러너가 여러 대 돈다 — 러너별로 배정한 포트를 쓴다(ci.yml browser 잡).
const PREVIEW_PORT = Number(process.env.E2E_PREVIEW_PORT ?? 5178);

// public/sw-purge.js 는 localStorage 에 sw_purge_v 가 없는 첫 방문 브라우저를 1초 뒤 새로고침한다.
// Playwright 는 테스트마다 새 컨텍스트라 모든 테스트가 1초쯤 새로고침을 겪었다 — 측정 중 페이드인이
// 다시 돌거나 page.evaluate 컨텍스트가 사라져 번갈아 실패했다(2026-09-26). 버전을 스크립트에서 읽어
// 미리 넣어 둔다. 못 읽으면 조용히 흔들리게 두지 않고 설정 단계에서 죽는다.
const PURGE_VER = readFileSync('public/sw-purge.js', 'utf8').match(/PURGE_VER\s*=\s*'([^']+)'/)?.[1];
if (!PURGE_VER) throw new Error('public/sw-purge.js 에서 PURGE_VER 를 찾지 못했다 — playwright.config.js 를 함께 고쳐라');

export default defineConfig({
    testDir: './e2e',
    timeout: 30000,
    retries: isCI ? 2 : 1,
    use: {
        baseURL: `http://localhost:${PREVIEW_PORT}`,
        headless: true,
        screenshot: 'only-on-failure',
        // 첫 방문에 서비스 워커가 설치되면 main.tsx 의 controllerchange 가 페이지를 새로고침한다.
        // 측정 도중 페이드인이 처음부터 다시 돌거나 page.evaluate 컨텍스트가 사라져 번갈아
        // 실패했다(2026-09-26). SW 자체를 보는 테스트만 serviceWorkers:'allow' 로 켠다.
        serviceWorkers: 'block',
        storageState: {
            cookies: [],
            origins: [{
                origin: `http://localhost:${PREVIEW_PORT}`,
                localStorage: [{ name: 'sw_purge_v', value: PURGE_VER }],
            }],
        },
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
        command: `npx vite preview --port ${PREVIEW_PORT} --strictPort`,
        port: PREVIEW_PORT,
        reuseExistingServer: false,
    },
});
