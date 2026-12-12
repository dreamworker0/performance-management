import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { SA_TEST_ROLE_KEY } from '../../App';

// 슈퍼관리자 체험 모드에서 레이아웃이 고른 역할의 화면을 그리는지.
// 체험 중에도 useAuth의 userData.role은 'superAdmin'이다(/api/users/me는 서버가 역할을 바꾸지 않는다).
// 그래서 강사로 들어가도 직원 탭이 나오고, 팀장으로 들어가도 결제·감사 로그 메뉴가 보였다.

const mockAuth = {
    user: { uid: 'sa-1', email: 'sa@test.kr', displayName: '슈퍼관리자' },
    userData: { role: 'superAdmin', organizationId: null } as { role: string; organizationId: string | null },
    isSuperAdmin: true,
    getPagePermission: () => 'write',
    getMobilePagePermission: () => 'show',
};
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => mockAuth }));

vi.mock('../../lib/api/organizations', () => ({
    getMyOrganization: () => Promise.resolve({ name: '데모 사회복지관' }),
}));
vi.mock('../../hooks/useTheme', () => ({ useTheme: () => ({ isDark: false, toggleTheme: vi.fn() }) }));
vi.mock('../../hooks/useAdminBadges', () => ({ default: () => ({ employeeCount: 0 }) }));
vi.mock('../../hooks/useBackButton', () => ({ default: () => { } }));
vi.mock('../../components/common/NotificationBell', () => ({ default: () => null }));
vi.mock('../../components/common/IOSInstallPrompt', () => ({ default: () => null }));
vi.mock('../../components/admin/AdminNotice', () => ({ default: () => null }));
// 라우트 본문은 관심 밖이다 — 탭·메뉴만 본다.
vi.mock('../../lib/lazyWithRetry', () => ({
    lazyWithRetry: () => () => null,
}));

import EmployeeLayout from '../../components/employee/EmployeeLayout';
import AdminLayout from '../../components/admin/AdminLayout';
import { resolveEffectiveRole } from '../../lib/saTestMode';

function tabLabels(): string[] {
    const nav = screen.getByRole('navigation', { name: '직원 메뉴' });
    return within(nav).queryAllByRole('link').map((el) => el.textContent ?? '').filter(Boolean);
}

function renderEmployee() {
    render(
        <MemoryRouter initialEntries={['/employee']}>
            {/* App.tsx처럼 부모 라우트 아래에 둔다 — 없으면 레이아웃의 상대 Navigate가 끝없이 돈다 */}
            <Routes><Route path="/employee/*" element={<EmployeeLayout />} /></Routes>
        </MemoryRouter>,
    );
}

function renderAdmin() {
    render(
        <MemoryRouter initialEntries={['/admin/dashboard']}>
            <Routes><Route path="/admin/*" element={<AdminLayout />} /></Routes>
        </MemoryRouter>,
    );
}

beforeEach(() => {
    localStorage.clear();
    mockAuth.isSuperAdmin = true;
    mockAuth.userData = { role: 'superAdmin', organizationId: null };
});

describe('resolveEffectiveRole — 화면 분기에 쓰는 역할', () => {
    it('슈퍼관리자가 체험 중이면 고른 역할을 돌려준다', () => {
        localStorage.setItem(SA_TEST_ROLE_KEY, 'instructor');
        expect(resolveEffectiveRole('superAdmin', true)).toBe('instructor');
    });

    it('체험 중이 아니면 실제 역할 그대로다', () => {
        expect(resolveEffectiveRole('superAdmin', true)).toBe('superAdmin');
        expect(resolveEffectiveRole('teamLeader', false)).toBe('teamLeader');
    });

    it('슈퍼관리자가 아니면 키가 남아 있어도 무시한다', () => {
        localStorage.setItem(SA_TEST_ROLE_KEY, 'admin');
        expect(resolveEffectiveRole('employee', false)).toBe('employee');
    });

    it('다섯 역할 밖의 값은 체험으로 치지 않는다', () => {
        localStorage.setItem(SA_TEST_ROLE_KEY, 'superAdmin');
        expect(resolveEffectiveRole('superAdmin', true)).toBe('superAdmin');
        localStorage.setItem(SA_TEST_ROLE_KEY, 'hacker');
        expect(resolveEffectiveRole('superAdmin', true)).toBe('superAdmin');
    });
});

describe('EmployeeLayout — 체험 역할에 맞는 하단 탭', () => {
    it('강사로 체험하면 강사 탭(출석 체크·월별 현황·더보기)이 나온다', () => {
        localStorage.setItem(SA_TEST_ROLE_KEY, 'instructor');
        renderEmployee();
        expect(tabLabels()).toEqual(['출석 체크', '월별 현황', '더보기']);
    });

    it('영양사로 체험하면 영양사 탭(일지 목록·일지 작성·더보기)이 나온다', () => {
        localStorage.setItem(SA_TEST_ROLE_KEY, 'nutritionist');
        renderEmployee();
        expect(tabLabels()).toEqual(['일지 목록', '일지 작성', '더보기']);
    });

    it('직원으로 체험하면 직원 탭이 나온다', () => {
        localStorage.setItem(SA_TEST_ROLE_KEY, 'employee');
        renderEmployee();
        expect(tabLabels()).toEqual(['오늘 현황', '내 실적', '이용자', '내 통계', '더보기']);
    });

    it('실제 강사는 체험과 상관없이 강사 탭이다', () => {
        mockAuth.isSuperAdmin = false;
        mockAuth.userData = { role: 'instructor', organizationId: 'org-1' };
        renderEmployee();
        expect(tabLabels()).toEqual(['출석 체크', '월별 현황', '더보기']);
    });
});

describe('AdminLayout — 체험 역할에 맞는 메뉴', () => {
    it('팀장으로 체험하면 결제 관리·감사 로그가 보이지 않는다(팀장은 관리자 전용 메뉴를 못 본다)', () => {
        localStorage.setItem(SA_TEST_ROLE_KEY, 'teamLeader');
        renderAdmin();
        expect(screen.queryByRole('link', { name: /결제 관리/ })).not.toBeInTheDocument();
        expect(screen.queryByRole('link', { name: /감사 로그/ })).not.toBeInTheDocument();
        // 팀장이 보는 나머지 메뉴는 그대로다.
        expect(screen.getByRole('link', { name: /기관 설정/ })).toBeInTheDocument();
    });

    it('관리자로 체험하면 결제 관리·감사 로그가 보인다', () => {
        localStorage.setItem(SA_TEST_ROLE_KEY, 'admin');
        renderAdmin();
        expect(screen.getByRole('link', { name: /결제 관리/ })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /감사 로그/ })).toBeInTheDocument();
    });
});
