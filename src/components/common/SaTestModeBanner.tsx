import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { SA_TEST_ROLE_KEY } from '../../App';
import { getMyOrganization } from '../../lib/api/organizations';
import { exitSaTestMode, saTestRoleLabel } from '../../lib/saTestMode';

/**
 * 슈퍼관리자 체험 모드 중임을 알리는 띠 — 관리자·직원 레이아웃의 상단 바 맨 위에 붙는다.
 * "체험 모드 · {기관명} · {역할} · 조회 전용 [나가기]"
 *
 * 상단 바(sticky) 안에 들어가므로 스크롤해도 함께 고정되고, safe-area 여백은 상단 바가 이미 준다.
 * 기관명은 체험 중 서버가 돌려주는 현재 기관(데모 기관)이다. 아직 못 받았거나
 * 데모 기관이 설정되지 않아(503) 못 받으면 기관명만 빼고 띄운다 — [나가기]는 언제나 남는다.
 */
export default function SaTestModeBanner() {
    const { isSuperAdmin } = useAuth();
    const testRole = useMemo(() => (isSuperAdmin ? localStorage.getItem(SA_TEST_ROLE_KEY) : null), [isSuperAdmin]);
    const [orgName, setOrgName] = useState('');

    useEffect(() => {
        if (!testRole) return;
        let cancelled = false;
        getMyOrganization()
            .then((org) => { if (!cancelled) setOrgName(org.name); })
            .catch(() => { /* 503 등 — 기관명 없이 띄운다 */ });
        return () => { cancelled = true; };
    }, [testRole]);

    if (!testRole) return null;

    const parts = ['체험 모드', orgName, saTestRoleLabel(testRole), '조회 전용'].filter(Boolean);

    return (
        <div
            role="region"
            aria-label="체험 모드 안내"
            className="flex items-center gap-2 pl-4 pr-2 lg:pl-6 lg:pr-4 bg-amber-50 dark:bg-amber-900/30 text-amber-800 dark:text-amber-200 border-b border-amber-200 dark:border-amber-800/50"
        >
            <p className="flex-1 min-w-0 truncate text-xs sm:text-sm font-medium" data-testid="sa-test-banner-text">
                {parts.join(' · ')}
            </p>
            <button
                type="button"
                onClick={exitSaTestMode}
                className="shrink-0 min-h-12 px-3 text-xs sm:text-sm font-semibold rounded-lg text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
            >
                나가기
            </button>
        </div>
    );
}
