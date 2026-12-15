import { signInWithPopup, signInWithRedirect, signOut, getRedirectResult } from 'firebase/auth';
import type { AuthError } from 'firebase/auth';
import { auth, googleProvider } from './firebase';
import { useOfflineQueueStore } from '../store/useOfflineQueueStore';
import { useConfirmStore } from '../store/useConfirmStore';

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

/**
 * 사용자가 직접 누르는 로그아웃. 로그아웃했으면 true, 취소했으면 false.
 *
 * 아직 안 보낸 실적 임시저장(이용자 이름·메모)이 있으면 먼저 묻고, 로그아웃을 고르면
 * 이 브라우저에서 지운다 — 복지관 공용 PC에서 다음 사람에게 남지 않게 한다.
 * 세션 만료·401 같은 자동 로그아웃은 auth.signOut()을 직접 불러 이 확인을 거치지 않으므로
 * 임시저장이 보존된다(같은 사람이 다시 로그인하면 복원).
 */
export const logout = async (): Promise<boolean> => {
    const { queue, ownerUid, discardFor } = useOfflineQueueStore.getState();
    let discardUid: string | null = null;
    if (queue.length > 0) {
        const answer = await useConfirmStore.getState().confirm({
            title: '보내지 않은 실적이 있습니다',
            message: `인터넷이 끊겨 이 브라우저에만 보관된 실적 ${queue.length}건이 아직 서버로 가지 않았습니다.\n로그아웃하면 이 브라우저에서 지워집니다. 먼저 인터넷에 연결해 보내는 것을 권합니다.`,
            confirmText: '지우고 로그아웃',
            cancelText: '취소',
            confirmColor: 'danger',
        });
        if (answer !== true) return false;
        discardUid = ownerUid;
    }
    try {
        await signOut(auth);
        // 로그아웃이 성공한 뒤에 지운다 — 실패하면 로그인도 임시저장도 그대로 남는다.
        // signOut 도중 인증 리스너가 ownerUid를 비울 수 있으므로 미리 잡아 둔 uid로 지운다.
        if (discardUid) discardFor(discardUid);
        return true;
    } catch (error) {
        console.error('로그아웃 실패:', error);
        throw error;
    }
};
