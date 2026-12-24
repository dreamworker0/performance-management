import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

// 단체 화면의 버튼이 서버 권한과 같은지(2026-12-25 의견 B-1).

const auth = { role: 'admin', permission: 'write' };
vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({
    userData: { role: auth.role, organizationId: 'org-1' },
    isSuperAdmin: false,
    getPagePermission: () => auth.permission,
  }),
}));
vi.mock('../../lib/api/partners', () => ({
  getPartners: () => Promise.resolve([{
    id: 'p-1', name: '서울봉사단', partnerTypes: [{ id: 't-1', name: '봉사단체' }],
    contactName: null, phone: null, isActive: true, createdAt: '2026-01-01', updatedAt: '2026-01-01',
  }]),
  createPartner: vi.fn(), updatePartner: vi.fn(), deletePartner: vi.fn(),
}));
vi.mock('../../lib/api/master', () => ({
  getMasterItems: () => Promise.resolve([{ id: 't-1', name: '봉사단체' }]),
}));
vi.mock('../../hooks/useConfirm', () => ({ useConfirm: () => ({ confirm: vi.fn() }) }));

import PartnerManager from '../../components/admin/PartnerManager';

async function openDetail(role: string, permission: string) {
  auth.role = role;
  auth.permission = permission;
  render(<PartnerManager />);
  fireEvent.click(await screen.findByRole('button', { name: /서울봉사단/ }));
}
const has = (name: RegExp) => screen.queryByRole('button', { name }) !== null;

beforeEach(() => localStorage.clear());

describe('PartnerManager — 권한별 버튼', () => {
  it.each([
    // 역할, 권한, 등록·수정, 합치기·삭제
    ['admin', 'write', true, true],
    ['teamLeader', 'write', true, false],
    ['employee', 'write', true, false],
    ['employee', 'read', false, false],
  ])('%s (%s): 등록·수정 %s, 합치기·삭제 %s', async (role, permission, write, manage) => {
    await openDetail(role, permission);
    expect(has(/신규 등록/)).toBe(write);
    expect(has(/정보 수정/)).toBe(write);
    expect(has(/다른 단체와 합치기/)).toBe(manage);
    expect(has(/단체 삭제/)).toBe(manage);
  });
});
