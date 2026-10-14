import '@testing-library/jest-dom/vitest';
import { vi } from 'vitest';
import { configure } from '@testing-library/react';

// waitFor·findBy* 의 대기 제한을 기본 1초에서 5초로 늘린다.
// 셀프호스티드 러너 3대가 한 PC 를 같이 써서, 파일의 첫 렌더가 로컬 200ms → CI 2.3초까지
// 늘어난다(2026-10-14 usePartnerManager 가 이것으로 master CI 를 깼다). 테스트 전체 제한
// (vitest.config testTimeout 20초)은 같은 이유로 이미 늘렸지만 waitFor 는 그 값을 따르지
// 않는다. 조건이 맞으면 즉시 끝나므로 통과하는 테스트는 느려지지 않는다.
// 계약: src/__tests__/testSetup.test.ts
configure({ asyncUtilTimeout: 5000 });

// @firebase/analytics는 초기화 시 실제 dynamic config 요청을 보낸다. 그 프라미스가
// jsdom 환경 teardown 이후에 resolve되면 SDK 내부에서 window를 참조하다
// "window is not defined"로 터지고, unhandled rejection이 테스트 런 전체를
// exit 1로 만든다(응답 타이밍에 따라 갈리는 플레이크 — 배포 CI를 랜덤하게 죽였다).
// lib/firebase.ts가 test 모드에서 초기화를 건너뛰지만, 다른 경로로 SDK를 직접
// 불러도 네트워크가 나가지 않도록 모듈 자체를 전역에서 막아 둔다.
vi.mock('firebase/analytics', () => ({
    getAnalytics: vi.fn(() => ({ app: { name: 'mock-analytics' } })),
    logEvent: vi.fn(),
    isSupported: vi.fn().mockResolvedValue(false),
    setUserId: vi.fn(),
    setUserProperties: vi.fn(),
}));

// jsdom에는 window.matchMedia가 없다. 앱 코드는 대체로 옵셔널 체이닝으로 넘기지만
// (useThemeStore의 prefers-color-scheme 조회 등) 라이브러리는 그렇지 않다 —
// react-hot-toast는 렌더 중 prefers-reduced-motion을 직접 조회한다.
// 최소 구현을 깔아 둔다. 개별 테스트에서 matches를 바꾸려면 spyOn으로 덮어쓰면 된다.
if (typeof window !== 'undefined' && !window.matchMedia) {
    window.matchMedia = ((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => {},      // deprecated API — 구형 라이브러리 호환
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
}
