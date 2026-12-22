/**
 * postLoginRedirect — 로그인 뒤 돌아갈 경로를 탭 단위로 한 번만 기억한다.
 *
 * 비로그인 방문자가 /apply를 열면 로그인부터 받는다(신청 API가 토큰을 요구한다).
 * 로그인을 마친 전체 앱은 /login에서 시작해 /invite로 흘러가므로, 그 전에 여기서
 * 기억해 둔 경로로 URL을 바꿔 신청서로 돌려보낸다.
 *
 * 팝업 로그인은 lightEntry에서, 팝업이 막혀 리다이렉트 로그인으로 넘어간 경우는
 * 페이지가 새로 뜨므로 main.tsx에서 소비한다.
 */
const STORAGE_KEY = 'postLoginRedirect';

// 오픈 리다이렉트 방지 — 저장소 값은 조작될 수 있으므로 정해진 경로만 따른다.
const ALLOWED_PATHS = ['/apply'] as const;
type PostLoginPath = typeof ALLOWED_PATHS[number];

export function rememberPostLoginPath(path: PostLoginPath) {
    try {
        sessionStorage.setItem(STORAGE_KEY, path);
    } catch { /* 저장소 차단(시크릿 모드 등) — 로그인 뒤 기본 흐름(/invite)으로 간다 */ }
}

/**
 * 기억한 경로를 버린다. 신청에서 넘어오지 않은 로그인 화면(LoginPage)이 부른다 —
 * 신청 안내를 보고 첫 페이지로 빠졌다가 "직원 로그인"으로 다시 온 직원을 신청서로 끌고 가지 않는다.
 * 경로만으로는 이 경우를 가를 수 없다. 두 번 모두 /login에서 로그인하기 때문이다.
 */
export function forgetPostLoginPath() {
    try {
        sessionStorage.removeItem(STORAGE_KEY);
    } catch { /* 저장소 차단 — 애초에 기억된 값이 없다 */ }
}

/**
 * 기억한 경로를 꺼내고 지운다. 로그인 화면에서 로그인한 경우에만 돌려준다 —
 * 신청서를 열었다가 다른 화면으로 옮겨 간 뒤의 로그인까지 끌고 가지 않는다.
 */
export function consumePostLoginPath(currentPath: string): PostLoginPath | null {
    try {
        const saved = sessionStorage.getItem(STORAGE_KEY);
        sessionStorage.removeItem(STORAGE_KEY);
        if (currentPath !== '/login') return null;
        return ALLOWED_PATHS.find(p => p === saved) ?? null;
    } catch {
        return null;
    }
}
