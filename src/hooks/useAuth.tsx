/* eslint-disable react-refresh/only-export-components */
import { useState, useEffect, useRef, createContext, useContext, type ReactNode } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { auth, authReady } from '../lib/firebase';
import { refreshToken, refreshTokenSilently } from '../lib/tokenRefresh';
import { handleRedirectResult } from '../lib/auth';
import { setSentryUser } from '../lib/sentry';
import { getMe } from '../lib/api/users';
import { ApiError, clearApiCache, API_FORBIDDEN_EVENT } from '../lib/api/client';
import { clearUserImageCache } from '../lib/swCaches';
import { useOfflineQueueStore } from '../store/useOfflineQueueStore';
import type { User as UserDoc, AdminPageKey, AdminPagePermissionLevel, MobilePageKey, MobilePageVisibility } from '../types/user';
import { resolveRolePermissions, resolveMobilePermissions } from '../types/user';

interface AuthContextType {
    user: FirebaseUser | null;
    userData: UserDoc | null;
    loading: boolean;
    isSuperAdmin: boolean;
    orgDeleted: boolean;
    refreshUserData: () => Promise<void>;
    getPagePermission: (key: AdminPageKey) => AdminPagePermissionLevel;
    getMobilePagePermission: (key: MobilePageKey) => MobilePageVisibility;
}

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
    const [user, setUser] = useState<FirebaseUser | null>(null);
    const [userData, setUserData] = useState<UserDoc | null>(null);
    const [loading, setLoading] = useState(true);

    const prevClaimsRef = useRef<{ role?: string; orgId?: string }>({});
    const prevUidRef = useRef<string | null>(null);
    const cancelledRef = useRef(false);

    const fetchUserData = async (firebaseUser: FirebaseUser): Promise<void> => {
        try {
            const apiUser = await getMe();

            if (cancelledRef.current) return;

            // API 응답을 UserDoc 형태로 변환
            const userDoc: UserDoc = {
                id: apiUser.id,
                name: apiUser.name,
                email: apiUser.email,
                role: apiUser.role as UserDoc['role'],
                organizationId: apiUser.organizationId,
                theme: (apiUser.theme as 'light' | 'dark') ?? 'light',
                status: 'active',
                adminPagePermissions: apiUser.adminPagePermissions ?? undefined,
                rolePermissionTemplates: apiUser.organization?.rolePermissionTemplates ?? undefined,
                mobilePagePermissionTemplates: apiUser.organization?.mobilePagePermissionTemplates ?? undefined,
            };

            setUserData(userDoc);

            setSentryUser({
                uid: firebaseUser.uid,
                email: firebaseUser.email || '',
                role: userDoc.role,
                organizationId: userDoc.organizationId || '',
            });

            // Custom Claims와 DB 데이터 불일치 감지 시 토큰 강제 갱신
            const prev = prevClaimsRef.current;
            const isInitialLoad = prev.role === undefined;
            prevClaimsRef.current = { role: userDoc.role, orgId: userDoc.organizationId ?? undefined };

            if (isInitialLoad) {
                firebaseUser.getIdTokenResult(false)
                    .then(tokenResult => {
                        const claims = tokenResult.claims;
                        if (claims.orgId !== userDoc.organizationId || claims.role !== userDoc.role) {
                            return firebaseUser.getIdToken(true);
                        }
                    })
                    .catch(() => {});
            }
        } catch (err) {
            if (cancelledRef.current) return;
            // 사용자 DB 미등록 또는 비활성화 차단 (삭제됨 또는 차단됨)
            if (err instanceof ApiError && err.status === 403) {
                setUserData(null);
                // 브라우저의 Firebase Auth 세션도 즉각 파괴하여 다른 탭에서도 자동 로그아웃되도록 처리
                auth.signOut().catch(() => {});
            } else if (err instanceof ApiError && err.status === 404) {
                setUserData(null);
            } else {
                console.error('[Auth] 사용자 정보 조회 실패:', err);
                setUserData(null);
            }
        }
    };

    useEffect(() => {
        cancelledRef.current = false;

        const timeout = setTimeout(() => {
            if (loading) {
                console.debug('[Auth] 로딩 타임아웃 — 강제 해제');
                setLoading(false);
            }
        }, 10000);

        let unsubscribeAuth: (() => void) | null = null;

        authReady.then(() => {
            if (cancelledRef.current) return;

            handleRedirectResult().catch(err => console.error('[Auth] Redirect 에러:', err));

            unsubscribeAuth = onAuthStateChanged(auth, async (firebaseUser) => {
                if (firebaseUser && !firebaseUser.isAnonymous) {
                    // 중간 로그아웃 이벤트 없이 계정이 곧바로 바뀐 경우에도 이전 사용자의 캐시를 파기한다.
                    if (prevUidRef.current && prevUidRef.current !== firebaseUser.uid) {
                        clearApiCache();
                        void clearUserImageCache();
                    }
                    prevUidRef.current = firebaseUser.uid;
                    // 오프라인 실적 보관함을 현재 사용자 것으로 전환 (uid별 키에서 복원)
                    useOfflineQueueStore.getState().setOwner(firebaseUser.uid);
                    setUser(firebaseUser);
                    setLoading(true);
                    await fetchUserData(firebaseUser);
                    if (!cancelledRef.current) setLoading(false);
                } else {
                    // 로그아웃 — 다음 계정이 이전 사용자의 데이터를 보지 못하도록 모든 캐시를 비운다.
                    clearApiCache();
                    void clearUserImageCache();
                    useOfflineQueueStore.getState().setOwner(null);
                    prevUidRef.current = null;
                    setUser(null);
                    setUserData(null);
                    setLoading(false);
                    prevClaimsRef.current = {};
                    setSentryUser(null);
                }
            });
        });

        const handleVisibilityChange = () => {
            if (document.visibilityState === 'visible' && auth.currentUser && !auth.currentUser.isAnonymous) {
                refreshTokenSilently(auth.currentUser);
            }
        };
        document.addEventListener('visibilitychange', handleVisibilityChange);

        // API 403 → 역할을 다시 읽는다. 다른 관리자가 이 계정의 역할을 낮췄을 수 있다
        // (client.ts API_FORBIDDEN_EVENT 주석). 화면 하나가 여러 API를 동시에 부르므로
        // 10초에 한 번만 읽는다. 역할이 그대로면 아무것도 바뀌지 않는다.
        let lastForbiddenRefresh = 0;
        const handleForbidden = () => {
            const u = auth.currentUser;
            if (!u || u.isAnonymous) return;
            const now = Date.now();
            if (now - lastForbiddenRefresh < 10_000) return;
            lastForbiddenRefresh = now;
            void fetchUserData(u);
        };
        window.addEventListener(API_FORBIDDEN_EVENT, handleForbidden);

        // 주기적 토큰 검증 — 관리자가 사용자를 삭제(auth.deleteUser)했을 때
        // 해당 사용자의 탭이 idle 상태여도 30초 안에 자동 로그아웃되도록 한다.
        // 탭이 백그라운드일 땐 스킵하여 불필요한 Firebase Auth 호출을 피한다.
        const tokenCheckInterval = setInterval(async () => {
            const u = auth.currentUser;
            if (!u || u.isAnonymous || document.visibilityState !== 'visible') return;
            try {
                await refreshToken(u);
            } catch (err) {
                const code = (err as { code?: string })?.code || '';
                if (
                    code === 'auth/user-not-found' ||
                    code === 'auth/user-token-expired' ||
                    code === 'auth/user-disabled'
                ) {
                    console.info('[Auth] 계정이 더 이상 유효하지 않음 — 자동 로그아웃');
                    auth.signOut().catch(() => {});
                }
                // 그 외(네트워크 등)는 무시하고 다음 주기에 재시도
            }
        }, 30_000);

        return () => {
            cancelledRef.current = true;
            clearTimeout(timeout);
            clearInterval(tokenCheckInterval);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            window.removeEventListener(API_FORBIDDEN_EVENT, handleForbidden);
            if (unsubscribeAuth) unsubscribeAuth();
        };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const refreshUserData = async () => {
        if (auth.currentUser) await fetchUserData(auth.currentUser);
    };

    const isSuperAdmin = userData?.role === 'superAdmin';

    /**
     * 현재 사용자의 특정 관리자 메뉴 접근 권한을 반환한다.
     * 해석 순서: user override → org template → 시스템 기본값.
     * superAdmin / admin은 항상 'write'.
     */
    const getPagePermission = (key: AdminPageKey): AdminPagePermissionLevel => {
        if (!userData) return 'none';
        const resolved = resolveRolePermissions(
            userData.role,
            userData.adminPagePermissions ?? null,
            userData.rolePermissionTemplates ?? null,
        );
        return resolved[key] ?? 'none';
    };

    /**
     * 현재 사용자의 핸드폰 화면 공통 페이지 표시 여부를 반환한다.
     * employee/teamLeader만 기관 템플릿을 따르고, 그 외 직책은 항상 'show'.
     */
    const getMobilePagePermission = (key: MobilePageKey): MobilePageVisibility => {
        if (!userData) return 'show';
        const resolved = resolveMobilePermissions(
            userData.role,
            userData.mobilePagePermissionTemplates ?? null,
        );
        return resolved[key] ?? 'show';
    };

    return (
        <AuthContext.Provider value={{
            user, userData, loading, isSuperAdmin,
            orgDeleted: false, // TODO: API에서 기관 상태 체크 추가 시 구현
            refreshUserData,
            getPagePermission,
            getMobilePagePermission,
        }}>
            {children}
        </AuthContext.Provider>
    );
}

export function useAuth() {
    const context = useContext(AuthContext);
    if (!context) throw new Error('useAuth는 AuthProvider 내부에서 사용해야 합니다');
    return context;
}
