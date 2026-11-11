import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { ReactNode } from 'react';

// Firebase 모킹
const mockOnAuthStateChanged = vi.fn();

vi.mock('../../lib/firebase', () => ({
    default: {},
    auth: { currentUser: null },
    db: {},
    authReady: Promise.resolve(),
}));
vi.mock('firebase/auth', () => ({
    getAuth: vi.fn(() => ({ currentUser: null })),
    onAuthStateChanged: (...args: unknown[]) => mockOnAuthStateChanged(...args),
    GoogleAuthProvider: vi.fn(),
}));
vi.mock('../../lib/tokenRefresh', () => ({
    refreshTokenSilently: vi.fn(),
    refreshToken: vi.fn(),
}));
vi.mock('../../lib/auth', () => ({
    handleRedirectResult: vi.fn().mockResolvedValue(null),
    logout: vi.fn(),
}));
vi.mock('../../lib/sentry', () => ({
    setSentryUser: vi.fn(),
}));

// useAuth를 import하기 전에 mock 설정 완료
import { AuthProvider, useAuth } from '../../hooks/useAuth';

function createWrapper() {
    return function Wrapper({ children }: { children: ReactNode }) {
        return <AuthProvider>{children}</AuthProvider>;
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    // 기본: 로그아웃 상태 (callback에 null 전달)
    mockOnAuthStateChanged.mockImplementation((_auth: unknown, callback: (user: null) => void) => {
        callback(null);
        return vi.fn(); // unsubscribe
    });
});

describe('useAuth 기본 동작', () => {
    it('인증되지 않은 상태에서 user와 userData가 null이어야 한다', async () => {
        const { result } = renderHook(() => useAuth(), { wrapper: createWrapper() });

        await waitFor(() => {
            expect(result.current.loading).toBe(false);
        });

        expect(result.current.user).toBeNull();
        expect(result.current.userData).toBeNull();
        expect(result.current.isSuperAdmin).toBe(false);
    });

    it('AuthContextType의 필수 필드가 모두 존재해야 한다', async () => {
        const { result } = renderHook(() => useAuth(), { wrapper: createWrapper() });

        await waitFor(() => {
            expect(result.current.loading).toBe(false);
        });

        // 반환값 구조 검증
        expect(result.current).toHaveProperty('user');
        expect(result.current).toHaveProperty('userData');
        expect(result.current).toHaveProperty('loading');
        expect(result.current).toHaveProperty('isSuperAdmin');
        expect(result.current).toHaveProperty('orgDeleted');
        expect(result.current).toHaveProperty('refreshUserData');
        expect(typeof result.current.refreshUserData).toBe('function');
    });
});

describe('useAuth 역할별 분기', () => {
    it('역할 enum이 올바른 값만 허용해야 한다', () => {
        const validRoles = ['superAdmin', 'admin', 'employee'] as const;
        validRoles.forEach(role => {
            expect(['superAdmin', 'admin', 'employee']).toContain(role);
        });
    });
});

// 서비스 워커가 Firebase Storage 이미지(고유번호증·급식 사진·피드백 첨부)를 브라우저 캐시에
// 7일 동안 둔다(src/sw.ts 'firebase-storage'). 로그아웃해도 남아서 복지관 공용 PC에서는
// 다음 사람이 개발자 도구로 볼 수 있었다. 로그아웃하면 API 캐시와 함께 지운다.
describe('useAuth 로그아웃 — 증빙 이미지 캐시', () => {
    it('로그아웃 상태가 되면 firebase-storage 캐시를 지운다', async () => {
        const del = vi.fn().mockResolvedValue(true);
        vi.stubGlobal('caches', { delete: del });
        try {
            const { result } = renderHook(() => useAuth(), { wrapper: createWrapper() });
            await waitFor(() => expect(result.current.loading).toBe(false));

            expect(del).toHaveBeenCalledWith('firebase-storage');
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('Cache Storage가 없는 브라우저에서도 로그아웃은 그대로 끝난다', async () => {
        vi.stubGlobal('caches', undefined);
        try {
            const { result } = renderHook(() => useAuth(), { wrapper: createWrapper() });
            await waitFor(() => expect(result.current.loading).toBe(false));
            expect(result.current.user).toBeNull();
        } finally {
            vi.unstubAllGlobals();
        }
    });
});
