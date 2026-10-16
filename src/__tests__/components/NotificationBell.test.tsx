import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, fireEvent, waitFor } from '@testing-library/react';

/**
 * 알림 종 — 2026-10-16 Firestore 실시간 구독(onSnapshot)을 PG API 폴링으로 바꿨다(Firestore 종결 A4).
 * 화면이 보이는 동안만, 처음·탭 복귀 때 한 번 그리고 5분마다 미읽음을 묻는다.
 */
// 실제 useAuth 처럼 같은 user 객체를 돌려준다 — 렌더마다 새 객체면 폴링 effect 가 매번 다시 돈다
const auth = vi.hoisted(() => ({ user: { uid: 'u1' } }));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => auth }));

const api = vi.hoisted(() => ({
    getUnreadNotifications: vi.fn(),
    getNotifications: vi.fn(),
    markNotificationRead: vi.fn(),
    markAllNotificationsRead: vi.fn(),
    deleteNotification: vi.fn(),
}));
vi.mock('../../lib/api/notifications', () => api);

import NotificationBell from '../../components/common/NotificationBell';

const N = (id: string, read = false) => ({
    id, type: 'admin_notice', title: `공지 ${id}`, message: `내용 ${id}`, read, createdAt: '2026-10-16T01:00:00.000Z',
});

let visibility: DocumentVisibilityState = 'visible';

function setVisibility(v: DocumentVisibilityState) {
    visibility = v;
    document.dispatchEvent(new Event('visibilitychange'));
}

beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    visibility = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    for (const fn of Object.values(api)) fn.mockReset();
    api.getUnreadNotifications.mockResolvedValue([]);
    api.getNotifications.mockResolvedValue([]);
    api.markAllNotificationsRead.mockResolvedValue({ updated: 0 });
    api.deleteNotification.mockResolvedValue(undefined);
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('NotificationBell — 미읽음 폴링', () => {
    it('처음 그릴 때 미읽음을 받아 배지에 건수를 띄운다', async () => {
        api.getUnreadNotifications.mockResolvedValueOnce([N('a'), N('b')]);

        render(<NotificationBell />);

        expect(await screen.findByRole('button', { name: '알림 (2건 읽지 않음)' })).toBeInTheDocument();
        expect(api.getUnreadNotifications).toHaveBeenCalledTimes(1);
    });

    it('5분마다 다시 묻는다', async () => {
        render(<NotificationBell />);
        await waitFor(() => expect(api.getUnreadNotifications).toHaveBeenCalledTimes(1));

        api.getUnreadNotifications.mockResolvedValueOnce([N('a')]);
        await act(async () => { vi.advanceTimersByTime(5 * 60_000); });

        expect(api.getUnreadNotifications).toHaveBeenCalledTimes(2);
        expect(await screen.findByRole('button', { name: '알림 (1건 읽지 않음)' })).toBeInTheDocument();
    });

    it('화면이 가려지면 멈추고, 돌아오면 바로 한 번 묻는다', async () => {
        render(<NotificationBell />);
        await waitFor(() => expect(api.getUnreadNotifications).toHaveBeenCalledTimes(1));

        act(() => setVisibility('hidden'));
        await act(async () => { vi.advanceTimersByTime(15 * 60_000); });
        expect(api.getUnreadNotifications).toHaveBeenCalledTimes(1);

        act(() => setVisibility('visible'));
        expect(api.getUnreadNotifications).toHaveBeenCalledTimes(2);
    });

    it('언마운트하면 더 묻지 않는다', async () => {
        const { unmount } = render(<NotificationBell />);
        await waitFor(() => expect(api.getUnreadNotifications).toHaveBeenCalledTimes(1));

        unmount();
        await act(async () => { vi.advanceTimersByTime(10 * 60_000); });

        expect(api.getUnreadNotifications).toHaveBeenCalledTimes(1);
    });
});

describe('NotificationBell — 종 열기', () => {
    it('열면 전부 읽음 처리하고 최근 목록을 보여 준다 — 배지가 사라진다', async () => {
        api.getUnreadNotifications.mockResolvedValueOnce([N('a')]);
        api.getNotifications.mockResolvedValueOnce([N('a'), N('b', true)]);
        render(<NotificationBell />);
        const bell = await screen.findByRole('button', { name: '알림 (1건 읽지 않음)' });

        fireEvent.click(bell);

        expect(await screen.findByText('공지 a')).toBeInTheDocument();
        expect(screen.getByText('공지 b')).toBeInTheDocument();
        expect(api.markAllNotificationsRead).toHaveBeenCalledTimes(1);
        expect(screen.getByRole('button', { name: '알림' })).toBeInTheDocument();
    });

    it('열기 전에 출발한 폴링 응답이 늦게 와도 배지를 되살리지 않는다', async () => {
        render(<NotificationBell />);
        await waitFor(() => expect(api.getUnreadNotifications).toHaveBeenCalledTimes(1));

        let resolveLate!: (v: unknown) => void;
        api.getUnreadNotifications.mockReturnValueOnce(new Promise((r) => { resolveLate = r; }));
        await act(async () => { vi.advanceTimersByTime(5 * 60_000); });

        fireEvent.click(screen.getByRole('button', { name: '알림' }));
        await waitFor(() => expect(api.getNotifications).toHaveBeenCalled());
        await act(async () => { resolveLate([N('late')]); });

        expect(screen.getByRole('button', { name: '알림' })).toBeInTheDocument();
    });

    it('목록에서 지우면 삭제 API 를 부르고 줄을 뺀다', async () => {
        api.getNotifications.mockResolvedValueOnce([N('a', true)]);
        render(<NotificationBell />);
        await waitFor(() => expect(api.getUnreadNotifications).toHaveBeenCalled());

        fireEvent.click(screen.getByRole('button', { name: '알림' }));
        fireEvent.click(await screen.findByRole('button', { name: '알림 삭제' }));

        await waitFor(() => expect(screen.queryByText('공지 a')).not.toBeInTheDocument());
        expect(api.deleteNotification).toHaveBeenCalledWith('a');
    });
});
