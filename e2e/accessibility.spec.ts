import { test, expect } from '@playwright/test';
import { gotoSettled } from './support/settle';

test.describe('접근성 기본 검증', () => {
    test('랜딩 페이지에 h1 태그가 정확히 1개 존재한다', async ({ page }) => {
        await page.goto('/');
        const h1 = page.locator('h1');
        await expect(h1).toHaveCount(1);
    });

    test('모든 이미지에 alt 속성이 있다', async ({ page }) => {
        await gotoSettled(page, '/');
        const images = page.locator('img');
        const count = await images.count();
        for (let i = 0; i < count; i++) {
            const alt = await images.nth(i).getAttribute('alt');
            // alt 속성이 존재해야 함 (빈 문자열은 데코레이션 이미지로 허용)
            expect(alt).not.toBeNull();
        }
    });

    test('버튼에 접근 가능한 텍스트가 있다', async ({ page }) => {
        await gotoSettled(page, '/');
        const buttons = page.locator('button:visible');
        const count = await buttons.count();
        expect(count).toBeGreaterThan(0);
        for (let i = 0; i < count; i++) {
            const btn = buttons.nth(i);
            const text = await btn.textContent();
            const ariaLabel = await btn.getAttribute('aria-label');
            const title = await btn.getAttribute('title');
            // 텍스트, aria-label, title 중 최소 하나는 있어야 함
            const hasLabel = (text && text.trim().length > 0) || ariaLabel || title;
            expect(hasLabel).toBeTruthy();
        }
    });

    // 'input 필드에 적절한 label이 있다'는 신청서(/apply)를 대상으로 했다. 비로그인 /apply가
    // 로그인 화면으로 바뀌어(2026-11-02) src/__tests__/components/OrgApplicationPage.test.tsx 로 옮겼다.
});
