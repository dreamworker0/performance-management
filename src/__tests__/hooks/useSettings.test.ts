import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

vi.mock('../../hooks/useAuth', () => ({
    useAuth: () => ({
        userData: { organizationId: 'org-1', role: 'admin', name: 'Admin' },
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

vi.mock('../../hooks/useConfirm', () => ({
    useConfirm: () => ({ confirm: vi.fn().mockResolvedValue(true) }),
}));

// 기관 휴일은 2026-10-16 PG 로 옮겼다 — Firestore 모듈이 아니라 API 클라이언트다.
vi.mock('../../lib/api/holidays', () => ({
    getCustomHolidays: vi.fn().mockResolvedValue([]),
    addCustomHoliday: vi.fn().mockResolvedValue({ id: 'holiday-1', date: '2026-11-02', name: '창립기념일' }),
    deleteCustomHoliday: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../lib/api/organizations', () => ({
    getMyOrganization: vi.fn().mockResolvedValue({
        id: 'org-1',
        name: '테스트 기관',
        adminEmail: 'admin@test.com',
        address: '서울',
        phone: '010-0000-0000',
        approvalLine: [{ title: '담당' }, { title: '팀장' }],
        inviteCode: 'ABC123',
        code: 'ABC123',
        createdAt: '2026-01-01T00:00:00.000Z',
    }),
    updateMyOrganization: vi.fn().mockResolvedValue(undefined),
    regenerateInviteCode: vi.fn().mockResolvedValue('NEW_CODE'),
}));

vi.mock('../../lib/holidayApi', () => ({
    fetchPublicHolidays: vi.fn().mockResolvedValue({}),
    groupHolidaysByMonth: vi.fn().mockReturnValue({}),
}));

vi.mock('../../lib/dateUtils', () => ({
    formatDateKr: vi.fn((d: string) => d),
}));

vi.mock('../../hooks/useOrgApplication', () => ({
    formatPhoneNumber: vi.fn((v: string) => v),
}));

import useSettings from '../../hooks/useSettings';

describe('useSettings', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('초기 로딩 후 데이터를 로드한다', async () => {
        const { result } = renderHook(() => useSettings());

        await waitFor(() => {
            expect(result.current.loading).toBe(false);
        });

        expect(result.current.form.name).toBe('테스트 기관');
        expect(result.current.form.adminEmail).toBe('admin@test.com');
    });

    it('orgId가 존재한다', async () => {
        const { result } = renderHook(() => useSettings());

        expect(result.current.orgId).toBe('org-1');
    });

    it('핸들러가 함수로 존재한다', async () => {
        const { result } = renderHook(() => useSettings());

        await waitFor(() => {
            expect(result.current.loading).toBe(false);
        });

        expect(typeof result.current.handleSave).toBe('function');
        expect(typeof result.current.handleRegenCode).toBe('function');
        expect(typeof result.current.handlePhoneChange).toBe('function');
        expect(typeof result.current.handleAddHoliday).toBe('function');
        expect(typeof result.current.handleDeleteHoliday).toBe('function');
    });

    it('holidayYear 기본값은 현재 연도이다', () => {
        const { result } = renderHook(() => useSettings());

        expect(result.current.holidayYear).toBe(new Date().getFullYear());
    });

    it('formatDate 함수가 존재한다', () => {
        const { result } = renderHook(() => useSettings());

        expect(typeof result.current.formatDate).toBe('function');
    });
});
