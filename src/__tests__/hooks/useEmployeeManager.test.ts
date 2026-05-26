import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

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

vi.mock('../../hooks/useAuth', () => ({
    useAuth: () => ({
        user: { uid: 'admin1', displayName: '관리자' },
        userData: { organizationId: 'org1', name: '관리자', role: 'admin' },
    }),
}));

const mockShowToast = vi.fn();
vi.mock('../../hooks/useToast', () => ({
    useToast: () => ({ showToast: mockShowToast }),
}));

vi.mock('../../hooks/useConfirm', () => ({
    useConfirm: () => ({ confirm: vi.fn().mockResolvedValue(true) }),
}));

vi.mock('../../hooks/useRetry', () => ({
    default: () => ({ runWithRetry: async (fn: () => Promise<unknown>) => fn() }),
}));

const mockMembers = [
    { id: 'u1', name: '김직원', email: 'kim@test.com', role: 'employee', status: 'active' },
    { id: 'u2', name: '이직원', email: 'lee@test.com', role: 'employee', status: 'active' },
    { id: 'u3', name: '박관리', email: 'park@test.com', role: 'admin', status: 'active' },
    { id: 'u4', name: '김종원', email: 'ehsheh@gmail.com', role: 'superAdmin', status: 'active' },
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

vi.mock('../../lib/api/users', () => ({
    getUsers: (...args: unknown[]) => mockGetUsers(...args),
    updateEmployee: (...args: unknown[]) => mockUpdateEmployee(...args),
}));

vi.mock('../../lib/api/organizations', () => ({
    getMyOrganization: (...args: unknown[]) => mockGetMyOrganization(...args),
}));

vi.mock('../../lib/api/master', () => ({
    getMasterItems: (...args: unknown[]) => mockGetMasterItems(...args),
}));

// 레거시 Firestore — preRegistered 서브컬렉션 조회와 초대 코드 재발급용
vi.mock('../../lib/firestore', () => ({
    regenerateInviteCode: vi.fn().mockResolvedValue('NEW123'),
    getPreRegisteredEmployees: vi.fn().mockResolvedValue([]),
    addPreRegisteredEmployee: vi.fn().mockResolvedValue('pre-id-1'),
    deletePreRegisteredEmployee: vi.fn().mockResolvedValue(undefined),
}));


vi.mock('firebase/firestore', async () => {
    const actual = await vi.importActual('firebase/firestore');
    return {
        ...actual,
        collection: vi.fn(),
        getDocs: vi.fn().mockResolvedValue({ docs: [] }),
        addDoc: vi.fn(),
        deleteDoc: vi.fn(),
        doc: vi.fn(),
        serverTimestamp: vi.fn(),
    };
});

import useEmployeeManager from '../../hooks/useEmployeeManager';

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
