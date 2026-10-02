import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { StaffForm } from '../../components/admin/StaffForm';

vi.mock('react-hot-toast', () => {
  const fn = Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() });
  return { default: fn };
});

const mockGetUsers = vi.fn();
vi.mock('../../lib/api/users', () => ({
  getUsers: (...a: unknown[]) => mockGetUsers(...a),
}));

const mockCreateBulkRecords = vi.fn();
vi.mock('../../lib/api/performance', () => ({
  createBulkRecords: (...a: unknown[]) => mockCreateBulkRecords(...a),
}));

const USERS = [
  { id: 'u-1', name: '권민지', email: 'a@x.kr', organizationId: 'org-1' },
  { id: 'u-2', name: '김은희', email: 'b@x.kr', organizationId: 'org-1' },
];

function renderForm() {
  const onSaved = vi.fn();
  render(<StaffForm categoryId="cat-1" date="2026-09-15" session={1} onSaved={onSaved} />);
  return { onSaved };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockGetUsers.mockResolvedValue(USERS);
  mockCreateBulkRecords.mockResolvedValue({ added: 2, requested: 2, skipped: 0 });
});

// 개별 입력에는 유료/무료·활동이 있는데 직원 입력에는 없어, 직원 교육 같은 실적에 활동을 적을 수 없었다.
describe('StaffForm — 개별 입력과 같은 유료/무료·활동', () => {
  it('유료/무료와 활동을 체크한 직원 모두에게 붙여 보낸다', async () => {
    renderForm();
    await screen.findByText('권민지');

    fireEvent.click(screen.getByRole('button', { name: '전체 선택' }));
    fireEvent.change(screen.getByLabelText('유료/무료'), { target: { value: 'false' } });
    fireEvent.change(screen.getByLabelText('활동'), { target: { value: '외부 교육 참석' } });
    fireEvent.click(screen.getByRole('button', { name: '2명 등록' }));

    await waitFor(() => expect(mockCreateBulkRecords).toHaveBeenCalledTimes(1));
    const input = mockCreateBulkRecords.mock.calls[0]![0] as { recordType: string; entries: unknown[] };
    expect(input.recordType).toBe('STAFF');
    expect(input.entries).toEqual([
      { participantUserId: 'u-1', isPaid: false, note: '외부 교육 참석' },
      { participantUserId: 'u-2', isPaid: false, note: '외부 교육 참석' },
    ]);
  });

  it('고르지 않으면 유료/무료는 무관(null), 활동은 비운 채(null)로 보낸다', async () => {
    renderForm();
    await screen.findByText('권민지');

    fireEvent.click(screen.getByRole('checkbox', { name: /권민지/ }));
    fireEvent.click(screen.getByRole('button', { name: '1명 등록' }));

    await waitFor(() => expect(mockCreateBulkRecords).toHaveBeenCalled());
    const input = mockCreateBulkRecords.mock.calls[0]![0] as { entries: unknown[] };
    expect(input.entries).toEqual([{ participantUserId: 'u-1', isPaid: null, note: null }]);
  });

  it('등록하고 나면 활동 칸을 비운다', async () => {
    renderForm();
    await screen.findByText('권민지');

    fireEvent.click(screen.getByRole('checkbox', { name: /권민지/ }));
    fireEvent.change(screen.getByLabelText('활동'), { target: { value: '내부 교육' } });
    fireEvent.click(screen.getByRole('button', { name: '1명 등록' }));

    await waitFor(() => expect(screen.getByLabelText('활동')).toHaveValue(''));
  });
});
