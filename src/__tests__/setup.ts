import '@testing-library/jest-dom';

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
