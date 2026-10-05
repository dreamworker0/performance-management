import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

// 기관 영구 삭제 = 데이터 파기(2026-10-05). 되돌릴 수 없으므로 지워질 건수를 보여주고
// 기관 이름을 그대로 입력해야만 실행한다. 이전 확인창의 "사용자 계정도 함께 삭제" 문구는
// 사실과 달랐다(계정은 소속만 풀린다).
const mockGetOrganizations = vi.fn();
const mockPreview = vi.fn();
const mockPurge = vi.fn();
vi.mock('../../lib/api/organizations', () => ({
    getOrganizations: (...a: unknown[]) => mockGetOrganizations(...a),
    getOrganizationPurgePreview: (...a: unknown[]) => mockPreview(...a),
    permanentDeleteOrganization: (...a: unknown[]) => mockPurge(...a),
    deleteOrganization: vi.fn(),
    restoreOrganization: vi.fn(),
    updateOrganizationById: vi.fn(),
}));
vi.mock('../../lib/api/users', () => ({
    getUsers: vi.fn().mockResolvedValue([]),
    updateUserRole: vi.fn(),
    removeUserFromOrg: vi.fn(),
    restoreUserAccount: vi.fn(),
}));

const mockToast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
vi.mock('react-hot-toast', () => ({ default: mockToast }));

const mockConfirm = vi.fn();
vi.mock('../../hooks/useConfirm', () => ({ useConfirm: () => ({ confirm: mockConfirm }) }));

import OrgManagement from '../../components/superAdmin/OrgManagement';

const ORG = { id: 'o1', name: '행복복지관', status: 'deleted', deletedAt: '2026-09-01T00:00:00.000Z' };
const PREVIEW = {
    id: 'o1', name: '행복복지관', status: 'deleted', alreadyPurged: false, members: 3,
    counts: {
        performanceRecords: 1200, counselingRecords: 40, programEnrollments: 80, clientStatusChanges: 5, clients: 150,
        categories: 30, categoryYearPolicies: 1, partnerOrganizations: 12, partnerTypes: 3, adminDistricts: 10,
        incomeBrackets: 4, teams: 2, performanceChangeLogs: 300,
    },
};

beforeEach(() => {
    vi.clearAllMocks();
    mockGetOrganizations.mockResolvedValue([ORG]);
    mockPreview.mockResolvedValue(PREVIEW);
    mockPurge.mockResolvedValue({ ok: true, removedMembers: 3 });
});

async function clickPermanentDelete() {
    render(<OrgManagement />);
    fireEvent.click(await screen.findByText(/삭제된 기관 \(1\)/));
    fireEvent.click(await screen.findByTitle('영구 삭제'));
    await waitFor(() => expect(mockConfirm).toHaveBeenCalled());
}

describe('기관 영구 삭제(파기) 확인', () => {
    it('지워질 건수와 남는 것을 보여주고, 기관 이름 입력을 요구한다', async () => {
        mockConfirm.mockResolvedValue(false);
        await clickPermanentDelete();

        const opts = mockConfirm.mock.calls[0]![0] as { type: string; message: string; inputLabel: string };
        expect(opts.type).toBe('input');
        expect(opts.inputLabel).toContain('행복복지관');
        expect(opts.message).toContain('이용자(프로필 포함) 150건');
        expect(opts.message).toContain('실적(삭제된 실적 포함) 1,200건');
        expect(opts.message).toContain('직원 계정 3명 — 소속만 풀립니다');
        expect(opts.message).not.toContain('계정도 함께 삭제');
        expect(mockPurge).not.toHaveBeenCalled();
    });

    it('이름이 다르면 실행하지 않는다', async () => {
        mockConfirm.mockResolvedValue('행복복지');
        await clickPermanentDelete();

        await waitFor(() => expect(mockToast.error).toHaveBeenCalledWith('기관 이름이 일치하지 않아 영구 삭제를 취소했습니다.'));
        expect(mockPurge).not.toHaveBeenCalled();
    });

    it('이름이 같으면 파기한다', async () => {
        mockConfirm.mockResolvedValue('행복복지관');
        await clickPermanentDelete();

        await waitFor(() => expect(mockPurge).toHaveBeenCalledWith('o1'));
        expect(mockToast.success).toHaveBeenCalledWith('기관 데이터를 파기했습니다.');
    });

    it('외부 정리가 일부 실패하면 다시 실행하라고 안내한다', async () => {
        mockConfirm.mockResolvedValue('행복복지관');
        mockPurge.mockResolvedValue({ ok: false, removedMembers: 3, externalFailures: ['storage:organizations'] });
        await clickPermanentDelete();

        await waitFor(() => expect(mockToast).toHaveBeenCalledWith(
            expect.stringContaining('한 번 더 실행'), { icon: '⚠️' },
        ));
    });
});
