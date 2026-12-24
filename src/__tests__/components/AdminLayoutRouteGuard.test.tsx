import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { resolveRolePermissions } from '../../types/user';
import type { AdminPageKey, AdminPagePermissions, UserRole } from '../../types/user';

// 메뉴에서 숨긴 관리자 화면이 주소 직접 입력으로 열리던 문제(2026-12-25 의견 A-1).

const mockAuth = {
    user: { uid: 'u-1', email: 'a@b.c', displayName: '사용자' },
    userData: { role: 'employee' as UserRole, organizationId: 'org-1' },
    isSuperAdmin: false,
    override: null as AdminPagePermissions | null,
    getPagePermission: (key: AdminPageKey) =>
        resolveRolePermissions(mockAuth.userData.role, mockAuth.override, null)[key] ?? 'none',
};
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => mockAuth }));
vi.mock('../../hooks/useTheme', () => ({ useTheme: () => ({ isDark: false, toggleTheme: vi.fn() }) }));
vi.mock('../../hooks/useAdminBadges', () => ({ default: () => ({ employeeCount: 0 }) }));
vi.mock('../../hooks/useBackButton', () => ({ default: () => { } }));
vi.mock('../../components/common/NotificationBell', () => ({ default: () => null }));
vi.mock('../../components/admin/AdminNotice', () => ({ default: () => null }));
// 본문은 "열렸다"는 표시만 남긴다.
vi.mock('../../lib/lazyWithRetry', () => ({ lazyWithRetry: () => () => <div>화면 열림</div> }));

import AdminLayout from '../../components/admin/AdminLayout';

function open(path: string) {
    render(
        <MemoryRouter initialEntries={[path]}>
            <Routes><Route path="/admin/*" element={<AdminLayout />} /></Routes>
        </MemoryRouter>,
    );
}
function expectOpened() {
    expect(screen.getByText('화면 열림')).toBeInTheDocument();
    expect(screen.queryByText('접근 권한이 없습니다')).not.toBeInTheDocument();
}
function expectDenied() {
    expect(screen.getByText('접근 권한이 없습니다')).toBeInTheDocument();
    expect(screen.queryByText('화면 열림')).not.toBeInTheDocument();
}

const ALL = [
    'dashboard', 'employees', 'clients', 'clients/c-1', 'partners', 'categories', 'records',
    'enrollments', 'progress', 'master', 'payment', 'payment/checkout', 'me', 'audit', 'settings',
];
const ALLOWED: Record<string, string[]> = {
    admin: ALL,
    teamLeader: ALL.filter((p) => !['payment', 'payment/checkout', 'audit'].includes(p)),
    employee: ['dashboard', 'records', 'me'],
    instructor: ['dashboard', 'records', 'enrollments', 'me'],
    nutritionist: ['dashboard', 'me'],
};

beforeEach(() => {
    localStorage.clear();
    mockAuth.override = null;
    mockAuth.userData = { role: 'employee', organizationId: 'org-1' };
});

describe('AdminLayout — 주소 직접 입력', () => {
    describe.each(Object.keys(ALLOWED))('%s (기본 권한)', (role) => {
        it.each(ALL)('/admin/%s', (path) => {
            mockAuth.userData = { role: role as UserRole, organizationId: 'org-1' };
            open(`/admin/${path}`);
            if (ALLOWED[role]!.includes(path)) expectOpened();
            else expectDenied();
        });
    });

    it('이용자 관리 권한을 받은 직원은 목록과 상세를 모두 연다', () => {
        mockAuth.override = { clients: 'read' };
        open('/admin/clients/c-1');
        expectOpened();
    });

    it('직원 관리는 권한을 줘도 직원에게 열리지 않는다(서버도 막는다)', () => {
        mockAuth.override = { clients: 'write', employees: 'write' };
        open('/admin/employees');
        expectDenied();
    });

    it('돌아가기는 그 사람이 볼 수 있는 첫 화면으로 간다', () => {
        mockAuth.override = { clients: 'read' };
        open('/admin/partners');
        expect(screen.getByRole('link', { name: '내 화면으로 돌아가기' })).toHaveAttribute('href', '/admin/clients');
    });

    it('/admin 은 볼 수 있는 첫 화면을 연다', () => {
        mockAuth.override = { clients: 'read' };
        open('/admin');
        expectOpened();
    });
});
