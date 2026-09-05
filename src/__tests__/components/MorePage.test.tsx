import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

// 기관 나가기가 REST(leaveOrg) 단일 경로를 쓰는지 검증한다.
// (과거 Firestore deleteDoc 직접 호출 — rules상 일반 사용자는 permission-denied로 항상 실패했다)

vi.mock('../../hooks/useAuth', () => ({
    useAuth: () => ({
        user: { uid: 'u1', email: 'user@test.or.kr' },
        userData: { name: '홍길동', role: 'employee' },
    }),
}));

const mockLogout = vi.fn();
vi.mock('../../lib/auth', () => ({
    logout: (...args: unknown[]) => mockLogout(...args),
}));

vi.mock('../../hooks/useTheme', () => ({
    useTheme: () => ({ isDark: false, toggleTheme: vi.fn() }),
}));

vi.mock('../../hooks/useFontSize', () => ({
    useFontSize: () => ({ fontSize: 'normal', setSize: vi.fn() }),
}));

vi.mock('../../hooks/useNotification', () => ({
    default: () => ({ permission: 'granted', requestPermission: vi.fn(), isSupported: true, token: null }),
}));

// react-hot-toast 모킹 — 기본 export 는 함수이면서 .success/.error 를 갖는다.
// vi.hoisted 로 감싼다 — vi.mock 은 파일 맨 위로 끌어올려지므로 일반 const 는
// 팩토리가 도는 시점에 아직 초기화 전이다(TDZ). 이전 useToast 목은 팩토리가 값을
// 즉시 읽지 않고 호출 시점에 읽어서 우연히 피해 가던 형태였다.
const mockToast = vi.hoisted(() =>
    Object.assign(vi.fn(), {
        success: vi.fn(),
        error: vi.fn(),
        dismiss: vi.fn(),
    }),
);
vi.mock('react-hot-toast', () => ({ default: mockToast }));

const mockConfirm = vi.fn();
vi.mock('../../hooks/useConfirm', () => ({
    useConfirm: () => ({ confirm: mockConfirm }),
}));

const mockLeaveOrg = vi.fn();
vi.mock('../../lib/api/users', () => ({
    leaveOrg: (...args: unknown[]) => mockLeaveOrg(...args),
}));

// 무거운 모달류는 렌더 대상에서 제외
vi.mock('../../components/common/FeedbackForm', () => ({ default: () => null }));
vi.mock('../../components/common/UserManual', () => ({ default: () => null }));
vi.mock('../../components/common/AskAIModal', () => ({ default: () => null }));

import MorePage from '../../components/employee/MorePage';

const assignMock = vi.fn();

beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(window, 'location', {
        value: { ...window.location, assign: assignMock },
        writable: true,
        configurable: true,
    });
});

describe('MorePage — 기관 나가기', () => {
    it('확인 시 REST leaveOrg를 호출하고 하드 리로드한다', async () => {
        mockConfirm.mockResolvedValue(true);
        mockLeaveOrg.mockResolvedValue({ ok: true });

        render(<MorePage />);
        fireEvent.click(screen.getByText('기관 나가기'));

        await waitFor(() => expect(mockLeaveOrg).toHaveBeenCalledOnce());
        await waitFor(() => expect(assignMock).toHaveBeenCalledWith('/'));
    });

    it('취소하면 아무것도 호출하지 않는다', async () => {
        mockConfirm.mockResolvedValue(false);

        render(<MorePage />);
        fireEvent.click(screen.getByText('기관 나가기'));

        await waitFor(() => expect(mockConfirm).toHaveBeenCalled());
        expect(mockLeaveOrg).not.toHaveBeenCalled();
        expect(assignMock).not.toHaveBeenCalled();
    });

    it('실패 시 에러 토스트를 띄우고 리로드하지 않는다', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        mockConfirm.mockResolvedValue(true);
        mockLeaveOrg.mockRejectedValue(new Error('network'));

        render(<MorePage />);
        fireEvent.click(screen.getByText('기관 나가기'));

        await waitFor(() => expect(mockToast.error).toHaveBeenCalledWith('기관 나가기에 실패했습니다.'));
        expect(assignMock).not.toHaveBeenCalled();
    });
});
