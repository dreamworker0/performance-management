import { useState, useEffect, Suspense, startTransition, useMemo } from 'react';
import { Routes, Route, NavLink, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { lazyWithRetry } from '../../lib/lazyWithRetry';
import { getMyOrganization } from '../../lib/api/organizations';
import { SA_TEST_ROLE_KEY } from '../../App';
import { resolveEffectiveRole } from '../../lib/saTestMode';
import NotificationBell from '../common/NotificationBell';
import SaTestModeBanner from '../common/SaTestModeBanner';
import AdminNotice from '../admin/AdminNotice';
import IOSInstallPrompt from '../common/IOSInstallPrompt';
import useBackButton from '../../hooks/useBackButton';
import { confirmLeaveUnsaved, useUnsavedBackGuard } from '../../hooks/useUnsavedGuard';
import ErrorBoundary from '../common/ErrorBoundary';
import { useAdminAccess } from '../../hooks/useAdminAccess';
import {
    HomeOutlineIcon, DocumentTextIcon, PencilIcon, ChartBarIcon,
    EllipsisHorizontalIcon, ClipboardDocumentCheckIcon, CalendarIcon,
    HomeIcon, ArrowsRightLeftIcon, UsersGroupIcon,
} from '../icons';

const TodayDashboard = lazyWithRetry(() => import('./TodayDashboard'));
const EmployeeRecordEntryPage = lazyWithRetry(() => import('./EmployeeRecordEntryPage'));
const MyRecords = lazyWithRetry(() => import('./MyRecords'));
const MorePage = lazyWithRetry(() => import('./MorePage'));
const InstructorAttendancePage = lazyWithRetry(() => import('./InstructorAttendancePage'));
const InstructorMonthlyAttendancePage = lazyWithRetry(() => import('./InstructorMonthlyAttendancePage'));
const MyStatsPage = lazyWithRetry(() => import('./MyStatsPage'));
const NutritionistDailyLogPage = lazyWithRetry(() => import('./NutritionistDailyLogPage'));
const NutritionistLogListPage = lazyWithRetry(() => import('./NutritionistLogListPage'));
const ClientLookupPage = lazyWithRetry(() => import('./ClientLookupPage'));
const ClientLookupDetailPage = lazyWithRetry(() => import('./ClientLookupDetailPage'));

export default function EmployeeLayout() {
    const { userData, isSuperAdmin, getMobilePagePermission } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();
    // 탭·라우트는 유효 역할로 고른다 — 체험 중에는 userData.role이 'superAdmin'이라 강사·영양사 탭이 안 나왔다.
    const role = useMemo(() => resolveEffectiveRole(userData?.role, isSuperAdmin), [userData?.role, isSuperAdmin]);

    // 탭 이동은 전부 여기를 지난다 — 입력 중인 내용이 있으면 옮기기 전에 묻는다.
    const goGuarded = (to: string) => {
        void confirmLeaveUnsaved().then((ok) => {
            if (!ok) return;
            startTransition(() => { navigate(to); });
        });
    };

    // 관리자 화면 진입 조건·이동은 더보기의 "관리 메뉴 열기"와 함께 쓴다.
    const { hasAdminAccess, openAdmin } = useAdminAccess();

    // 핸드폰 공통 페이지 표시/숨김 (일반직원 분기에서만 사용)
    const mobileVisible = useMemo(() => ({
        today: getMobilePagePermission('today') === 'show',
        input: getMobilePagePermission('input') === 'show',
        'my-records': getMobilePagePermission('my-records') === 'show',
        stats: getMobilePagePermission('stats') === 'show',
        clients: getMobilePagePermission('clients') === 'show',
    }), [getMobilePagePermission]);
    // 빈 경로·숨김 페이지 진입 시 보낼 첫 노출 페이지 (모두 숨김이면 더보기)
    const firstVisiblePath =
        (['today', 'input', 'my-records', 'stats', 'clients'] as const).find((k) => mobileVisible[k]) ?? 'more';

    const [orgName, setOrgName] = useState('');
    useBackButton();
    // 안드로이드 뒤로가기로 입력 중인 화면을 떠나려 할 때 묻는다. 한 번만 부른다.
    useUnsavedBackGuard();

    useEffect(() => {
        if (!userData?.organizationId) return;
        getMyOrganization()
            .then(org => setOrgName(org.name))
            .catch(() => { });
    }, [userData?.organizationId]);

    return (
        <div className="min-h-dvh bg-surface-50 dark:bg-surface-950 flex flex-col">
            {/* 상단 바 */}
            <header className="sticky top-0 z-30 bg-white/80 dark:bg-surface-900/80 backdrop-blur-md border-b border-surface-100 dark:border-surface-700 safe-top">
                <SaTestModeBanner />
                <div className="px-4 h-14 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                        <div className="w-8 h-8 bg-primary-100 dark:bg-primary-900/40 rounded-lg flex items-center justify-center">
                            <HomeIcon className="w-4 h-4 text-primary-600 animate-pulse" />
                        </div>
                        <span className="font-semibold text-surface-900 dark:text-surface-100 text-sm">{orgName || '실적관리'}</span>
                    </div>
                    <div className="flex items-center gap-2">
                        {isSuperAdmin && (
                            <button
                                onClick={() => { localStorage.removeItem(SA_TEST_ROLE_KEY); window.location.href = '/super-admin'; }}
                                className="flex items-center gap-1 text-xs bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 hover:bg-amber-100 dark:hover:bg-amber-900/50 px-2.5 py-1 rounded-lg transition-colors font-medium"
                                title="슈퍼관리자 화면으로 복귀"
                            >
                                ⚡ 슈퍼관리자
                            </button>
                        )}
                        {hasAdminAccess && (
                            <button
                                onClick={openAdmin}
                                className="btn-icon text-surface-500 dark:text-surface-400 hover:text-primary-600"
                                title="컴퓨터 화면으로 전환"
                            >
                                <ArrowsRightLeftIcon className="w-5 h-5" />
                            </button>
                        )}
                        <AdminNotice />
                        <NotificationBell />
                    </div>
                </div>
            </header>

            {/* iOS Safari 홈 화면 추가 안내 */}
            <IOSInstallPrompt />

            {/* 메인 콘텐츠 */}
            <main className="flex-1 p-4 overflow-y-auto" style={{ paddingBottom: 'calc(5rem + env(safe-area-inset-bottom, 0px))' }}>
                <ErrorBoundary inline resetKey={location.pathname}>
                <Suspense fallback={<div className="flex items-center justify-center py-20"><div className="w-8 h-8 spinner" /></div>}>
                    <Routes>
                        {role === 'instructor' ? (
                            <>
                                <Route path="attendance" element={<InstructorAttendancePage />} />
                                <Route path="attendance-monthly" element={<InstructorMonthlyAttendancePage />} />
                                <Route path="more" element={<MorePage />} />
                                <Route path="" element={<Navigate to="attendance" replace />} />
                                <Route path="*" element={<Navigate to="attendance" replace />} />
                            </>
                        ) : role === 'nutritionist' ? (
                            <>
                                <Route path="meal-logs" element={<NutritionistLogListPage />} />
                                <Route path="meal-log-entry" element={<NutritionistDailyLogPage />} />
                                <Route path="more" element={<MorePage />} />
                                <Route path="" element={<Navigate to="meal-logs" replace />} />
                                <Route path="*" element={<Navigate to="meal-logs" replace />} />
                            </>
                        ) : (
                            <>
                                <Route path="today" element={mobileVisible.today ? <TodayDashboard /> : <Navigate to={firstVisiblePath} replace />} />
                                <Route path="input" element={mobileVisible.input ? <EmployeeRecordEntryPage /> : <Navigate to={firstVisiblePath} replace />} />
                                <Route path="my-records" element={mobileVisible['my-records'] ? <MyRecords /> : <Navigate to={firstVisiblePath} replace />} />
                                <Route path="stats" element={mobileVisible.stats ? <MyStatsPage /> : <Navigate to={firstVisiblePath} replace />} />
                                {/* 이용자 찾기 — 밖에서 전화·문자를 하려고(2026-12). 조회 전용, 서버가 권한을 다시 본다. */}
                                <Route path="clients" element={mobileVisible.clients ? <ClientLookupPage /> : <Navigate to={firstVisiblePath} replace />} />
                                <Route path="clients/:id" element={mobileVisible.clients ? <ClientLookupDetailPage /> : <Navigate to={firstVisiblePath} replace />} />
                                <Route path="more" element={<MorePage />} />
                                <Route path="" element={<Navigate to={firstVisiblePath} replace />} />
                                <Route path="*" element={<Navigate to={firstVisiblePath} replace />} />
                            </>
                        )}
                    </Routes>
                </Suspense>
                </ErrorBoundary>
            </main>

            {/* 하단 탭 바 (모바일 최적화) */}
            <nav className="fixed bottom-0 left-0 right-0 bg-white/85 dark:bg-surface-900/85 backdrop-blur-xl border-t border-surface-200/50 dark:border-surface-700/50 z-30 safe-bottom" aria-label="직원 메뉴">
                {role === 'instructor' ? (
                    // 강사 전용 탭: 출석 체크 | 월별 현황 | 더보기
                    <div className="flex items-center justify-around h-[68px] max-w-lg mx-auto px-4">
                        {([
                            { to: '/employee/attendance', label: '출석 체크', icon: <ClipboardDocumentCheckIcon className="w-6 h-6" /> },
                            { to: '/employee/attendance-monthly', label: '월별 현황', icon: <CalendarIcon className="w-6 h-6" /> },
                            { to: '/employee/more', label: '더보기', icon: <EllipsisHorizontalIcon className="w-6 h-6" /> },
                        ] as { to: string; label: string; icon: React.ReactElement }[]).map((item) => {
                            const handleNavClick = (e: React.MouseEvent<HTMLAnchorElement, MouseEvent>) => {
                                if (e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
                                    e.preventDefault();
                                    goGuarded(item.to);
                                }
                            };
                            return (
                                <NavLink
                                    key={item.to}
                                    to={item.to}
                                    onClick={handleNavClick}
                                    className={({ isActive }) =>
                                        `flex flex-col items-center gap-1 w-20 py-1.5 rounded-xl transition-all duration-200 ${isActive
                                            ? 'text-primary-600 font-bold'
                                            : 'text-surface-400 hover:text-surface-600 hover:bg-surface-100/50 dark:hover:bg-surface-800/50 font-medium'
                                        }`
                                    }
                                >
                                    {({ isActive }) => (
                                        <>
                                            <div className={isActive ? 'scale-110 transition-transform' : 'transition-transform'}>{item.icon}</div>
                                            <span className={`text-[10px] ${isActive ? 'tracking-tight' : ''}`}>{item.label}</span>
                                        </>
                                    )}
                                </NavLink>
                            );
                        })}
                    </div>
                ) : role === 'nutritionist' ? (
                    // 영양사 전용 탭: 일지 목록 | [일지 작성 FAB] | 더보기
                    <div className="flex items-center justify-around h-[68px] max-w-lg mx-auto px-4 relative">
                        {([
                            { to: '/employee/meal-logs', label: '일지 목록', icon: <DocumentTextIcon className="w-6 h-6" /> },
                            { to: '/employee/meal-log-entry', label: '일지 작성', icon: <PencilIcon className="w-6 h-6" /> },
                            { to: '/employee/more', label: '더보기', icon: <EllipsisHorizontalIcon className="w-6 h-6" /> },
                        ] as { to: string; label: string; icon: React.ReactElement }[]).map((item) => {
                            const handleNavClick = (e: React.MouseEvent<HTMLAnchorElement, MouseEvent>) => {
                                if (e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
                                    e.preventDefault();
                                    goGuarded(item.to);
                                }
                            };
                            return (
                                <NavLink
                                    key={item.to}
                                    to={item.to}
                                    onClick={handleNavClick}
                                    className={({ isActive }) =>
                                        `flex flex-col items-center gap-1 w-20 py-1.5 rounded-xl transition-all duration-200 ${isActive
                                            ? 'text-primary-600 font-bold'
                                            : 'text-surface-400 hover:text-surface-600 hover:bg-surface-100/50 dark:hover:bg-surface-800/50 font-medium'
                                        }`
                                    }
                                >
                                    {({ isActive }) => (
                                        <>
                                            <div className={isActive ? 'scale-110 transition-transform' : 'transition-transform'}>{item.icon}</div>
                                            <span className={`text-[10px] ${isActive ? 'tracking-tight' : ''}`}>{item.label}</span>
                                        </>
                                    )}
                                </NavLink>
                            );
                        })}
                    </div>
                ) : (
                    // 직원 탭 — 좌우 그룹 + 중앙 FAB(실적 등록). 숨김 탭이 빠져도 좌우 균형 유지.
                    (() => {
                        const navClick = (e: React.MouseEvent<HTMLAnchorElement, MouseEvent>, to: string) => {
                            if (e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
                                e.preventDefault();
                                goGuarded(to);
                            }
                        };
                        const renderTab = (item: { to: string; label: string; icon: React.ReactElement }) => (
                            <NavLink
                                key={item.to}
                                to={item.to}
                                onClick={(e) => navClick(e, item.to)}
                                className={({ isActive }) =>
                                    `flex flex-col items-center gap-1 flex-1 min-w-0 max-w-16 py-1.5 rounded-xl transition-all duration-200 ${isActive
                                        ? 'text-primary-600 font-bold'
                                        : 'text-surface-400 hover:text-surface-600 hover:bg-surface-100/50 dark:hover:bg-surface-800/50 font-medium'
                                    }`
                                }
                            >
                                {({ isActive }) => (
                                    <>
                                        <div className={isActive ? 'scale-110 transition-transform' : 'transition-transform'}>{item.icon}</div>
                                        <span className={`text-[10px] whitespace-nowrap ${isActive ? 'tracking-tight' : ''}`}>{item.label}</span>
                                    </>
                                )}
                            </NavLink>
                        );
                        // 더보기는 항상 표시, 나머지는 mobileVisible에 따름
                        const leftTabs = [
                            { to: '/employee/today', label: '오늘 현황', icon: <HomeOutlineIcon className="w-6 h-6" />, show: mobileVisible.today },
                            { to: '/employee/my-records', label: '내 실적', icon: <DocumentTextIcon className="w-6 h-6" />, show: mobileVisible['my-records'] },
                        ].filter((t) => t.show);
                        const rightTabs = [
                            { to: '/employee/clients', label: '이용자', icon: <UsersGroupIcon className="w-6 h-6" />, show: mobileVisible.clients },
                            { to: '/employee/stats', label: '내 통계', icon: <ChartBarIcon className="w-6 h-6" />, show: mobileVisible.stats },
                            { to: '/employee/more', label: '더보기', icon: <EllipsisHorizontalIcon className="w-6 h-6" />, show: true },
                        ].filter((t) => t.show);

                        return (
                            // 탭이 다섯 개(이용자 탭 추가)면 375px 폭에서 고정 폭 64px로는 넘친다 — 칸을 나눠 갖게 한다.
                            <div className="flex items-center h-[68px] max-w-lg mx-auto px-2 relative">
                                <div className="flex flex-1 justify-around">{leftTabs.map(renderTab)}</div>
                                {mobileVisible.input && <div className="w-14 shrink-0" aria-hidden="true" />}
                                <div className="flex flex-1 justify-around">{rightTabs.map(renderTab)}</div>
                                {mobileVisible.input && (
                                    <NavLink
                                        to="/employee/input"
                                        onClick={(e) => navClick(e, '/employee/input')}
                                        className={({ isActive }) =>
                                            `absolute left-1/2 -translate-x-1/2 -top-5 flex flex-col items-center justify-center w-14 h-14 rounded-full shadow-lg transition-all duration-300  hover:scale-105 active:scale-95 ${isActive
                                                ? 'bg-primary-600 text-white ring-4 ring-white/50 dark:ring-surface-900/50'
                                                : 'bg-surface-800 text-surface-50 dark:bg-surface-200 dark:text-surface-900 ring-4 ring-surface-50 dark:ring-surface-900 shadow-surface-300/50 dark:shadow-black/50 hover:bg-surface-700 dark:hover:bg-surface-300'
                                            }`
                                        }
                                    >
                                        <div className="scale-110"><PencilIcon className="w-6 h-6" /></div>
                                    </NavLink>
                                )}
                            </div>
                        );
                    })()
                )}
            </nav>
        </div>
    );
}
