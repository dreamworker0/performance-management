import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AdminLayout from '../../components/admin/AdminLayout';
import { useUnsavedStore } from '../../hooks/useUnsavedGuard';
import ConfirmModalHost from '../helpers/ConfirmModalHost';

vi.mock('react-hot-toast', () => ({
    default: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}));

/**
 * 이동은 navigate 호출로 확인한다.
 *
 * 처음에는 사이드바 활성 표시(sidebar-link-active)가 옮겨가는 것을 기다렸다. 그 표시는
 * startTransition으로 예약된 이동이 React 스케줄러를 통과한 뒤에야 붙어서, 부하가 걸린
 * CI 러너에서는 waitFor 기본 한도(1초)를 넘겼다(run 35075114944·35079820040에서 깨졌다).
 * 이 테스트가 지켜야 하는 것은 "물어보고, 답에 따라 이동을 하거나 하지 않는다"이지
 * 리액트가 언제 다시 그리는지가 아니다.
 */
const mockNavigate = vi.fn();
vi.mock('react-router-dom', async () => {
    const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
    return { ...actual, useNavigate: () => mockNavigate };
});

vi.mock('../../hooks/useAuth', () => ({
    useAuth: () => ({
        user: { uid: 'u-1', email: 'a@b.c', displayName: '관리자' },
        userData: { role: 'admin', organizationId: 'org-1' },
        isSuperAdmin: false,
        getPagePermission: () => 'edit',
    }),
}));
vi.mock('../../hooks/useTheme', () => ({ useTheme: () => ({ isDark: false, toggleTheme: vi.fn() }) }));
vi.mock('../../hooks/useAdminBadges', () => ({ default: () => ({ employeeCount: 0 }) }));
vi.mock('../../hooks/useBackButton', () => ({ default: () => { } }));
vi.mock('../../components/common/NotificationBell', () => ({ default: () => null }));
vi.mock('../../components/admin/AdminNotice', () => ({ default: () => null }));

/**
 * 라우트 본문은 이 테스트의 관심이 아니다 — 사이드바만 본다.
 *
 * 비워 두지 않으면 이동이 실제 lazy 청크 로딩에 걸린다. startTransition 안의 이동은
 * React가 새 모듈이 로드될 때까지 커밋을 미루므로, 느린 러너에서는 활성 표시가
 * 시간 안에 바뀌지 않는다(CI 35075114944에서 그렇게 깨졌다).
 */
vi.mock('../../lib/lazyWithRetry', () => ({
    lazyWithRetry: () => () => null,
}));

function renderLayout() {
    render(
        <MemoryRouter initialEntries={['/admin/records']}>
            <AdminLayout />
            <ConfirmModalHost />
        </MemoryRouter>,
    );
}

beforeEach(() => {
    vi.clearAllMocks();
    mockNavigate.mockClear();
    useUnsavedStore.setState({ sources: new Map() });
    localStorage.clear();
});

// 여러 화면을 나란히 보려는 요청(2026-12-16): 메뉴를 Ctrl+클릭하면 브라우저 새 탭으로 열려야 한다.
// 예전에는 입력 중 확인 때문에 모든 클릭을 막아 Ctrl+클릭도 같은 탭에서 옮겨 갔다.
describe('AdminLayout — 새 탭으로 열기', () => {
    it.each([
        ['Ctrl', { ctrlKey: true }],
        ['Cmd', { metaKey: true }],
        ['Shift', { shiftKey: true }],
    ])('%s+클릭은 막지 않고 브라우저에 맡긴다', (_name, mods) => {
        renderLayout();
        const link = screen.getByRole('link', { name: /통계/ });
        const notPrevented = fireEvent.click(link, mods);
        expect(notPrevented).toBe(true);
        expect(mockNavigate).not.toHaveBeenCalled();
    });

    it('그냥 클릭은 지금처럼 앱 안에서 옮긴다', async () => {
        renderLayout();
        const notPrevented = fireEvent.click(screen.getByRole('link', { name: /통계/ }));
        expect(notPrevented).toBe(false);
        await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/admin/progress'));
    });

    it('메뉴 아래에 새 탭 안내가 있고, 닫으면 다시 뜨지 않는다', () => {
        renderLayout();
        expect(screen.getByText(/Ctrl\+클릭/)).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: '새 탭 안내 닫기' }));
        expect(screen.queryByText(/Ctrl\+클릭/)).not.toBeInTheDocument();
    });

    it('한 번 닫은 안내는 다음에 열어도 보이지 않는다', () => {
        localStorage.setItem('admin-newtab-tip-dismissed', 'true');
        renderLayout();
        expect(screen.queryByText(/Ctrl\+클릭/)).not.toBeInTheDocument();
    });
});
