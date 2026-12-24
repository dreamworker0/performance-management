import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

// 권한을 주는 화면이 "직원은 어디서 여는지"를 알려 주는지(2026-12-25 의견 B-1).
vi.mock('../../lib/api/users', () => ({
    getRolePermissionTemplates: () => Promise.resolve({}),
    getMobilePermissionTemplates: () => Promise.resolve({}),
    updateRolePermissionTemplates: vi.fn(), updateMobilePermissionTemplates: vi.fn(),
}));
vi.mock('../../lib/api/master', () => ({
    getMasterItems: () => Promise.resolve([]),
    createMasterItem: vi.fn(), updateMasterItem: vi.fn(), deleteMasterItem: vi.fn(),
    MASTER_KIND_LABEL: { 'income-brackets': '소득구분', 'partner-types': '단체유형', teams: '팀' },
}));
vi.mock('../../hooks/useConfirm', () => ({ useConfirm: () => ({ confirm: vi.fn() }) }));

import MasterDataManager from '../../components/admin/MasterDataManager';
import { PermissionsPanel } from '../../components/admin/EmployeeManagerHelpers';
import type { OverridableRole } from '../../types/user';

const GUIDE = /더보기 → 관리 메뉴\(컴퓨터 화면\) 열기/;

function renderPanel(role: OverridableRole) {
    render(<PermissionsPanel employeeId="e-1" employeeRole={role} userOverride={null} orgTemplates={null} onUpdate={vi.fn()} />);
}

describe('권한 설정 화면의 안내', () => {
    it('마스터 데이터 > 직책 권한에 직원이 들어가는 길을 적는다', async () => {
        render(<MasterDataManager />);
        fireEvent.click(screen.getByRole('button', { name: '직책 권한' }));
        expect(await screen.findByText(GUIDE)).toBeInTheDocument();
    });

    it('직원 상세의 권한 설정에도 적고, 기본값을 정하는 탭 이름을 알려 준다', () => {
        renderPanel('employee');
        expect(screen.getByText(GUIDE)).toBeInTheDocument();
        expect(screen.getByText(/“직책 권한” 탭/)).toBeInTheDocument();
    });

    it('팀장은 처음부터 관리자 화면을 쓰므로 안내하지 않는다', () => {
        renderPanel('teamLeader');
        expect(screen.queryByText(GUIDE)).not.toBeInTheDocument();
    });
});
