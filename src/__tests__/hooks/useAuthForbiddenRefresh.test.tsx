import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { ReactNode } from 'react';

// 다른 관리자가 이 계정의 역할을 admin → employee 로 낮추면, 열려 있던 탭은 로그인 때 읽은
// 역할(admin)로 관리자 화면을 계속 그리고 서버는 403을 낸다(Sentry JAVASCRIPT-REACT-6X).
// apiFetch 가 알리는 api:forbidden 을 받아 /users/me 를 다시 읽어야 AuthGuard 가 바뀐 역할로 보낸다.

const { mockGetMe, fakeUser, authState } = vi.hoisted(() => {
    const fakeUser = {
        uid: 'u1',
        email: 'u1@example.com',
        isAnonymous: false,
        getIdTokenResult: () => Promise.resolve({ claims: { role: 'admin', orgId: 'org1' } }),
        getIdToken: () => Promise.resolve('token'),
    };
    return { mockGetMe: vi.fn(), fakeUser, authState: { currentUser: null as unknown } };
});

vi.mock('../../lib/firebase', () => ({
    default: {},
    auth: authState,
    db: {},
    authReady: Promise.resolve(),
}));
vi.mock('firebase/auth', () => ({
    getAuth: vi.fn(),
    onAuthStateChanged: (_auth: unknown, cb: (u: unknown) => void) => {
        cb(fakeUser);
        return vi.fn();
    },
    GoogleAuthProvider: vi.fn(),
}));
vi.mock('../../lib/tokenRefresh', () => ({ refreshTokenSilently: vi.fn(), refreshToken: vi.fn() }));
vi.mock('../../lib/auth', () => ({ handleRedirectResult: vi.fn().mockResolvedValue(null), logout: vi.fn() }));
vi.mock('../../lib/sentry', () => ({ setSentryUser: vi.fn() }));
vi.mock('../../lib/api/users', () => ({ getMe: (...a: unknown[]) => mockGetMe(...a) }));

import { AuthProvider, useAuth } from '../../hooks/useAuth';
import { API_FORBIDDEN_EVENT } from '../../lib/api/client';

const wrapper = ({ children }: { children: ReactNode }) => <AuthProvider>{children}</AuthProvider>;
const me = (role: string) => ({ id: 'u1', name: '직원', email: 'u1@example.com', role, organizationId: 'org1' });
const fireForbidden = () =>
    window.dispatchEvent(new CustomEvent(API_FORBIDDEN_EVENT, { detail: { path: '/users/pre-registered' } }));

beforeEach(() => {
    mockGetMe.mockReset();
    authState.currentUser = fakeUser;
});
afterEach(() => {
    vi.useRealTimers();
    authState.currentUser = null;
});

describe('useAuth — 403을 받으면 역할을 다시 읽는다', () => {
    it('다른 관리자가 역할을 낮췄으면 userData.role 이 새 역할로 바뀐다', async () => {
        mockGetMe.mockResolvedValueOnce(me('admin'));
        const { result } = renderHook(() => useAuth(), { wrapper });
        await waitFor(() => expect(result.current.userData?.role).toBe('admin'));

        mockGetMe.mockResolvedValueOnce(me('employee'));
        act(() => fireForbidden());

        await waitFor(() => expect(result.current.userData?.role).toBe('employee'));
        expect(mockGetMe).toHaveBeenCalledTimes(2);
    });

    it('연달아 온 403은 한 번만 다시 읽는다 — 화면 하나가 여러 API를 동시에 부른다', async () => {
        mockGetMe.mockResolvedValue(me('admin'));
        const { result } = renderHook(() => useAuth(), { wrapper });
        await waitFor(() => expect(result.current.userData?.role).toBe('admin'));

        act(() => { fireForbidden(); fireForbidden(); fireForbidden(); });
        await waitFor(() => expect(mockGetMe).toHaveBeenCalledTimes(2));
        await new Promise((r) => setTimeout(r, 20));
        expect(mockGetMe).toHaveBeenCalledTimes(2);
    });

    it('로그아웃 상태에서는 다시 읽지 않는다', async () => {
        mockGetMe.mockResolvedValueOnce(me('admin'));
        const { result } = renderHook(() => useAuth(), { wrapper });
        await waitFor(() => expect(result.current.userData?.role).toBe('admin'));

        authState.currentUser = null;
        act(() => fireForbidden());
        await new Promise((r) => setTimeout(r, 20));
        expect(mockGetMe).toHaveBeenCalledTimes(1);
    });
});
