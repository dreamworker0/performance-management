import { test, expect } from '@playwright/test';

// 신청 API는 로그인 토큰을 요구한다. 비로그인 /apply는 신청서 대신 로그인 화면으로 간다
// (2026-11-02 — 그 전에는 비로그인 방문자가 서류까지 채운 뒤 제출에서 막혔다).
// 신청서 자체(필수 항목·전화번호 포맷·약관 동의 등)는 E2E가 Google 로그인을 자동화하지
// 못해 열 수 없으므로 src/__tests__/components/OrgApplicationPage.test.tsx 가 검사한다.
const APPLY_NOTICE = /기관 사용 신청서는 로그인한 뒤 작성할 수 있습니다/;

test.describe('기관 사용 신청 플로우 (비로그인)', () => {
    test('도입 신청 버튼은 로그인 화면으로 안내한다', async ({ page }) => {
        await page.goto('/');
        const applyBtn = page.getByRole('button', { name: /도입 신청/ }).first();
        await expect(applyBtn).toBeVisible({ timeout: 10000 });
        await applyBtn.click();
        await expect(page).toHaveURL(/\/login$/);
        await expect(page.getByText(APPLY_NOTICE)).toBeVisible();
    });

    test('/apply를 직접 열어도 신청서 대신 로그인 화면이 뜬다', async ({ page }) => {
        await page.goto('/apply');
        await expect(page).toHaveURL(/\/login$/, { timeout: 10000 });
        await expect(page.getByText(APPLY_NOTICE)).toBeVisible();
        await expect(page.getByRole('button', { name: /Google로 로그인/ })).toBeVisible();
        await expect(page.getByPlaceholder('○○복지관')).toHaveCount(0);
    });

    test('로그인 화면에 바로 들어오면 신청 안내는 보이지 않는다', async ({ page }) => {
        await page.goto('/login');
        await expect(page.getByRole('button', { name: /Google로 로그인/ })).toBeVisible({ timeout: 10000 });
        await expect(page.getByText(APPLY_NOTICE)).toHaveCount(0);
    });
});
