import { signInWithPopup, signInWithRedirect, signOut, getRedirectResult } from 'firebase/auth';
import type { AuthError } from 'firebase/auth';
import { auth, googleProvider } from './firebase';

/**
 * Google 로그인.
 *
 * signInWithPopup을 기본으로 사용한다.
 * → 앱 도메인(web.app)과 authDomain(firebaseapp.com)이 달라
 *   signInWithRedirect는 서드파티 쿠키/스토리지 차단으로 복귀 시 세션이 유실된다.
 *   팝업은 도메인 분리 영향을 받지 않는다.
 * → 팝업이 차단되는 환경(일부 인앱 브라우저)에서만 redirect로 폴백한다.
 */
export const signInWithGoogle = async () => {
    try {
        console.info('[Auth] Google 로그인 - signInWithPopup 시도');
        await signInWithPopup(auth, googleProvider);
    } catch (error) {
        const authErr = error as AuthError;
        // 사용자가 직접 팝업을 닫은 경우는 폴백 없이 조용히 종료
        if (authErr.code === 'auth/cancelled-popup-request' || authErr.code === 'auth/popup-closed-by-user') {
            return;
        }
        // 팝업이 열리지 못하는 환경 → redirect 폴백
        if (authErr.code === 'auth/popup-blocked' || authErr.code === 'auth/operation-not-supported-in-this-environment') {
            console.info('[Auth] 팝업 차단 감지 — signInWithRedirect 폴백');
            await signInWithRedirect(auth, googleProvider);
            return;
        }
        console.error('Google 로그인 실패:', authErr.code, authErr.message, error);
        throw error;
    }
};

/**
 * Redirect 로그인 복귀 시 결과 처리.
 * onAuthStateChanged가 자동으로 user를 감지하므로,
 * 이 함수는 에러 처리 목적으로만 호출한다.
 */
export const handleRedirectResult = async () => {
    try {
        const result = await getRedirectResult(auth);
        return result?.user ?? null;
    } catch (error) {
        // redirect 인증을 사용하지 않은 환경에서 getRedirectResult 호출 시
        // Firebase 내부에서 발생하는 정상적인 assertion — 무시해도 안전
        const errMsg = (error as Error)?.message;
        if (errMsg?.includes('Pending promise was never set')) {
            return null;
        }
        const authErr = error as AuthError;
        console.error('Redirect 로그인 결과 처리 실패:', authErr.code, authErr.message);
        throw error;
    }
};

export const logout = async () => {
    try {
        await signOut(auth);
    } catch (error) {
        console.error('로그아웃 실패:', error);
        throw error;
    }
};
