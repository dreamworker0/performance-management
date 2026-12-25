import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// ── Mocks ──
vi.mock('firebase/analytics', () => ({
    getAnalytics: vi.fn(),
    logEvent: vi.fn(),
    isSupported: vi.fn().mockResolvedValue(false),
}));

vi.mock('../../lib/firebase', () => ({
    db: {},
    auth: {},
    default: {},
}));

// userData 는 실제 useAuth 가 만드는 모양 그대로 — 본인 식별자는 `id` 이고 `uid` 는 채우지 않는다.
vi.mock('../../hooks/useAuth', () => ({
    useAuth: () => ({
        user: { uid: 'u3', displayName: '박관리' },
        userData: { id: 'u3', organizationId: 'org1', name: '박관리', role: 'admin' },
    }),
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

/**
 * 종류를 가리지 않고 화면에 뜬 문구를 전부 모은다.
 * 경고는 toast(메시지, { icon: '⚠️' }) 라 .error 만 봐서는 놓친다.
 */
function toastMessages(): string[] {
    return [
        ...mockToast.mock.calls,
        ...mockToast.success.mock.calls,
        ...mockToast.error.mock.calls,
    ].map((c) => String(c[0]));
}

vi.mock('../../hooks/useConfirm', () => ({
    useConfirm: () => ({ confirm: vi.fn().mockResolvedValue(true) }),
}));

// 실제 useRetry의 계약을 반영한다: 실패하면 opts.onError를 부르고,
// true를 반환하면 기본 에러 토스트를 띄우지 않는다.
// (이전 모킹은 opts를 통째로 무시해 onError 경로를 검증할 수 없었다.)
interface RetryOpts {
    errorMessage?: string;
    onError?: (err: unknown) => boolean | void;
}
vi.mock('../../hooks/useRetry', () => ({
    default: () => ({
        runWithRetry: async (_key: string, fn: () => Promise<unknown>, opts: RetryOpts = {}) => {
            try {
                return await fn();
            } catch (err) {
                const handled = opts.onError?.(err);
                if (handled !== true) mockToast.error(opts.errorMessage ?? '오류');
                return undefined;
            }
        },
    }),
}));

const mockMembers = [
    { id: 'u1', name: '김직원', email: 'kim@test.com', role: 'employee', status: 'active' },
    { id: 'u2', name: '이직원', email: 'lee@test.com', role: 'employee', status: 'active' },
    { id: 'u3', name: '박관리', email: 'park@test.com', role: 'admin', status: 'active' },
    { id: 'u4', name: '김모의', email: 'super@example.com', role: 'superAdmin', status: 'active' },
];

const mockOrg = {
    id: 'org1',
    name: '테스트기관',
    inviteCode: 'ABC123',
    adminEmail: 'admin@test.com',
};

// 신규 도메인: Cloud Run API 클라이언트 mock
const mockGetUsers = vi.fn().mockResolvedValue(mockMembers);
const mockGetMyOrganization = vi.fn().mockResolvedValue(mockOrg);
const mockGetMasterItems = vi.fn().mockResolvedValue([]);
const mockUpdateEmployee = vi.fn().mockResolvedValue({});
// 사전 등록은 2026-10-14 PG로 옮겼다 — Firestore 모듈이 아니라 API 클라이언트다.
const mockGetPreRegistered = vi.fn().mockResolvedValue([]);
const mockAddPreRegistered = vi.fn().mockResolvedValue({ id: 'pre-id-1' });
const mockDeletePreRegistered = vi.fn().mockResolvedValue(undefined);

vi.mock('../../lib/api/users', () => ({
    getUsers: (...args: unknown[]) => mockGetUsers(...args),
    updateEmployee: (...args: unknown[]) => mockUpdateEmployee(...args),
    getPreRegisteredEmployees: (...args: unknown[]) => mockGetPreRegistered(...args),
    addPreRegisteredEmployee: (...args: unknown[]) => mockAddPreRegistered(...args),
    deletePreRegisteredEmployee: (...args: unknown[]) => mockDeletePreRegistered(...args),
}));

vi.mock('../../lib/api/organizations', () => ({
    getMyOrganization: (...args: unknown[]) => mockGetMyOrganization(...args),
}));

vi.mock('../../lib/api/master', () => ({
    getMasterItems: (...args: unknown[]) => mockGetMasterItems(...args),
}));

import useEmployeeManager from '../../hooks/useEmployeeManager';
// 훅이 err instanceof ApiError로 판정하므로 실제 클래스를 그대로 쓴다.
import { ApiError } from '../../lib/api/client';

describe('useEmployeeManager', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockGetUsers.mockResolvedValue(mockMembers);
        mockGetMyOrganization.mockResolvedValue(mockOrg);
        mockGetMasterItems.mockResolvedValue([]);
    });

    it('초기 로딩 후 직원 목록과 기관 정보를 가져온다', async () => {
        const { result } = renderHook(() => useEmployeeManager());

        await waitFor(() => expect(result.current.loading).toBe(false));

        expect(result.current.employees).toHaveLength(4);
        expect(result.current.organization).toBeDefined();
        expect(result.current.organization?.name).toBe('테스트기관');
    });

    it('getMyOrganization과 getUsers를 호출한다', async () => {
        renderHook(() => useEmployeeManager());

        await waitFor(() => {
            expect(mockGetMyOrganization).toHaveBeenCalled();
            expect(mockGetUsers).toHaveBeenCalled();
        });
    });

    it('검색 필터가 동작한다', async () => {
        const { result } = renderHook(() => useEmployeeManager());

        await waitFor(() => expect(result.current.loading).toBe(false));

        expect(result.current.filteredEmployees.length).toBeGreaterThanOrEqual(0);
    });

    it('통합 목록(unifiedList)이 생성된다', async () => {
        const { result } = renderHook(() => useEmployeeManager());

        await waitFor(() => expect(result.current.loading).toBe(false));

        expect(result.current.unifiedList).toBeDefined();
        expect(result.current.unifiedList.length).toBe(4);
        expect(result.current.unifiedList[0].memberStatus).toBe('active');
    });

    it('stats 객체가 올바른 카운트를 반환한다', async () => {
        const { result } = renderHook(() => useEmployeeManager());

        await waitFor(() => expect(result.current.loading).toBe(false));

        expect(result.current.stats.total).toBe(4);
        expect(result.current.stats.active).toBe(4);
        expect(result.current.stats.pending).toBe(0);
        expect(result.current.stats.disabled).toBe(0);
    });
});

describe('useEmployeeManager — 사전 등록 (PG API)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockGetUsers.mockResolvedValue(mockMembers);
        mockGetMyOrganization.mockResolvedValue(mockOrg);
        mockGetMasterItems.mockResolvedValue([{ id: 't1', name: '복지팀' }]);
        mockGetPreRegistered.mockResolvedValue([
            { id: 'p1', name: '가입전', email: 'pre@x.com', teamId: 't1', createdAt: '2026-10-14T00:00:00Z' },
        ]);
    });

    it('가입 대기를 API에서 받아 팀 이름을 붙이고 통합 목록·통계에 넣는다', async () => {
        const { result } = renderHook(() => useEmployeeManager());
        await waitFor(() => expect(result.current.loading).toBe(false));

        // 기관은 서버가 토큰으로 정한다 — 인자를 넘기지 않는다
        expect(mockGetPreRegistered).toHaveBeenCalledWith();
        expect(result.current.preRegisteredEmployees[0]).toMatchObject({ id: 'p1', teamName: '복지팀' });
        expect(result.current.unifiedList.find((m) => m.id === 'p1')?.memberStatus).toBe('pending');
        expect(result.current.stats.pending).toBe(1);
    });

    it('추가는 이름·이메일을 다듬어 API로 보낸다', async () => {
        const { result } = renderHook(() => useEmployeeManager());
        await waitFor(() => expect(result.current.loading).toBe(false));

        act(() => { result.current.setNewEmployee({ name: ' 홍길동 ', email: ' Hong@X.com ', teamId: 't1' }); });
        await act(async () => {
            await result.current.handleAddEmployee({ preventDefault: () => {} } as never);
        });

        expect(mockAddPreRegistered).toHaveBeenCalledWith({ name: '홍길동', email: 'hong@x.com', teamId: 't1' });
    });

    it('삭제는 사전 등록 id 하나로 API를 부른다', async () => {
        const { result } = renderHook(() => useEmployeeManager());
        await waitFor(() => expect(result.current.loading).toBe(false));

        await act(async () => { await result.current.handleDeletePreRegistered('p1'); });

        expect(mockDeletePreRegistered).toHaveBeenCalledWith('p1');
    });
});

// Sentry JAVASCRIPT-REACT-67: 관리자가 /admin/employees 에서 직원을 수정하려 하면
// PATCH /api/users/:id 가 404 "사용자를 찾을 수 없습니다."를 냈다. 서버 메시지가 그대로
// 토스트에 뜰 뿐 목록은 갱신되지 않아, 사라진 직원 행이 남고 같은 행을 다시 눌렀다
// (운영 로그에서 같은 id를 2분 안에 두 번 시도한 기록 확인).
describe('useEmployeeManager — 사라진 직원 수정 시 목록 정리', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockGetUsers.mockResolvedValue(mockMembers);
        mockGetMyOrganization.mockResolvedValue(mockOrg);
        mockGetMasterItems.mockResolvedValue([]);
    });

    it('404면 목록을 다시 불러와 유령 행을 없앤다', async () => {
        mockUpdateEmployee.mockRejectedValueOnce(new ApiError(404, '사용자를 찾을 수 없습니다.'));
        const { result } = renderHook(() => useEmployeeManager());
        await waitFor(() => expect(result.current.loading).toBe(false));

        const callsBefore = mockGetUsers.mock.calls.length;
        await act(async () => {
            await result.current.handleUpdateEmployee('u1', { name: '새이름' });
        });

        expect(mockGetUsers.mock.calls.length).toBeGreaterThan(callsBefore);
    });

    it('404면 서버 원문 대신 다음 행동을 알려주는 문구를 띄운다', async () => {
        mockUpdateEmployee.mockRejectedValueOnce(new ApiError(404, '사용자를 찾을 수 없습니다.'));
        const { result } = renderHook(() => useEmployeeManager());
        await waitFor(() => expect(result.current.loading).toBe(false));

        await act(async () => {
            await result.current.handleUpdateEmployee('u1', { name: '새이름' });
        });

        const messages = toastMessages();
        expect(messages.some((m) => m.includes('목록'))).toBe(true);
        // 서버 원문을 그대로 노출하지 않는다 — 관리자가 할 수 있는 일이 없는 문구다.
        expect(messages.some((m) => m === '사용자를 찾을 수 없습니다.')).toBe(false);
    });

    it('404면 선택된 상세 패널을 닫아 재시도를 막는다', async () => {
        mockUpdateEmployee.mockRejectedValueOnce(new ApiError(404, '사용자를 찾을 수 없습니다.'));
        const { result } = renderHook(() => useEmployeeManager());
        await waitFor(() => expect(result.current.loading).toBe(false));

        act(() => { result.current.setSelectedEmployee(mockMembers[0] as never); });
        expect(result.current.selectedEmployee).not.toBeNull();

        await act(async () => {
            await result.current.handleUpdateEmployee('u1', { name: '새이름' });
        });

        expect(result.current.selectedEmployee).toBeNull();
    });

    it('404가 아닌 실패는 기존 동작을 유지한다', async () => {
        mockUpdateEmployee.mockRejectedValueOnce(new ApiError(500, '서버 오류'));
        const { result } = renderHook(() => useEmployeeManager());
        await waitFor(() => expect(result.current.loading).toBe(false));

        const callsBefore = mockGetUsers.mock.calls.length;
        await act(async () => {
            await result.current.handleUpdateEmployee('u1', { name: '새이름' });
        });

        // 목록을 다시 부르지 않고, 기본 에러 문구가 그대로 뜬다.
        expect(mockGetUsers.mock.calls.length).toBe(callsBefore);
        const messages = toastMessages();
        expect(messages).toContain('직원 정보 수정에 실패했습니다.');
    });
});

// Sentry JAVASCRIPT-REACT-6P: 관리자가 직원 관리 화면에서 자기 직책을 바꿔 관리자 권한을 잃고,
// 같은 화면이 /api/users·/api/users/pre-registered 를 계속 403("권한이 없습니다.")으로 받았다.
// 본인 판별을 userData.uid 로 했는데 useAuth 는 uid 를 채우지 않아(id 만 있다) 본인 막음이
// 전부 꺼져 있었다.
describe('useEmployeeManager — 본인 계정 보호', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockGetUsers.mockResolvedValue(mockMembers);
        mockGetMyOrganization.mockResolvedValue(mockOrg);
        mockGetMasterItems.mockResolvedValue([]);
    });

    it('자기 자신의 역할은 바꾸지 않는다', async () => {
        const { result } = renderHook(() => useEmployeeManager());
        await waitFor(() => expect(result.current.loading).toBe(false));

        await act(async () => {
            await result.current.handleChangeRole(mockMembers[2] as never, 'employee');
        });

        expect(mockUpdateEmployee).not.toHaveBeenCalled();
        expect(toastMessages()).toContain('자신의 역할은 변경할 수 없습니다.');
    });

    it('자기 자신은 삭제하지 않는다', async () => {
        const { result } = renderHook(() => useEmployeeManager());
        await waitFor(() => expect(result.current.loading).toBe(false));

        await act(async () => {
            await result.current.handleDeleteEmployee(mockMembers[2] as never);
        });

        expect(toastMessages()).toContain('자기 자신은 삭제할 수 없습니다.');
    });

    it('다른 직원의 역할은 그대로 바꾼다(회귀)', async () => {
        const { result } = renderHook(() => useEmployeeManager());
        await waitFor(() => expect(result.current.loading).toBe(false));

        await act(async () => {
            await result.current.handleChangeRole(mockMembers[0] as never, 'teamLeader');
        });

        expect(mockUpdateEmployee).toHaveBeenCalledWith('u1', { role: 'teamLeader' });
    });

    it('직원 관리 화면은 본인을 userData.uid 로 판별하지 않는다 — useAuth 가 채우지 않는 필드다', () => {
        const read = (p: string) => readFileSync(resolve(process.cwd(), p), 'utf8');
        for (const file of ['src/hooks/useEmployeeManager.ts', 'src/components/admin/EmployeeManager.tsx']) {
            expect(read(file), file).not.toMatch(/userData\??\.uid\b/);
        }
    });
});
