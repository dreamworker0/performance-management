// virtual:pwa-register 테스트용 스텁(vitest.config.js 별칭). 실제 등록은 하지 않는다.
export function registerSW(): (reloadPage?: boolean) => Promise<void> {
    return async () => {};
}
