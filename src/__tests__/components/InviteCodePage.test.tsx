import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import InviteCodePage from '../../components/auth/InviteCodePage';

// react-router navigate 모킹
const mockNavigate = vi.fn();
vi.mock('react-router-dom', async () => {
    const actual = await vi.importActual<Record<string, unknown>>('react-router-dom');
    return { ...actual, useNavigate: () => mockNavigate };
});

// Auth 모킹 (로그인 완료 + 비익명)
const mockRefreshUserData = vi.fn().mockResolvedValue(undefined);
vi.mock('../../hooks/useAuth', () => ({
    useAuth: () => ({
        user: { uid: 'u1', email: 'e@example.com', displayName: '홍길동', isAnonymous: false, photoURL: '' },
        refreshUserData: mockRefreshUserData,
    }),
}));

vi.mock('../../lib/auth', () => ({ logout: vi.fn() }));

// 가입 API 모킹 — 서버가 기관 검증·PG 등록·클레임 설정을 한 번에 처리한다
const mockJoinOrganization = vi.fn();
vi.mock('../../lib/api/users', () => ({
    joinOrganization: (...args: unknown[]) => mockJoinOrganization(...args),
}));

// 가입 성공 시 하드 리로드(window.location.assign) 검증용 스파이
const assignMock = vi.fn();

describe('InviteCodePage 자동 제출', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        localStorage.clear();
        mockJoinOrganization.mockResolvedValue({ success: true, orgId: 'org-1', orgName: '복지관', role: 'employee' });
        Object.defineProperty(window, 'location', {
            configurable: true,
            value: { search: '', assign: assignMock },
        });
    });

    it('초대 링크로 코드가 미리 채워지면 자동으로 REST 가입을 시도하고 하드 리로드로 앱에 진입한다', async () => {
        localStorage.setItem('pendingInviteCode', 'TEST01');

        render(<MemoryRouter><InviteCodePage /></MemoryRouter>);

        await waitFor(() => {
            expect(mockJoinOrganization).toHaveBeenCalledWith('TEST01');
        });
        // 가입 후 SPA navigate 가 아니라 전체 새로고침으로 진입한다.
        await waitFor(() => {
            expect(assignMock).toHaveBeenCalledWith('/');
        });
        expect(mockNavigate).not.toHaveBeenCalled();
        // 자동 제출은 1회만
        expect(mockJoinOrganization).toHaveBeenCalledTimes(1);
    });

    it('미리 채워진 코드가 없으면 자동 제출하지 않는다', async () => {
        render(<MemoryRouter><InviteCodePage /></MemoryRouter>);

        // 입력칸은 비어 있고, 자동 제출도 일어나지 않아야 한다
        expect(screen.getByPlaceholderText('______')).toHaveValue('');
        await new Promise((r) => setTimeout(r, 50));
        expect(mockJoinOrganization).not.toHaveBeenCalled();
    });

    it('유효하지 않은 초대 코드 에러를 사용자 메시지로 보여준다', async () => {
        localStorage.setItem('pendingInviteCode', 'WRONG1');
        mockJoinOrganization.mockRejectedValueOnce(new Error('유효하지 않은 초대 코드입니다.'));

        render(<MemoryRouter><InviteCodePage /></MemoryRouter>);

        await waitFor(() => {
            expect(screen.getByText('유효하지 않은 초대 코드입니다.')).toBeInTheDocument();
        });
        expect(assignMock).not.toHaveBeenCalled();
    });
});
