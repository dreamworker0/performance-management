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
});

// 실적을 치던 중에 사이드바 메뉴를 누르면 적은 것이 아무 말 없이 사라졌다.
describe('AdminLayout — 입력 중 메뉴 이동', () => {
    it('입력 중인 것이 없으면 그냥 옮긴다', async () => {
        renderLayout();

        fireEvent.click(screen.getByRole('link', { name: /통계/ }));

        // 묻지 않고 곧장 옮긴다.
        await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/admin/progress'));
        expect(screen.queryByText('입력하던 내용이 사라집니다')).not.toBeInTheDocument();
    });

    it('입력 중이면 어디에 적던 것인지 짚어 묻는다', async () => {
        useUnsavedStore.setState({ sources: new Map([['x', '실적 일괄 등록']]) });
        renderLayout();

        fireEvent.click(screen.getByRole('link', { name: /통계/ }));

        expect(await screen.findByText('입력하던 내용이 사라집니다')).toBeInTheDocument();
        expect(screen.getByText(/실적 일괄 등록/)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: '계속 입력' })).toBeInTheDocument();
        // 답하기 전에는 옮기지 않는다.
        expect(mockNavigate).not.toHaveBeenCalled();
    });

    it('"계속 입력"을 고르면 그 화면에 그대로 머문다', async () => {
        useUnsavedStore.setState({ sources: new Map([['x', '실적 일괄 등록']]) });
        renderLayout();

        fireEvent.click(screen.getByRole('link', { name: /통계/ }));
        fireEvent.click(await screen.findByRole('button', { name: '계속 입력' }));

        await waitFor(() =>
            expect(screen.queryByText('입력하던 내용이 사라집니다')).not.toBeInTheDocument(),
        );
        // 이동은 일어나지 않는다 — 적던 화면에 그대로 머문다.
        expect(mockNavigate).not.toHaveBeenCalled();
    });

    it('"옮기기"를 고르면 그때 옮긴다', async () => {
        useUnsavedStore.setState({ sources: new Map([['x', '실적 일괄 등록']]) });
        renderLayout();

        fireEvent.click(screen.getByRole('link', { name: /통계/ }));
        fireEvent.click(await screen.findByRole('button', { name: '옮기기' }));

        await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/admin/progress'));
    });
});
