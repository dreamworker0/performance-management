import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.describe('접근성 심화 검증', () => {
    // ConfirmModal의 포커스 트랩은 단위 테스트가 실제로 검증한다
    // (src/__tests__/components/ConfirmModal.test.tsx > 포커스 트랩).
    // 공개 페이지에서는 모달을 열 수 있는 경로가 없어 E2E로 재현할 수 없다.
    // 과거 이 자리에 있던 expect(count).toBeGreaterThanOrEqual(0)은 어떤 상황에서도
    // 통과해서, 검증됐다는 착각만 만들었다.

    test('네비게이션에 aria-label이 있다', async ({ page }) => {
        await page.goto('/');
        await page.waitForTimeout(2000);

        const navs = page.locator('nav[aria-label]');
        const count = await navs.count();
        expect(count).toBeGreaterThanOrEqual(1);
    });

    // 토스트 live region은 ToastProviderWrapper의 단위 테스트가 검증한다
    // (src/__tests__/hooks/ToastProvider.test.tsx). 공개 페이지는 lightEntry로 렌더되어
    // ToastProvider를 마운트하지 않으므로 E2E로는 확인할 수 없다.
    // 과거 이 자리에 있던 expect(count).toBeGreaterThanOrEqual(0)은 어떤 상황에서도
    // 통과해서, 검증됐다는 착각만 만들었다.

    test('인터랙티브 요소에 키보드 접근이 가능하다', async ({ page }) => {
        await page.goto('/');
        await page.waitForTimeout(2000);

        let focused = '';
        for (let i = 0; i < 5; i++) {
            await page.keyboard.press('Tab');
            focused = await page.evaluate(() => {
                const el = document.activeElement;
                return el?.tagName?.toLowerCase() ?? '';
            });
            if (['a', 'button', 'input', 'select', 'textarea'].includes(focused)) break;
        }

        // 포커스가 body가 아닌 인터랙티브 요소로 이동해야 함.
        expect(['a', 'button', 'input', 'select', 'textarea']).toContain(focused);
    });

    test('html lang 속성이 설정되어 있다', async ({ page }) => {
        await page.goto('/');
        const lang = await page.locator('html').getAttribute('lang');
        expect(lang).toBe('ko');
    });

    test('DNS prefetch 링크가 존재한다', async ({ page }) => {
        await page.goto('/');
        const dnsPrefetch = page.locator('link[rel="dns-prefetch"]');
        const count = await dnsPrefetch.count();
        expect(count).toBeGreaterThanOrEqual(1);
    });

    // 공개 페이지 전반 axe 위반 0 보장 (회귀 방지). 인증 페이지는 로그인 필요로 제외.
    const PUBLIC_ROUTES = ['/', '/login', '/apply', '/terms', '/privacy', '/faq', '/release-notes'];
    for (const route of PUBLIC_ROUTES) {
        test(`axe-core 위반이 없어야 한다: ${route}`, async ({ page }) => {
            await page.goto(route);
            await page.waitForTimeout(1500);

            const results = await new AxeBuilder({ page })
                .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'section508'])
                .exclude('iframe')
                .analyze();

            // 위반이 있으면 어떤 규칙·요소인지 메시지로 노출
            const summary = results.violations.map((v) => `${v.id}(${v.impact}) → ${v.nodes[0]?.target?.[0]}`);
            expect(summary, summary.join('\n')).toEqual([]);
        });
    }
});
