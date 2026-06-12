import { test, expect } from '@playwright/test';

/**
 * 핵심 업무 워크플로우 E2E — 실적관리 도메인
 *
 * ⚠ 아래 시나리오는 인증 후 흐름이라 다음 전제가 갖춰져야 활성화할 수 있다:
 *   1. Firebase Auth 에뮬레이터 (`npx firebase emulators:start`, VITE_USE_EMULATOR=true)
 *   2. 테스트 전용 DB — Neon 브랜치(예: `e2e`)를 만들어 API의 DATABASE_URL로 지정.
 *      현재 로컬 api/.env는 운영 DB를 가리키므로 그대로 켜면 운영 데이터가 오염된다.
 *   3. 시드 데이터 — 승인된 기관 1개 + admin 계정 + leaf 사업 1개 + 이용자 2명
 *      (api/scripts/seed-dev.ts 참고)
 *
 * 전제가 갖춰지면 test.fixme를 test로 바꾸고 주석의 단계를 구현한다.
 */

test.describe('핵심 업무 워크플로우 (인증 필요 — 테스트 환경 구축 후 활성화)', () => {

    test.fixme('개별 실적 입력 → 목록 조회', async () => {
        // 1. admin 계정으로 로그인 (에뮬레이터)
        // 2. 실적 입력 화면 진입 → 사업(leaf)·이용자·날짜 선택 후 저장
        // 3. 실적 목록에서 방금 입력한 행이 보이는지 확인
        // 4. 같은 조건으로 중복 입력 시 안내가 뜨는지 확인
    });

    test.fixme('출석부 일괄 입력 (ATTENDANCE)', async () => {
        // 1. 사업별 등록 명단(Enrollment)에 이용자 2명 등록
        // 2. 출석부 화면에서 날짜 선택 → 2명 체크 → 일괄 저장
        // 3. 실적 목록에 2건 생성 확인, 재저장 시 중복 생성되지 않는지 확인
    });

    test.fixme('통계 조회 — 사업별·연령대별 집계 일치', async () => {
        // 1. 위에서 입력한 실적 기준으로 통계 화면 진입
        // 2. 사업 분류별 통계에서 건수·실인원 일치 확인
        // 3. 연령대별 통계에서 이용자 생년월일 기준 연령대 배분 확인
    });

    test.fixme('엑셀 내보내기 다운로드', async () => {
        // 1. 실적 목록 → 엑셀 내보내기 클릭
        // 2. download 이벤트 인터셉트 → 파일명 .xlsx 확인
        // const downloadPromise = page.waitForEvent('download');
        // await page.click('button:has-text("엑셀")');
        // expect((await downloadPromise).suggestedFilename()).toContain('.xlsx');
    });
});

// 비인증 상태에서도 핵심 진입 경로가 살아있는지 확인하는 스모크 테스트 (즉시 실행됨)
test.describe('핵심 진입 경로 스모크', () => {
    test('랜딩 → 로그인 화면 진입', async ({ page }) => {
        await page.goto('/');
        await expect(page).toHaveTitle(/실적관리/);
        // 로그인 진입점이 렌더링되는지 (텍스트는 LandingPage 기준)
        await expect(page.getByRole('button', { name: /시작|로그인/ }).first()).toBeVisible();
    });

    test('미인증 상태로 관리자 경로 접근 시 보호된다', async ({ page }) => {
        await page.goto('/admin');
        // 공개 랜딩으로 돌려보내져야 함 — 랜딩의 로그인 진입 버튼이 보이면 보호 성공
        await expect(page.getByRole('button', { name: '직원 로그인' })).toBeVisible();
    });
});
