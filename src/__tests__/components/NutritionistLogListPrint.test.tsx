import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

vi.mock('react-hot-toast', () => ({ default: { error: vi.fn(), success: vi.fn() } }));
vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ user: { uid: 'u1' }, userData: { organizationId: 'org-1' } }),
}));
vi.mock('../../hooks/useConfirm', () => ({ useConfirm: () => ({ confirm: vi.fn() }) }));
const orgState = { loading: false };
vi.mock('../../hooks/useMyOrganization', () => ({
  useMyOrganization: () => ({
    organization: orgState.loading ? null : { approvalLine: [{ title: '영양사' }, { title: '관장' }], hideApprovalLine: false },
    loading: orgState.loading,
  }),
}));
const logs = [
  { id: 'a', categoryName: '식사배달', date: '2026-11-02', menu: '카레', photoUrls: [], personnel: '', issues: '', unreceivedReason: '', notes: '' },
  { id: 'b', categoryName: '식사배달', date: '2026-11-30', menu: '돈까스', photoUrls: [], personnel: '', issues: '', unreceivedReason: '', notes: '' },
  { id: 'c', categoryName: '식사배달', date: '2026-10-15', menu: '국수', photoUrls: [], personnel: '', issues: '', unreceivedReason: '', notes: '' },
];
vi.mock('../../lib/api/mealServiceLogs', () => ({
  getMyMealServiceLogs: vi.fn(async () => logs),
  deleteMealServiceLog: vi.fn(),
}));
const printMealLogs = vi.fn(() => true);
vi.mock('../../lib/mealLogPrint', () => ({ printMealLogs: (...a: unknown[]) => printMealLogs(...(a as [])) }));

import NutritionistLogListPage from '../../components/employee/NutritionistLogListPage';

describe('운영일지 목록 — 인쇄', () => {
  beforeEach(() => {
    printMealLogs.mockClear();
    orgState.loading = false;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-20T09:00:00+09:00'));
  });
  afterEach(() => vi.useRealTimers());

  it('고른 달의 일지를 기관 결재 라인으로 한꺼번에 인쇄한다', async () => {
    render(<MemoryRouter><NutritionistLogListPage /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: /2건 인쇄/ }));
    const [opts] = printMealLogs.mock.calls[0] as unknown as [{ logs: { id: string }[]; approvalLine: { title: string }[] }];
    expect(opts.logs.map((l) => l.id).sort()).toEqual(['a', 'b']);
    expect(opts.approvalLine).toEqual([{ title: '영양사' }, { title: '관장' }]);
  });

  it('펼친 일지 한 건만 인쇄할 수 있다', async () => {
    render(<MemoryRouter><NutritionistLogListPage /></MemoryRouter>);
    fireEvent.click(await screen.findByText('돈까스'));
    fireEvent.click(screen.getByRole('button', { name: /^🖨 인쇄$/ }));
    const [opts] = printMealLogs.mock.calls[0] as unknown as [{ logs: { id: string }[] }];
    expect(opts.logs.map((l) => l.id)).toEqual(['b']);
  });

  it('기관 정보를 받기 전에는 인쇄 버튼을 누를 수 없다(결재란 설정을 모른다)', async () => {
    orgState.loading = true;
    render(<MemoryRouter><NutritionistLogListPage /></MemoryRouter>);
    expect(await screen.findByRole('button', { name: /2건 인쇄/ })).toBeDisabled();
  });
});
