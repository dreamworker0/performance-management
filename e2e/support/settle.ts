/**
 * 페이지가 "다 그려진 뒤"를 기다리는 공용 도우미. 이 파일은 테스트 파일이 아니다.
 *
 * 공개 페이지 스펙들은 goto 뒤 waitForTimeout(1500~2000)으로 기다렸다. CI 가 매 커밋
 * 셀프호스티드 러너에서 돌기 시작하자(2026-09-26) PC 가 바쁠 때 번갈아 실패했다.
 *   - lazy 청크가 아직 안 와 버튼이 0개 / 포커스할 요소가 없음
 *   - 약관·개인정보 페이지의 animate-fade-in 이 끝나기 전에 axe 가 반투명 글자의
 *     대비를 재 color-contrast 위반(걸리는 요소가 매번 달랐다)
 * 고정 시간 대신 "본문 h1 이 보이고, 끝나는 애니메이션이 모두 끝날 때"를 기다린다.
 * (첫 방문 자동 새로고침 두 가지 — sw-purge.js 와 SW controllerchange — 는 playwright.config.js 가 막는다)
 */
import type { Page } from '@playwright/test';

export async function waitForSettled(page: Page): Promise<void> {
    // 공개 라우트는 모두 h1 이 하나 있다 — Suspense 스피너가 아니라 실제 페이지가 떴다는 신호
    await page.locator('h1').first().waitFor({ state: 'visible' });
    // 무한 반복(스피너·pulse)은 끝나지 않으므로 뺀다
    await page.evaluate(() =>
        Promise.all(
            document
                .getAnimations()
                .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
                .map((a) => a.finished.catch(() => undefined)),
        ),
    );
}

export async function gotoSettled(page: Page, path: string): Promise<void> {
    await page.goto(path);
    await waitForSettled(page);
}
