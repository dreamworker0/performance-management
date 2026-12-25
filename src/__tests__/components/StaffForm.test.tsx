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
const mockGetPerformanceRecords = vi.fn();
vi.mock('../../lib/api/performance', () => ({
  createBulkRecords: (...a: unknown[]) => mockCreateBulkRecords(...a),
  getPerformanceRecords: (...a: unknown[]) => mockGetPerformanceRecords(...a),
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
  mockGetPerformanceRecords.mockResolvedValue([]);
});

// 개별 입력에는 활동이 있는데 직원 입력에는 없어, 직원 교육 같은 실적에 활동을 적을 수 없었다.
describe('StaffForm — 활동', () => {
  // 직원 실적은 통계·일괄 수정에서 유료/무료를 쓰지 않는다. 골라도 쓰이지 않는 칸이라 뺐다(2026-12-25).
  it('유료/무료 칸을 보여 주지 않는다', async () => {
    renderForm();
    await screen.findByText('권민지');
    expect(screen.queryByLabelText('유료/무료')).not.toBeInTheDocument();
  });

  it('활동을 체크한 직원 모두에게 붙여 보낸다', async () => {
    renderForm();
    await screen.findByText('권민지');

    fireEvent.click(screen.getByRole('button', { name: '전체 선택' }));
    fireEvent.change(screen.getByLabelText('활동'), { target: { value: '외부 교육 참석' } });
    fireEvent.click(screen.getByRole('button', { name: '2명 등록' }));

    await waitFor(() => expect(mockCreateBulkRecords).toHaveBeenCalledTimes(1));
    const input = mockCreateBulkRecords.mock.calls[0]![0] as { recordType: string; entries: unknown[] };
    expect(input.recordType).toBe('STAFF');
    expect(input.entries).toEqual([
      { participantUserId: 'u-1', isPaid: null, note: '외부 교육 참석' },
      { participantUserId: 'u-2', isPaid: null, note: '외부 교육 참석' },
    ]);
  });

  it('활동을 적지 않으면 비운 채(null)로 보낸다', async () => {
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

// 기관 양식에 "세부선택(직원교육)"·"교육시간(직원교육)" 칸이 있어 시간을 합산해 평가에 낸다(2026-12 요청).
describe('StaffForm — 교육 시간·교육 구분', () => {
  it('적은 시간·구분을 체크한 직원 모두에게 같이 붙여 보낸다', async () => {
    renderForm();
    await screen.findByText('권민지');

    fireEvent.click(screen.getByRole('button', { name: '전체 선택' }));
    fireEvent.change(screen.getByLabelText('교육 시간(시간)'), { target: { value: '1.5' } });
    fireEvent.change(screen.getByLabelText('교육 구분'), { target: { value: ' 학습모임 ' } });
    fireEvent.click(screen.getByRole('button', { name: '2명 등록' }));

    await waitFor(() => expect(mockCreateBulkRecords).toHaveBeenCalledTimes(1));
    const input = mockCreateBulkRecords.mock.calls[0]![0] as { entries: Array<Record<string, unknown>> };
    expect(input.entries.map((e) => e.extraValues)).toEqual([
      { eduHours: 1.5, eduTopic: '학습모임' },
      { eduHours: 1.5, eduTopic: '학습모임' },
    ]);
  });

  it('시간만 적으면 시간만 보낸다', async () => {
    renderForm();
    await screen.findByText('권민지');

    fireEvent.click(screen.getByText('권민지'));
    fireEvent.change(screen.getByLabelText('교육 시간(시간)'), { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: '1명 등록' }));

    await waitFor(() => expect(mockCreateBulkRecords).toHaveBeenCalledTimes(1));
    const input = mockCreateBulkRecords.mock.calls[0]![0] as { entries: Array<Record<string, unknown>> };
    expect(input.entries[0].extraValues).toEqual({ eduHours: 4 });
  });

  it.each(['0', '25', '-1'])('시간이 0 이하이거나 24를 넘으면(%s) 보내지 않고 알린다', async (value) => {
    const toast = (await import('react-hot-toast')).default as unknown as { error: ReturnType<typeof vi.fn> };
    renderForm();
    await screen.findByText('권민지');

    fireEvent.click(screen.getByText('권민지'));
    fireEvent.change(screen.getByLabelText('교육 시간(시간)'), { target: { value } });
    fireEvent.click(screen.getByRole('button', { name: '1명 등록' }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('교육 시간은 0보다 크고 24시간 이하로 적어 주세요.'));
    expect(mockCreateBulkRecords).not.toHaveBeenCalled();
  });

  it('예전에 쓴 교육 구분을 고를 수 있게 보여 준다 — 표기가 흩어지지 않게', async () => {
    mockGetPerformanceRecords.mockResolvedValue([
      { id: 'r1', extraValues: { eduTopic: '통합돌봄' } },
      { id: 'r2', extraValues: { eduTopic: '학습모임' } },
      { id: 'r3', extraValues: { eduTopic: '통합돌봄' } },
      { id: 'r4', extraValues: null },
    ]);
    renderForm();

    await waitFor(() => {
      const options = Array.from(document.querySelectorAll('datalist option')).map((o) => (o as HTMLOptionElement).value);
      expect(options).toEqual(['통합돌봄', '학습모임']);
    });
    expect(mockGetPerformanceRecords).toHaveBeenCalledWith({ recordType: 'STAFF', limit: '500' });
  });
});
