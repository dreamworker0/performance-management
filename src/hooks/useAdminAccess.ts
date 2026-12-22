/**
 * 직원 화면에서 관리자 화면(/admin, "컴퓨터 화면")으로 갈 수 있는지와, 가는 방법.
 *
 * 직책 권한으로 이용자 관리·단체 관리 같은 메뉴를 받은 직원도 이 화면으로 들어가야 그 메뉴를 쓴다.
 * 진입로가 상단 헤더의 글자 없는 ⇄ 아이콘 하나뿐이라 찾지 못하는 일이 있어(2026-11-17 문의)
 * 더보기에도 같은 진입로를 둔다. 두 곳이 같은 조건·같은 이동을 쓰도록 여기 한 곳에 둔다.
 *
 * 조건은 AuthGuard가 /admin 진입을 허락하는 기준과 같다 — 관리자·팀장·슈퍼관리자이거나
 * 관리자 메뉴 중 하나라도 'none'이 아닌 권한을 받았을 때. 화면에서 숨기는 것일 뿐이고
 * 실제 차단은 AuthGuard와 서버가 한다.
 */
import { useCallback, useMemo, startTransition } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from './useAuth';
import { confirmLeaveUnsaved } from './useUnsavedGuard';
import { enterSaTestMode } from '../lib/saTestMode';
import { ADMIN_PAGE_KEYS } from '../types/user';

export function useAdminAccess() {
    const { userData, isSuperAdmin, getPagePermission } = useAuth();
    const navigate = useNavigate();

    const hasAdminAccess = useMemo(() => {
        if (!userData) return false;
        if (userData.role === 'admin' || userData.role === 'teamLeader' || isSuperAdmin) return true;
        return ADMIN_PAGE_KEYS.some(key => getPagePermission(key) !== 'none');
    }, [userData, isSuperAdmin, getPagePermission]);

    /**
     * 관리자 화면으로 옮긴다.
     * 슈퍼관리자는 체험 역할을 관리자로 바꿔 전체 리로드하고,
     * 그 밖에는 저장하지 않은 입력이 있으면 먼저 물은 뒤 옮긴다.
     */
    const openAdmin = useCallback(() => {
        if (isSuperAdmin) {
            enterSaTestMode('admin');
            return;
        }
        void confirmLeaveUnsaved().then((ok) => {
            if (!ok) return;
            startTransition(() => { navigate('/admin'); });
        });
    }, [isSuperAdmin, navigate]);

    return { hasAdminAccess, openAdmin };
}
