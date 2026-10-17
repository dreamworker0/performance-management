import { useState, useEffect, Suspense, type ReactNode } from 'react';
import { Routes, Route, NavLink, Navigate, useLocation } from 'react-router-dom';
import ErrorBoundary from '../common/ErrorBoundary';
import { useAuth } from '../../hooks/useAuth';
import { logout } from '../../lib/auth';
import { getOrganizations } from '../../lib/api/organizations';
import { getUnreadFeedbacksCount } from '../../lib/api/feedback';
import { getSuperAdminsCount } from '../../lib/api/superAdmins';
import { SA_TEST_ROLE_KEY } from '../../App';
import { useTheme } from '../../hooks/useTheme';
import {
    CogIcon, BuildingIcon, UserIcon, ChartBarIcon,
    MenuIcon, MoonIcon, SunIcon, LogoutIcon, DocumentTextIcon,
    ChatIcon, ServerIcon,
} from '../icons';

import { lazyWithRetry } from '../../lib/lazyWithRetry';

const SIDEBAR_COLLAPSED_KEY = 'super-admin-sidebar-collapsed';

const OrgApplicationList = lazyWithRetry(() => import('./OrgApplicationList'));
const OrgManagement = lazyWithRetry(() => import('./OrgManagement'));
const FeedbackManagement = lazyWithRetry(() => import('./FeedbackManagement'));
const SuperAdminManager = lazyWithRetry(() => import('./SuperAdminManager'));
const OperationsDashboard = lazyWithRetry(() => import('./OperationsDashboard'));
const ApiHealthPage = lazyWithRetry(() => import('./ApiHealthPage'));

interface NavItemProps {
    to: string;
    icon: ReactNode;
    label: string;
    badge?: number | null;
    collapsed?: boolean;
}

function NavItem({ to, icon, label, badge, collapsed }: NavItemProps) {
    return (
        <NavLink
            to={to}
            title={collapsed ? label : undefined}
            className={({ isActive }) =>
                `sidebar-link ${isActive ? 'sidebar-link-active' : ''} ${collapsed ? 'lg:justify-center' : ''}`
            }
        >
            {icon}
            <span className={collapsed ? 'lg:hidden' : ''}>{label}</span>
            {badge != null && (
                <span className={`ml-auto inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 text-xs font-semibold rounded-full ${collapsed ? 'lg:hidden' : ''} ${badge > 0 ? 'bg-primary-100 text-primary-700 dark:bg-primary-900/40 dark:text-primary-300' : 'bg-surface-100 text-surface-400 dark:bg-surface-800 dark:text-surface-500'}`}>
                    {badge}
                </span>
            )}
        </NavLink>
    );
}

export default function SuperAdminLayout() {
    const { user, userData } = useAuth();
    const location = useLocation();
    const [sidebarOpen, setSidebarOpen] = useState(false);
    // 데스크톱에서 사이드바를 아이콘만 남기고 접기 (localStorage로 유지)
    const [collapsed, setCollapsed] = useState(() => {
        if (typeof window === 'undefined') return false;
        return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true';
    });
    const toggleCollapsed = () => {
        setCollapsed((prev) => {
            const next = !prev;
            localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next));
            return next;
        });
    };
    const [pendingCount, setPendingCount] = useState(0);
    const [approvedOrgCount, setApprovedOrgCount] = useState(0);
    const [activeOrgCount, setActiveOrgCount] = useState(0);
    const [feedbackCount, setFeedbackCount] = useState(0);
    const [adminCount, setAdminCount] = useState(0);
    const { isDark, toggleTheme } = useTheme();

    // 사이드바 배지 카운트 단발성 조회 (비용 절감)
    useEffect(() => {
        let isMounted = true;
        const fetchCounts = async () => {
            if (!user || userData?.role !== 'superAdmin') return; // Auth/AppCheck 검증 안된 상태 쿼리 차단

            try {
                // 기관 정본은 PG — 한 번의 조회로 상태별 카운트·멤버 수를 함께 계산 (2026-07-06 이관)
                const [orgs, unreadFeedbackCount] = await Promise.all([
                    getOrganizations(),
                    getUnreadFeedbacksCount()
                ]);

                if (!isMounted) return;

                const approved = orgs.filter(o => (o.status ?? 'approved') === 'approved');
                setPendingCount(orgs.filter(o => o.status === 'pending').length);
                setApprovedOrgCount(approved.length);
                setFeedbackCount(unreadFeedbackCount);
                setActiveOrgCount(approved.filter(o => (o._count?.users ?? 0) > 0).length);
            } catch(e) {
                const err = e as { code?: string; message?: string };
                if (err?.code === 'permission-denied' || err?.message?.includes('Missing or insufficient permissions')) {
                    // AppCheck 실패 또는 권한 없음 에러는 의도된 방어이므로 에러 노이즈 억제
                    console.warn("SuperAdmin 뱃지 카운트 조회 억제됨 (권한 부족)");
                } else {
                    console.error("SuperAdmin 뱃지 카운트 조회 에러:", e);
                }
            }
        };

        fetchCounts();

        return () => { isMounted = false; };
    }, [user, userData?.role]);

    // 슈퍼관리자 수 조회
    useEffect(() => {
        getSuperAdminsCount().then(count => setAdminCount(count)).catch(() => {});
    }, []);

    return (
        <div className="min-h-dvh bg-surface-50 dark:bg-surface-950 flex">
            {/* 모바일 오버레이 */}
            {sidebarOpen && (
                <div
                    className="fixed inset-0 bg-black/30 z-40 lg:hidden"
                    onClick={() => setSidebarOpen(false)}
                />
            )}

            {/* 사이드바 */}
            <aside className={`
        fixed lg:sticky inset-y-0 left-0 lg:top-0 lg:h-dvh z-50
        w-64 bg-white dark:bg-surface-900 border-r border-surface-100 dark:border-surface-700
         transition-[transform,width] duration-300 ease-out
        ${sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}
        ${collapsed ? 'lg:w-20' : 'lg:w-64'}
        flex flex-col
      `}>
                <div className="p-4 border-b border-surface-100 dark:border-surface-700">
                    <div className={`flex items-center gap-3 ${collapsed ? 'lg:justify-center' : ''}`}>
                        {/* 데스크톱 전용 사이드바 접기·펼치기 (모바일은 헤더 햄버거 사용) */}
                        <button
                            onClick={toggleCollapsed}
                            className="btn-icon shrink-0 hidden lg:inline-flex"
                            aria-label={collapsed ? '메뉴 펼치기' : '메뉴 접기'}
                            title={collapsed ? '메뉴 펼치기' : '메뉴 접기'}
                        >
                            <MenuIcon className="w-5 h-5" />
                        </button>
                        <div className={`w-10 h-10 shrink-0 bg-primary-100 dark:bg-primary-900/40 rounded-xl flex items-center justify-center ${collapsed ? 'lg:hidden' : ''}`}>
                            <CogIcon className="w-5 h-5 text-primary-600" />
                        </div>
                        <div className={collapsed ? 'lg:hidden' : ''}>
                            <p className="font-semibold text-surface-900 dark:text-surface-100 text-sm">시스템 관리자</p>
                            <p className="text-xs text-surface-400">{user?.email}</p>
                        </div>
                    </div>
                </div>

                <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
                    <NavItem
                        to="/super-admin/applications"
                        icon={<DocumentTextIcon className="w-5 h-5" />}
                        label="신청 관리"
                        badge={pendingCount}
                        collapsed={collapsed}
                    />
                    <NavItem
                        to="/super-admin/organizations"
                        icon={<BuildingIcon className="w-5 h-5" />}
                        label="기관 관리"
                        badge={activeOrgCount}
                        collapsed={collapsed}
                    />
                    <NavItem
                        to="/super-admin/dashboard"
                        icon={<ChartBarIcon className="w-5 h-5" />}
                        label="운영 대시보드"
                        badge={approvedOrgCount}
                        collapsed={collapsed}
                    />
                    <NavItem
                        to="/super-admin/feedbacks"
                        icon={<ChatIcon className="w-5 h-5" />}
                        label="의견 관리"
                        badge={feedbackCount}
                        collapsed={collapsed}
                    />
                    <NavItem
                        to="/super-admin/admins"
                        icon={<UserIcon className="w-5 h-5" />}
                        label="관리자 관리"
                        badge={adminCount}
                        collapsed={collapsed}
                    />
                    <NavItem
                        to="/super-admin/api-health"
                        icon={<ServerIcon className="w-5 h-5" />}
                        label="헬스 체크"
                        collapsed={collapsed}
                    />

                </nav>

                <div className="p-3 border-t border-surface-100 dark:border-surface-700 space-y-1">
                    {collapsed ? (
                        <button
                            onClick={toggleTheme}
                            title={isDark ? '다크 모드' : '라이트 모드'}
                            className="sidebar-link w-full lg:justify-center"
                        >
                            {isDark ? (
                                <MoonIcon className="w-5 h-5 text-amber-400" />
                            ) : (
                                <SunIcon className="w-5 h-5 text-amber-500" />
                            )}
                        </button>
                    ) : (
                        <div className="flex items-center justify-between px-3 py-2 rounded-lg">
                            <div className="flex items-center gap-3">
                                {isDark ? (
                                    <MoonIcon className="w-5 h-5 text-amber-400" />
                                ) : (
                                    <SunIcon className="w-5 h-5 text-amber-500" />
                                )}
                                <span className="text-sm text-surface-600 dark:text-surface-300">{isDark ? '다크 모드' : '라이트 모드'}</span>
                            </div>
                            <button
                                onClick={toggleTheme}
                                className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors duration-300 focus:outline-hidden ${isDark ? 'bg-primary-600' : 'bg-surface-200'}`}
                            >
                                <span className={`inline-block h-5 w-5  rounded-full bg-white shadow-md transition-transform duration-300 ${isDark ? 'translate-x-6' : 'translate-x-1'}`} />
                            </button>
                        </div>
                    )}
                    <button onClick={logout} title={collapsed ? '로그아웃' : undefined} className={`sidebar-link w-full text-red-500 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 hover:text-red-600 dark:hover:text-red-300 ${collapsed ? 'lg:justify-center' : ''}`}>
                        <LogoutIcon className="w-5 h-5" />
                        <span className={collapsed ? 'lg:hidden' : ''}>로그아웃</span>
                    </button>
                </div>
            </aside>

            {/* 메인 콘텐츠 */}
            <main className="flex-1 flex flex-col min-w-0">
                {/* 상단 바 */}
                <header className="sticky top-0 z-30 bg-white/80 dark:bg-surface-900/80 backdrop-blur-md border-b border-surface-100 dark:border-surface-700 px-4 lg:px-6 h-14 flex items-center justify-between safe-top">
                    <button
                        onClick={() => setSidebarOpen(true)}
                        className="btn-icon lg:hidden"
                        aria-label="메뉴 열기"
                    >
                        <MenuIcon className="w-5 h-5" />
                    </button>
                    <div className="flex-1" />
                    {/* 테스트 모드 버튼 (전체 화면) */}
                    <div className="flex items-center gap-1.5 mr-2">
                        <button
                            onClick={() => { localStorage.setItem(SA_TEST_ROLE_KEY, 'admin'); window.location.href = '/admin'; }}
                            title="데모 기관을 관리자로 둘러봅니다 (조회 전용)"
                            className="py-1 px-2.5 rounded-lg text-xs font-medium bg-primary-50 text-primary-700 active:bg-primary-100 dark:bg-primary-900/40 dark:text-primary-300 dark:active:bg-primary-900/60"
                        >
                            🏢 관리자
                        </button>
                        <button
                            onClick={() => { localStorage.setItem(SA_TEST_ROLE_KEY, 'employee'); window.location.href = '/employee'; }}
                            title="데모 기관을 직원으로 둘러봅니다 (조회 전용)"
                            className="py-1 px-2.5 rounded-lg text-xs font-medium bg-surface-100 text-surface-700 active:bg-surface-200 dark:bg-surface-700 dark:text-surface-300 dark:active:bg-surface-600"
                        >
                            🙋 직원
                        </button>
                    </div>

                </header>

                {/* 페이지 콘텐츠 */}
                <div className="flex-1 p-4 lg:p-6 overflow-y-auto">
                    {/* 라우트 단위 에러 격리 — AdminLayout과 같은 패턴. 한 페이지 크래시가
                        전체 앱을 백지로 만들지 않고, 다른 메뉴로 이동하면 자동 해제된다. */}
                    <ErrorBoundary inline resetKey={location.pathname}>
                    <Suspense fallback={<div className="flex items-center justify-center py-20"><div className="w-10 h-10 spinner" /></div>}>
                        <Routes>
                            <Route path="dashboard" element={<OperationsDashboard />} />
                            <Route path="applications" element={<OrgApplicationList />} />
                            <Route path="organizations" element={<OrgManagement />} />
                            <Route path="feedbacks" element={<FeedbackManagement />} />
                            <Route path="admins" element={<SuperAdminManager />} />
                            <Route path="api-health" element={<ApiHealthPage />} />
                            <Route path="" element={<Navigate to="dashboard" replace />} />
                        </Routes>
                    </Suspense>
                    </ErrorBoundary>
                </div>
            </main>
        </div>
    );
}
