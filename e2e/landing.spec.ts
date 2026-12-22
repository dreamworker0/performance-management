import { test, expect } from '@playwright/test';

// 문구는 src/components/auth/LandingPage.tsx 기준 — 카피 변경 시 여기도 함께 갱신
test.describe('랜딩 페이지', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/');
    });

    test('히어로 영역이 정상 렌더링된다', async ({ page }) => {
        // 메인 타이틀
        await expect(page.getByRole('heading', { name: /실적관리 프로그램/ })).toBeVisible({ timeout: 10000 });
        // 서브 타이틀
        await expect(page.getByText('사회복지시설·비영리단체 전용 스마트 솔루션')).toBeVisible();
        // CTA 버튼 2개
        await expect(page.getByRole('button', { name: /도입 신청/ }).first()).toBeVisible();
        await expect(page.getByRole('button', { name: '직원 로그인' })).toBeVisible();
        // 무료 체험 안내 텍스트
        await expect(page.getByText(/30일간 전 기능 무료 체험/)).toBeVisible();
    });

    test('3단계 시작 섹션이 표시된다', async ({ page }) => {
        const heading = page.getByText('단 3단계면 편리한 관리가 시작됩니다');
        await expect(heading).toBeVisible({ timeout: 10000 });
        const steps = ['도입 신청', '직원 초대', '스마트 실적 관리'];
        for (const step of steps) {
            await expect(page.getByRole('heading', { name: step, exact: true })).toBeVisible({ timeout: 10000 });
        }
    });

    test('주요 기능 카드 6개가 표시된다', async ({ page }) => {
        const features = [
            '스마트 실적 입력',
            '이용자 및 대상자 관리',
            '사업 구조 및 출석부 관리',
            '통계 보고서 자동 출력',
            '철저한 보안 및 데이터 격리',
            '현장 친화적 오프라인 지원',
        ];
        for (const title of features) {
            await expect(page.getByRole('heading', { name: title })).toBeVisible({ timeout: 10000 });
        }
    });

    test('부가 기능 칩이 표시된다', async ({ page }) => {
        const chips = [
            '실시간 보고서 자동 완성',
            '출석부 일괄 실적 등록',
            '기관별 독립 테넌트',
            '매일 밤 구글 클라우드 자동 백업',
            '일대일 도입 상담 지원',
        ];
        // 칩은 "{아이콘} {라벨}"이 한 텍스트 노드라 exact 매칭 불가 — 부분 매칭 사용
        for (const label of chips) {
            await expect(page.getByText(label)).toBeVisible({ timeout: 10000 });
        }
    });

    test('대상 안내 섹션이 표시된다', async ({ page }) => {
        const heading = page.getByText('누가 신청하고 사용할 수 있나요?');
        await expect(heading).toBeVisible({ timeout: 10000 });
        await expect(page.getByText(/고유번호증 또는 사업자등록증/).first()).toBeVisible();
        await expect(page.getByText(/모든 비영리단체/)).toBeVisible();
    });

    test('하단 CTA 섹션이 표시된다', async ({ page }) => {
        await expect(page.getByText('지금 바로 스마트한 실적 관리를 시작해 보세요')).toBeVisible({ timeout: 10000 });
        await expect(page.getByRole('button', { name: '30일 무료 체험 시작하기' })).toBeVisible();
    });

    test('푸터에 약관/개인정보 링크가 있다', async ({ page }) => {
        await expect(page.getByRole('link', { name: '이용약관' })).toBeVisible({ timeout: 10000 });
        await expect(page.getByRole('link', { name: '개인정보 처리방침' })).toBeVisible();
        await expect(page.getByText(/© 2026/)).toBeVisible();
    });

    // 비로그인 방문자는 신청 전에 로그인한다 — 신청 API가 로그인 토큰을 요구한다(e2e/org-application.spec.ts).
    test('도입 신청 CTA 클릭 시 로그인 화면으로 이동한다', async ({ page }) => {
        const ctaBtn = page.getByRole('button', { name: /도입 신청/ }).first();
        await ctaBtn.click();
        await expect(page).toHaveURL(/\/login$/);
    });

    test('직원 로그인 버튼 클릭 시 로그인 페이지로 이동한다', async ({ page }) => {
        const loginBtn = page.getByRole('button', { name: '직원 로그인' });
        await loginBtn.click();
        await expect(page).toHaveURL(/login/);
    });
});
