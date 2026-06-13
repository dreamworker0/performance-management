import { defineConfig } from '@playwright/test';

const isCI = !!process.env.CI;

export default defineConfig({
    testDir: './e2e',
    timeout: 30000,
    retries: isCI ? 2 : 1,
    use: {
        baseURL: 'http://localhost:5178',
        headless: true,
        screenshot: 'only-on-failure',
    },
    webServer: {
        command: 'npx vite preview --port 5178',
        port: 5178,
        reuseExistingServer: false,
    },
});
