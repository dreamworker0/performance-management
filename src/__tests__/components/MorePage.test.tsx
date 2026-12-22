import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

// 기관 나가기가 REST(leaveOrg) 단일 경로를 쓰는지 검증한다.
// (과거 Firestore deleteDoc 직접 호출 — rules상 일반 사용자는 permission-denied로 항상 실패했다)

// 관리 메뉴 진입로 테스트가 역할·권한을 바꿔 끼울 수 있게 상태를 밖에 둔다.
const authState = vi.hoisted(() => ({
    role: 'employee' as string,
    isSuperAdmin: false,
    permissions: {} as Record<string, 'none' | 'read' | 'write'>,
}));
vi.mock('../../hooks/useAuth', () => ({
    useAuth: () => ({
        user: { uid: 'u1', email: 'user@test.or.kr' },
        userData: { name: '홍길동', role: authState.role },
        isSuperAdmin: authState.isSuperAdmin,
        getPagePermission: (key: string) => authState.permissions[key] ?? 'none',
    }),
}));

const mockConfirmLeaveUnsaved = vi.fn();
vi.mock('../../hooks/useUnsavedGuard', () => ({
    confirmLeaveUnsaved: () => mockConfirmLeaveUnsaved(),
}));

const mockEnterSaTestMode = vi.fn();
vi.mock('../../lib/saTestMode', () => ({
    enterSaTestMode: (...args: unknown[]) => mockEnterSaTestMode(...args),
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

// MorePage는 관리 메뉴 이동에 useNavigate를 쓰므로 라우터 안에서 그린다.
function renderMorePage() {
    return render(
        <MemoryRouter initialEntries={['/employee/more']}>
            <Routes>
                <Route path="/employee/more" element={<MorePage />} />
                <Route path="/admin" element={<p>관리자 화면</p>} />
            </Routes>
        </MemoryRouter>,
    );
}

const ADMIN_ENTRY = '관리 메뉴(컴퓨터 화면) 열기';

const assignMock = vi.fn();

beforeEach(() => {
    vi.clearAllMocks();
    authState.role = 'employee';
    authState.isSuperAdmin = false;
    authState.permissions = {};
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

        renderMorePage();
        fireEvent.click(screen.getByText('기관 나가기'));

        await waitFor(() => expect(mockLeaveOrg).toHaveBeenCalledOnce());
        await waitFor(() => expect(assignMock).toHaveBeenCalledWith('/'));
    });

    it('취소하면 아무것도 호출하지 않는다', async () => {
        mockConfirm.mockResolvedValue(false);

        renderMorePage();
        fireEvent.click(screen.getByText('기관 나가기'));

        await waitFor(() => expect(mockConfirm).toHaveBeenCalled());
        expect(mockLeaveOrg).not.toHaveBeenCalled();
        expect(assignMock).not.toHaveBeenCalled();
    });

    it('실패 시 에러 토스트를 띄우고 리로드하지 않는다', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        mockConfirm.mockResolvedValue(true);
        mockLeaveOrg.mockRejectedValue(new Error('network'));

        renderMorePage();
        fireEvent.click(screen.getByText('기관 나가기'));

        await waitFor(() => expect(mockToast.error).toHaveBeenCalledWith('기관 나가기에 실패했습니다.'));
        expect(assignMock).not.toHaveBeenCalled();
    });
});

describe('MorePage — 관리 메뉴(컴퓨터 화면) 진입로', () => {
    it('관리자 메뉴 권한이 하나도 없는 직원에게는 보이지 않는다', () => {
        renderMorePage();
        expect(screen.queryByText(ADMIN_ENTRY)).not.toBeInTheDocument();
    });

    it('이용자 관리·단체 관리 권한을 받은 직원에게는 보이고, 그 메뉴를 쓸 수 있다고 안내한다', () => {
        authState.permissions = { clients: 'write', partners: 'write' };
        renderMorePage();
        const entry = screen.getByRole('button', { name: /관리 메뉴\(컴퓨터 화면\) 열기/ });
        expect(entry).toHaveTextContent('이용자 관리·단체 관리');
    });

    it('보기 권한만 받아도 보인다 — AuthGuard가 /admin 진입을 허락하는 기준과 같다', () => {
        authState.permissions = { dashboard: 'read' };
        renderMorePage();
        expect(screen.getByText(ADMIN_ENTRY)).toBeInTheDocument();
    });

    it.each(['admin', 'teamLeader'])('%s는 개별 권한이 없어도 보인다', (role) => {
        authState.role = role;
        renderMorePage();
        expect(screen.getByText(ADMIN_ENTRY)).toBeInTheDocument();
    });

    it('누르면 저장 안 한 입력을 확인한 뒤 관리자 화면으로 옮긴다', async () => {
        authState.permissions = { clients: 'write' };
        mockConfirmLeaveUnsaved.mockResolvedValue(true);
        renderMorePage();

        fireEvent.click(screen.getByText(ADMIN_ENTRY));

        expect(await screen.findByText('관리자 화면')).toBeInTheDocument();
        expect(mockConfirmLeaveUnsaved).toHaveBeenCalledOnce();
    });

    it('입력하던 내용을 지키겠다고 하면 옮기지 않는다', async () => {
        authState.permissions = { clients: 'write' };
        mockConfirmLeaveUnsaved.mockResolvedValue(false);
        renderMorePage();

        fireEvent.click(screen.getByText(ADMIN_ENTRY));

        await waitFor(() => expect(mockConfirmLeaveUnsaved).toHaveBeenCalledOnce());
        expect(screen.queryByText('관리자 화면')).not.toBeInTheDocument();
        expect(screen.getByText(ADMIN_ENTRY)).toBeInTheDocument();
    });

    it('슈퍼관리자는 체험 역할을 관리자로 바꿔 들어간다 — 헤더 ⇄ 버튼과 같은 방식', () => {
        authState.role = 'superAdmin';
        authState.isSuperAdmin = true;
        renderMorePage();

        fireEvent.click(screen.getByText(ADMIN_ENTRY));

        expect(mockEnterSaTestMode).toHaveBeenCalledWith('admin');
        expect(mockConfirmLeaveUnsaved).not.toHaveBeenCalled();
    });
});
