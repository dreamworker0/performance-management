import React, { useState, Suspense, startTransition } from 'react';
import { Routes, Route, NavLink, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { lazyWithRetry } from '../../lib/lazyWithRetry';
import { useAuth } from '../../hooks/useAuth';
import { logout } from '../../lib/auth';
import { SA_TEST_ROLE_KEY } from '../../App';
import { resolveEffectiveRole } from '../../lib/saTestMode';
import NotificationBell from '../common/NotificationBell';
import SaTestModeBanner from '../common/SaTestModeBanner';
import ErrorBoundary from '../common/ErrorBoundary';
import AdminNotice from './AdminNotice';
import AdminAccessDenied from './AdminAccessDenied';
import { useTheme } from '../../hooks/useTheme';
import useBackButton from '../../hooks/useBackButton';
import useAdminBadges from '../../hooks/useAdminBadges';
import { confirmLeaveUnsaved, useUnsavedBackGuard } from '../../hooks/useUnsavedGuard';
import type { AdminPageKey } from '../../types/user';
import {
    DashboardIcon, UsersGroupIcon, UserCircleIcon, BuildingIcon,
    GlobeIcon, PencilIcon, ClipboardCheckIcon, ChartBarIcon,
    MenuIcon, CreditCardIcon, CogIcon, MoonIcon, SunIcon,
    LogoutIcon, ArrowsRightLeftIcon, UserIcon, CloseIcon,
} from '../icons';

const SIDEBAR_COLLAPSED_KEY = 'admin-sidebar-collapsed';
/** 메뉴 아래 "Ctrl+클릭하면 새 탭" 안내를 닫았는지 (브라우저별로 기억) */
const NEWTAB_TIP_DISMISSED_KEY = 'admin-newtab-tip-dismissed';

const RecordsDashboard = lazyWithRetry(() => import('./RecordsDashboard'));
const EmployeeManager = lazyWithRetry(() => import('./EmployeeManager'));
const Settings = lazyWithRetry(() => import('./Settings'));
const AuditLogPage = lazyWithRetry(() => import('./AuditLogPage'));
const MasterDataManager = lazyWithRetry(() => import('./MasterDataManager'));
const ClientManager = lazyWithRetry(() => import('./ClientManager'));
const ClientDetailPage = lazyWithRetry(() => import('./ClientDetailPage'));
const CategoryTreeManager = lazyWithRetry(() => import('./CategoryTreeManager'));
const PartnerManager = lazyWithRetry(() => import('./PartnerManager'));
const RecordEntryPage = lazyWithRetry(() => import('./RecordEntryPage'));
const EnrollmentManager = lazyWithRetry(() => import('./EnrollmentManager'));
const StatisticsDashboard = lazyWithRetry(() => import('./StatisticsDashboard'));
const PaymentHistoryPage = lazyWithRetry(() => import('./PaymentHistoryPage'));
const PaymentPage = lazyWithRetry(() => import('./PaymentPage'));
const PersonalSettings = lazyWithRetry(() => import('./PersonalSettings'));


interface NavItemProps {
    to: string;
    icon: React.ReactNode;
    label: string;
    badge?: number | null;
    collapsed?: boolean;
    onClick?: (e: React.MouseEvent<HTMLAnchorElement>, to: string) => void;
}

function NavItem({ to, icon, label, badge, collapsed, onClick }: NavItemProps) {
    return (
        <NavLink
            to={to}
            onClick={(e) => onClick?.(e, to)}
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

export default function AdminLayout() {
    const { user, userData, isSuperAdmin, getPagePermission } = useAuth();
    const [sidebarOpen, setSidebarOpen] = useState(false);
    // 데스크톱에서 사이드바를 아이콘만 남기고 접기 (localStorage로 유지)
    const [collapsed, setCollapsed] = useState(() => {
        if (typeof window === 'undefined') return false;
        return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true';
    });
    const [newTabTipDismissed, setNewTabTipDismissed] = useState(() => {
        if (typeof window === 'undefined') return true;
        return localStorage.getItem(NEWTAB_TIP_DISMISSED_KEY) === 'true';
    });
    const dismissNewTabTip = () => {
        localStorage.setItem(NEWTAB_TIP_DISMISSED_KEY, 'true');
        setNewTabTipDismissed(true);
    };
    const toggleCollapsed = () => {
        setCollapsed((prev) => {
            const next = !prev;
            localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next));
            return next;
        });
    };
    const navigate = useNavigate();
    const location = useLocation();
    const { isDark, toggleTheme } = useTheme();
    useBackButton();
    // 뒤로가기로 입력 중인 화면을 떠나려 할 때 묻는다. 레이아웃에서 한 번만 부른다.
    useUnsavedBackGuard();

    const { employeeCount } = useAdminBadges(); // 사이드바 배지 카운트

    // 메뉴 이동은 전부 여기를 지난다 — 입력 중인 내용이 있으면 옮기기 전에 묻는다.
    // 사이드바는 먼저 닫는다. "계속 입력"을 골랐을 때 가려져 있던 폼으로 바로 돌아간다.
    const handleNavClick = (e: React.MouseEvent<HTMLAnchorElement>, to: string) => {
        // Ctrl·Cmd·Shift+클릭은 브라우저에 맡긴다 — 새 탭(창)으로 열어 화면 여러 개를 나란히 본다.
        // 새 탭은 따로 뜨는 화면이라 지금 화면의 입력 내용은 그대로 남으므로 물을 것이 없다.
        if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
        if (location.pathname === to) {
            e.preventDefault();
            return;
        }
        e.preventDefault();
        setSidebarOpen(false); // 모바일에서 클릭 시 닫기
        void confirmLeaveUnsaved().then((ok) => {
            if (!ok) return;
            startTransition(() => {
                navigate(to);
            });
        });
    };

    const menuItems = [
        {
            to: '/admin/dashboard',
            label: '실적 현황판',
            icon: <DashboardIcon className="w-5 h-5" />,
        },
        {
            to: '/admin/employees',
            label: '직원 관리',
            icon: <UsersGroupIcon className="w-5 h-5" />,
            badge: employeeCount,
        },
        {
            to: '/admin/clients',
            label: '이용자 관리',
            icon: <UserCircleIcon className="w-5 h-5" />,
        },
        {
            to: '/admin/partners',
            label: '단체 관리',
            icon: <BuildingIcon className="w-5 h-5" />,
        },
        {
            to: '/admin/categories',
            label: '사업 관리',
            icon: <GlobeIcon className="w-5 h-5" />,
        },
        {
            to: '/admin/records',
            label: '실적 입력',
            icon: <PencilIcon className="w-5 h-5" />,
        },
        {
            to: '/admin/enrollments',
            label: '출석부 관리',
            icon: <ClipboardCheckIcon className="w-5 h-5" />,
        },
        {
            to: '/admin/progress',
            label: '통계',
            icon: <ChartBarIcon className="w-5 h-5" />,
        },
        {
            to: '/admin/master',
            label: '마스터 데이터',
            icon: <MenuIcon className="w-5 h-5" />,
        },
        {
            to: '/admin/payment',
            label: '결제 관리',
            icon: <CreditCardIcon className="w-5 h-5" />,
        },
        {
            to: '/admin/me',
            label: '개인 설정',
            icon: <UserIcon className="w-5 h-5" />,
        },
        {
            to: '/admin/audit',
            label: '감사 로그',
            icon: <ClipboardCheckIcon className="w-5 h-5" />,
        },
        {
            to: '/admin/settings',
            label: '기관 설정',
            icon: <CogIcon className="w-5 h-5" />,
        },
    ];

    // 메뉴·라우트는 유효 역할로 고른다 — 체험 중에는 userData.role이 'superAdmin'이라
    // 팀장으로 체험해도 결제 관리·감사 로그가 보였다(서버는 팀장으로 보고 막는다).
    const role = resolveEffectiveRole(userData?.role, isSuperAdmin);
    // 결제 관리는 관리자(+슈퍼관리자) 전용. 팀장은 그 외 전체 메뉴를 본다.
    const isAdmin = !userData || role === 'admin' || role === 'superAdmin';
    // 전체 권한(관리자/팀장/슈퍼관리자)은 메뉴 전체 노출, 그 외(직원/강사/영양사)는 권한 필터.
    const isFullAccess = isAdmin || role === 'teamLeader';
    const visibleMenuItems = (isFullAccess
        ? menuItems
        : menuItems.filter(item => {
            if (item.to === '/admin/me') return true; // 개인 설정은 모든 역할 접근
            const key = item.to.replace('/admin/', '') as AdminPageKey;
            return getPagePermission(key) !== 'none';
        })
    ).filter(item => item.to !== '/admin/payment' || isAdmin)
        // 감사 로그는 고위험 행위의 기록이라 기관 관리자만 본다(서버도 requireAdmin).
        .filter(item => item.to !== '/admin/audit' || isAdmin);

    // 라우트도 메뉴와 같은 목록으로 막는다. 예전에는 메뉴에서만 숨겨서, 직원이 주소를 직접
    // 입력하면 이용자·단체·사업 관리가 열렸다. 기준을 따로 두면 다시 어긋나므로 한 목록만 본다.
    const homePath = visibleMenuItems[0]?.to ?? '/admin/me';
    const guard = (menuPath: string, page: React.ReactElement) =>
        visibleMenuItems.some(item => item.to === menuPath)
            ? page
            : <AdminAccessDenied homePath={homePath} />;
    return (
        <div className="h-dvh overflow-hidden bg-surface-50 dark:bg-surface-950 flex">
            {/* 모바일 오버레이 */}
            {sidebarOpen && (
                <div className="fixed inset-0 bg-black/30 z-40 lg:hidden" onClick={() => setSidebarOpen(false)} />
            )}

            {/* 사이드바 */}
            <aside className={`
        fixed lg:sticky lg:top-0 inset-y-0 left-0 z-50
        w-64 h-dvh bg-white dark:bg-surface-900 border-r border-surface-100 dark:border-surface-700
         transition-[transform,width] duration-300 ease-out
        ${sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}
        ${collapsed ? 'lg:w-20' : 'lg:w-64'}
        flex flex-col
      `}>
                <div className="p-4 border-b border-surface-100 dark:border-surface-700" role="banner">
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
                        <div className={`min-w-0 ${collapsed ? 'lg:hidden' : ''}`}>
                            <p className="font-semibold text-surface-900 dark:text-surface-100 text-sm truncate">실적관리 프로그램</p>
                            <p className="text-xs text-surface-400 truncate">{user?.displayName || user?.email}</p>
                        </div>
                    </div>
                </div>

                <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="관리자 메뉴">
                    {visibleMenuItems.map((item) => (
                        <NavItem key={item.to} {...item} collapsed={collapsed} onClick={handleNavClick} />
                    ))}
                </nav>

                {/* 새 탭 안내 — 마우스·키보드가 있는 넓은 화면에서만. 접힌 메뉴에는 자리가 없다 */}
                {!newTabTipDismissed && !collapsed && (
                    <div className="hidden lg:flex items-start gap-1.5 mx-3 mb-2 px-3 py-2 rounded-xl bg-surface-50 dark:bg-surface-800/60 text-xs text-surface-500 dark:text-surface-400">
                        <span className="flex-1 leading-relaxed">💡 메뉴를 <b className="font-semibold text-surface-700 dark:text-surface-300">Ctrl+클릭</b>하면 새 탭으로 열려 화면 여러 개를 나란히 볼 수 있어요.</span>
                        <button
                            type="button"
                            onClick={dismissNewTabTip}
                            aria-label="새 탭 안내 닫기"
                            title="닫기"
                            className="shrink-0 -m-1 p-1 rounded-lg text-surface-400 hover:text-surface-600 dark:hover:text-surface-200"
                        >
                            <CloseIcon className="w-3.5 h-3.5" />
                        </button>
                    </div>
                )}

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
                    <button onClick={() => { void confirmLeaveUnsaved().then((ok) => { if (ok) logout(); }); }} title={collapsed ? '로그아웃' : undefined} className={`sidebar-link w-full text-red-500 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 hover:text-red-600 dark:hover:text-red-300 ${collapsed ? 'lg:justify-center' : ''}`}>
                        <LogoutIcon className="w-5 h-5" />
                        <span className={collapsed ? 'lg:hidden' : ''}>로그아웃</span>
                    </button>
                </div>
            </aside>

            {/* 메인 콘텐츠 */}
            <main className="flex-1 flex flex-col min-w-0" role="main">
                <header className="sticky top-0 z-30 bg-white/80 dark:bg-surface-900/80 backdrop-blur-md border-b border-surface-100 dark:border-surface-700 safe-top">
                    <SaTestModeBanner />
                    <div className="px-4 lg:px-6 h-14 flex items-center justify-between">
                        <button onClick={() => setSidebarOpen(true)} className="btn-icon lg:hidden" aria-label="메뉴 열기">
                            <MenuIcon className="w-5 h-5" />
                        </button>
                        <div className="flex-1" />
                        <div className="flex items-center gap-2">
                            {isSuperAdmin && (
                                <button
                                    onClick={() => {
                                        startTransition(() => {
                                            localStorage.removeItem(SA_TEST_ROLE_KEY);
                                            window.location.href = '/super-admin';
                                        });
                                    }}
                                    className="flex items-center gap-1 text-xs bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 hover:bg-amber-100 dark:hover:bg-amber-900/50 px-2.5 py-1 rounded-lg transition-colors font-medium"
                                    title="슈퍼관리자 화면으로 복귀"
                                >
                                    ⚡ 슈퍼관리자
                                </button>
                            )}
                            <button
                                onClick={() => {
                                    if (isSuperAdmin) {
                                        localStorage.setItem(SA_TEST_ROLE_KEY, 'employee');
                                        startTransition(() => {
                                            window.location.href = '/employee';
                                        });
                                    } else {
                                        void confirmLeaveUnsaved().then((ok) => {
                                            if (!ok) return;
                                            startTransition(() => {
                                                navigate('/employee');
                                            });
                                        });
                                    }
                                }}
                                className="btn-icon text-surface-500 dark:text-surface-400 hover:text-primary-600 dark:hover:text-primary-400"
                                title="모바일 화면으로 전환"
                            >
                                <ArrowsRightLeftIcon className="w-5 h-5" />
                            </button>

                            <AdminNotice />
                            <NotificationBell />
                        </div>
                    </div>
                </header>

                <div className="flex-1 p-4 lg:p-6 overflow-y-auto">
                    {/* 라우트 단위 에러 격리 — 한 페이지 크래시가 전체 앱을 대체하지 않도록.
                        resetKey로 다른 메뉴 이동 시 에러 자동 해제(사이드바·헤더 유지). */}
                    <ErrorBoundary inline resetKey={location.pathname}>
                    <Suspense fallback={<div className="flex items-center justify-center py-20"><div className="w-8 h-8 spinner" /></div>}>
                        <Routes>
                            {/* 모든 화면은 guard를 거친다 — 새 라우트를 더할 때도 메뉴 경로와 함께 감싼다 */}
                            <Route path="dashboard" element={guard('/admin/dashboard', <RecordsDashboard canOpenRecords={visibleMenuItems.some(item => item.to === '/admin/records')} />)} />
                            <Route path="employees" element={guard('/admin/employees', <EmployeeManager />)} />
                            <Route path="categories" element={guard('/admin/categories', <CategoryTreeManager />)} />
                            <Route path="progress" element={guard('/admin/progress', <StatisticsDashboard />)} />
                            <Route path="master" element={guard('/admin/master', <MasterDataManager />)} />
                            <Route path="clients" element={guard('/admin/clients', <ClientManager />)} />
                            <Route path="clients/:id" element={guard('/admin/clients', <ClientDetailPage />)} />
                            <Route path="partners" element={guard('/admin/partners', <PartnerManager />)} />
                            <Route path="records" element={guard('/admin/records', <RecordEntryPage />)} />
                            <Route path="enrollments" element={guard('/admin/enrollments', <EnrollmentManager />)} />
                            <Route path="settings" element={guard('/admin/settings', <Settings />)} />
                            <Route path="me" element={guard('/admin/me', <PersonalSettings />)} />
                            <Route path="audit" element={guard('/admin/audit', <AuditLogPage />)} />
                            <Route path="payment" element={guard('/admin/payment', <PaymentHistoryPage />)} />
                            <Route path="payment/checkout" element={guard('/admin/payment', <PaymentPage />)} />
                            <Route path="" element={<Navigate to={homePath} replace />} />
                        </Routes>
                    </Suspense>
                    </ErrorBoundary>
                </div>
            </main>
        </div>
    );
}
