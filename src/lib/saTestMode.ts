import { SA_TEST_ROLE_KEY } from '../App';

/**
 * 슈퍼관리자 체험 모드 — 화면이 고를 수 있는 역할과 그 역할이 들어가는 화면.
 *
 * 서버(api/src/middleware/auth.ts의 SA_TEST_ROLES)가 받는 다섯 역할과 같아야 한다.
 * 그 밖의 값은 서버가 400으로 막는다.
 * 이동 경로는 AuthGuard의 역할별 대시보드 분기와 같다 — 관리자·팀장은 /admin,
 * 직원·강사·영양사는 /employee.
 */
export const SA_TEST_ROLE_OPTIONS = [
    { role: 'admin', label: '관리자', path: '/admin' },
    { role: 'teamLeader', label: '팀장', path: '/admin' },
    { role: 'employee', label: '직원', path: '/employee' },
    { role: 'instructor', label: '강사', path: '/employee' },
    { role: 'nutritionist', label: '영양사', path: '/employee' },
] as const;

export type SaTestRole = typeof SA_TEST_ROLE_OPTIONS[number]['role'];

/** 역할 값의 한글 이름. 모르는 값이면 null. */
export function saTestRoleLabel(role: string | null): string | null {
    return SA_TEST_ROLE_OPTIONS.find((o) => o.role === role)?.label ?? null;
}

/**
 * 화면 분기에 쓰는 역할 — 슈퍼관리자가 체험 중이면 고른 역할, 아니면 실제 역할.
 *
 * 체험 중에도 userData.role은 'superAdmin'이다(/api/users/me는 서버가 역할을 바꾸지 않는 체험 예외 경로).
 * 그래서 역할로 탭·메뉴·라우트를 고르는 곳은 userData.role이 아니라 이 값을 본다.
 * 다섯 역할 밖의 값은 체험으로 치지 않는다 — 서버도 그 값을 400으로 막는다.
 */
export function resolveEffectiveRole(role: string | undefined, isSuperAdmin: boolean): string | undefined {
    if (!isSuperAdmin) return role;
    const stored = localStorage.getItem(SA_TEST_ROLE_KEY);
    return SA_TEST_ROLE_OPTIONS.find((o) => o.role === stored)?.role ?? role;
}

/** 체험 역할을 저장하고 그 역할의 화면으로 전체 리로드한다(인증 상태를 새로 읽도록). */
export function enterSaTestMode(role: SaTestRole): void {
    const option = SA_TEST_ROLE_OPTIONS.find((o) => o.role === role);
    if (!option) return;
    localStorage.setItem(SA_TEST_ROLE_KEY, option.role);
    window.location.href = option.path;
}

/** 체험 모드를 끄고 슈퍼관리자 화면으로 돌아간다 — 레이아웃의 "⚡ 슈퍼관리자" 버튼과 같은 방식. */
export function exitSaTestMode(): void {
    localStorage.removeItem(SA_TEST_ROLE_KEY);
    window.location.href = '/super-admin';
}
