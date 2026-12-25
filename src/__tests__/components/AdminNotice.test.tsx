import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';

const auth = vi.hoisted(() => ({ userData: { role: 'admin' }, isSuperAdmin: false }));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => auth }));

const api = vi.hoisted(() => ({
    sendAdminNotice: vi.fn(),
    getNotices: vi.fn(),
    getNoticeReaders: vi.fn(),
    markNoticeRead: vi.fn(),
    deleteNotice: vi.fn(),
}));
vi.mock('../../lib/api/notifications', () => api);

import AdminNotice from '../../components/admin/AdminNotice';

const notice = (id: string, extra = {}) => ({
    id, title: `공지 ${id}`, message: `내용 ${id} https://example.com/a`, createdAt: '2026-12-25T01:00:00.000Z',
    senderName: '김관리', unread: false, ...extra,
});

const open = () => fireEvent.click(screen.getByRole('button', { name: '공지사항' }));

beforeEach(() => {
    for (const fn of Object.values(api)) fn.mockReset();
    api.getNotices.mockResolvedValue({ items: [], nextCursor: null });
    api.markNoticeRead.mockResolvedValue(undefined);
    auth.userData.role = 'admin';
});

describe('AdminNotice — 공지사항 창', () => {
    it.each(['employee', 'instructor', 'nutritionist'])('%s에게는 보내기 없이 받은 공지만 보여준다', async (role) => {
        auth.userData.role = role;
        api.getNotices.mockResolvedValue({ items: [notice('a', { unread: true })], nextCursor: null });
        render(<AdminNotice />);
        open();

        const item = await screen.findByRole('button', { name: /공지 a/ });
        expect(screen.queryByRole('tab')).not.toBeInTheDocument();
        expect(screen.queryByPlaceholderText('공지 제목을 입력하세요')).not.toBeInTheDocument();

        fireEvent.click(item);
        expect(screen.getByRole('link', { name: 'https://example.com/a' })).toBeInTheDocument();
        await waitFor(() => expect(screen.queryByText('안 읽음')).not.toBeInTheDocument());
        expect(api.markNoticeRead).toHaveBeenCalledWith('a');
        expect(api.getNoticeReaders).not.toHaveBeenCalled();
    });

    it.each(['admin', 'teamLeader'])('%s는 보낸 공지에서 읽은 사람과 안 읽은 사람을 본다', async (role) => {
        auth.userData.role = role;
        api.getNotices.mockResolvedValue({ items: [notice('a', { recipientCount: 2, readCount: 1 })], nextCursor: null });
        api.getNoticeReaders.mockResolvedValue([
            { userId: 'u1', name: '이직원', readAt: null },
            { userId: 'u2', name: '박직원', readAt: '2026-12-25T02:00:00.000Z' },
        ]);
        render(<AdminNotice />);
        open();
        expect(screen.getByPlaceholderText('공지 제목을 입력하세요')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('tab', { name: '보낸 공지' }));
        expect(await screen.findByText('읽음 1/2명')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: /공지 a/ }));

        expect((await screen.findByText('안 읽음 1명')).parentElement).toHaveTextContent('이직원');
        expect(screen.getByText('읽음 1명').parentElement).toHaveTextContent('박직원');
        // 내가 받은 안 읽은 공지가 아니면 읽음 요청을 보내지 않는다
        expect(api.markNoticeRead).not.toHaveBeenCalled();
    });

    it('더 보기는 이어지는 공지를 뒤에 붙인다', async () => {
        api.getNotices
            .mockResolvedValueOnce({ items: [notice('a')], nextCursor: 'a' })
            .mockResolvedValueOnce({ items: [notice('b')], nextCursor: null });
        auth.userData.role = 'employee';
        render(<AdminNotice />);
        open();

        const more = await screen.findByRole('button', { name: '이전 공지 더 보기' });
        // 한 렌더 안에서 연달아 눌러도 한 번만 받는다
        act(() => { more.click(); more.click(); });

        expect(await screen.findByRole('button', { name: /공지 b/ })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /공지 a/ })).toBeInTheDocument();
        expect(api.getNotices).toHaveBeenLastCalledWith('a');
        expect(api.getNotices).toHaveBeenCalledTimes(2);
        expect(screen.queryByRole('button', { name: '이전 공지 더 보기' })).not.toBeInTheDocument();
    });

    it('불러오지 못하면 "없습니다"가 아니라 오류로 알린다', async () => {
        api.getNotices.mockRejectedValue(new Error('x'));
        auth.userData.role = 'employee';
        render(<AdminNotice />);
        open();

        expect(await screen.findByRole('alert')).toHaveTextContent('공지를 불러오지 못했습니다');
    });
});

describe('AdminNotice — 보낸 공지 삭제', () => {
    const openNotice = async (role: string, extra = {}) => {
        auth.userData.role = role;
        api.getNotices.mockResolvedValue({ items: [notice('a', { recipientCount: 0, readCount: 0, ...extra })], nextCursor: null });
        api.getNoticeReaders.mockResolvedValue([]);
        render(<AdminNotice />);
        open();
        if (role !== 'employee') fireEvent.click(screen.getByRole('tab', { name: '보낸 공지' }));
        fireEvent.click(await screen.findByRole('button', { name: /공지 a/ }));
    };

    it('확인을 거쳐 지우고 목록에서 뺀다', async () => {
        api.deleteNotice.mockResolvedValue(undefined);
        await openNotice('admin');

        fireEvent.click(screen.getByRole('button', { name: '공지 삭제' }));
        expect(api.deleteNotice).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: '삭제' }));

        expect(await screen.findByText('보낸 공지가 없습니다.')).toBeInTheDocument();
        expect(api.deleteNotice).toHaveBeenCalledWith('a');
    });

    it('취소하면 지우지 않는다', async () => {
        await openNotice('admin');
        fireEvent.click(screen.getByRole('button', { name: '공지 삭제' }));
        fireEvent.click(screen.getByRole('button', { name: '취소' }));

        expect(screen.getByRole('button', { name: '공지 삭제' })).toBeInTheDocument();
        expect(api.deleteNotice).not.toHaveBeenCalled();
    });

    it('실패하면 공지를 남겨 두고 다시 누를 수 있다', async () => {
        api.deleteNotice.mockRejectedValue(new Error('x'));
        await openNotice('admin');
        fireEvent.click(screen.getByRole('button', { name: '공지 삭제' }));
        fireEvent.click(screen.getByRole('button', { name: '삭제' }));

        await waitFor(() => expect(screen.getByRole('button', { name: '삭제' })).toBeEnabled());
        expect(screen.getByRole('button', { name: /공지 a/ })).toBeInTheDocument();
    });

    it('팀장에게는 본인이 보낸 공지에만 삭제가 보인다', async () => {
        await openNotice('teamLeader', { sentByMe: true });
        expect(screen.getByRole('button', { name: '공지 삭제' })).toBeInTheDocument();
    });

    it.each(['teamLeader', 'employee'])('%s에게 남이 보낸 공지의 삭제는 보이지 않는다', async (role) => {
        await openNotice(role);
        expect(screen.queryByRole('button', { name: '공지 삭제' })).not.toBeInTheDocument();
    });
});
