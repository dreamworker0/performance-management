import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { AttendanceForm } from '../../components/admin/AttendanceForm';
import { useConfirmStore } from '../../store/useConfirmStore';

vi.mock('react-hot-toast', () => {
  const fn = Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() });
  return { default: fn };
});

const mockGetEnrollments = vi.fn();
const mockCreateBulkRecords = vi.fn();
vi.mock('../../lib/api/performance', () => ({
  getEnrollments: (...a: unknown[]) => mockGetEnrollments(...a),
  createBulkRecords: (...a: unknown[]) => mockCreateBulkRecords(...a),
}));

// 명단에 적힌 기본값이 서로 다른 세 명 — 덮어쓰기 전후를 구분해 볼 수 있다.
// 앞의 둘은 이름이 같은 동명이인이다(생년월일만 다르다).
const ENROLLMENTS = [
  {
    id: 'e1',
    clientId: 'c1',
    defaultIsPaid: true,
    client: {
      name: '한영숙',
      clientNumber: 'GYWD-78BR',
      profile: { gender: 'female', birthDate: '1960-02-15T00:00:00.000Z', phone: null },
    },
  },
  {
    id: 'e2',
    clientId: 'c2',
    defaultIsPaid: false,
    client: {
      name: '한영숙',
      clientNumber: 'KRM9-U74S',
      profile: { gender: 'female', birthDate: '1971-03-09T00:00:00.000Z', phone: null },
    },
  },
  {
    id: 'e3',
    clientId: 'c3',
    defaultIsPaid: null,
    client: { name: '나재현', clientNumber: 'DDSQ-FBGG', profile: null },
  },
];

function renderForm() {
  const onSaved = vi.fn();
  render(<AttendanceForm categoryId="cat-1" date="2026-09-16" session={1} onSaved={onSaved} />);
  return { onSaved };
}

async function checkAll() {
  await screen.findAllByText('한영숙');
  fireEvent.click(screen.getByRole('button', { name: '전체 선택' }));
}

function sentEntries() {
  const arg = mockCreateBulkRecords.mock.calls[0]![0] as { entries: Array<{ clientId: string; isPaid: boolean | null }> };
  return arg.entries;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockGetEnrollments.mockResolvedValue(ENROLLMENTS);
  mockCreateBulkRecords.mockResolvedValue({ added: 3, requested: 3 });
});

describe('AttendanceForm — 유료/무료 선택', () => {
  it('기본은 명단 기준 — 각자의 기본값을 그대로 보낸다', async () => {
    renderForm();
    await checkAll();
    fireEvent.click(screen.getByRole('button', { name: '3명 출석 일괄 등록' }));

    await waitFor(() => expect(mockCreateBulkRecords).toHaveBeenCalled());
    expect(sentEntries().map((e) => e.isPaid)).toEqual([true, false, null]);
  });

  it('무료를 고르면 명단 기본값과 무관하게 모두 무료로 보낸다', async () => {
    renderForm();
    await checkAll();
    fireEvent.change(screen.getByLabelText('유료/무료'), { target: { value: 'false' } });
    fireEvent.click(screen.getByRole('button', { name: '3명 출석 일괄 등록' }));

    await waitFor(() => expect(mockCreateBulkRecords).toHaveBeenCalled());
    expect(sentEntries().map((e) => e.isPaid)).toEqual([false, false, false]);
  });

  it('유료를 고르면 모두 유료로 보낸다', async () => {
    renderForm();
    await checkAll();
    fireEvent.change(screen.getByLabelText('유료/무료'), { target: { value: 'true' } });
    fireEvent.click(screen.getByRole('button', { name: '3명 출석 일괄 등록' }));

    await waitFor(() => expect(mockCreateBulkRecords).toHaveBeenCalled());
    expect(sentEntries().map((e) => e.isPaid)).toEqual([true, true, true]);
  });

  it('개별 입력과 같은 세 가지를 고를 수 있다', async () => {
    renderForm();
    await screen.findAllByText('한영숙');

    const options = Array.from(
      screen.getByLabelText('유료/무료').querySelectorAll('option'),
    ).map((o) => o.textContent);
    expect(options).toEqual(['명단 기준', '무료', '유료']);
  });
});

describe('AttendanceForm — 명단에서 사람 가리기', () => {
  it('이름 아래에 생년월일을 적는다 — 동명이인을 이용자 코드로 대조하지 않아도 된다', async () => {
    renderForm();
    await screen.findAllByText('한영숙');

    expect(screen.getByText(/1960-02-15/)).toBeInTheDocument();
    expect(screen.getByText(/1971-03-09/)).toBeInTheDocument();
  });

  it('이용자 코드도 그대로 남긴다', async () => {
    renderForm();
    await screen.findAllByText('한영숙');

    expect(screen.getByText(/GYWD-78BR/)).toBeInTheDocument();
    expect(screen.getByText(/KRM9-U74S/)).toBeInTheDocument();
  });

  it('생년월일이 없는 사람은 이용자 코드만 적는다', async () => {
    renderForm();
    await screen.findByText('나재현');

    expect(screen.getByText('DDSQ-FBGG')).toBeInTheDocument();
  });
});

describe('AttendanceForm — 사업에 정한 유료/무료', () => {
  it('명단 값이 비어 있는 사람만 사업 값을 따른다', async () => {
    render(<AttendanceForm categoryId="cat-1" categoryIsPaid date="2026-09-16" session={1} onSaved={vi.fn()} />);
    await checkAll();
    expect(screen.getByRole('option', { name: '명단 기준 (비어 있으면 유료)' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '3명 출석 일괄 등록' }));

    await waitFor(() => expect(mockCreateBulkRecords).toHaveBeenCalled());
    expect(sentEntries().map((e) => e.isPaid)).toEqual([true, false, true]);
  });
});

describe('AttendanceForm — 이미 실적이 있는 이용자', () => {
  const DUPLICATED = {
    added: 1, requested: 3, skipped: 0,
    duplicates: [{ clientId: 'c1', nextSession: 2 }, { clientId: 'c3', nextSession: 3 }],
  };

  async function submitWithDuplicates() {
    const { onSaved } = renderForm();
    await checkAll();
    fireEvent.click(screen.getByRole('button', { name: '3명 출석 일괄 등록' }));
    await waitFor(() => expect(useConfirmStore.getState().open).toBe(true));
    return { onSaved };
  }

  it('누가 빠졌는지 이름으로 알리고, 동명이인은 생년월일로 가린다', async () => {
    mockCreateBulkRecords.mockResolvedValueOnce(DUPLICATED);
    await submitWithDuplicates();

    const { message, confirmText, cancelText } = useConfirmStore.getState().options;
    expect(message).toContain('한영숙(1960-02-15) → 2회차');
    expect(message).toContain('나재현 → 3회차');
    expect([confirmText, cancelText]).toEqual(['다음 회차로 등록', '빼고 마치기']);
    act(() => useConfirmStore.getState().handleCancel());
  });

  it('다음 회차를 고르면 사람마다 비어 있는 회차로 보낸다', async () => {
    mockCreateBulkRecords
      .mockResolvedValueOnce(DUPLICATED)
      .mockResolvedValue({ added: 1, requested: 1, skipped: 0 });
    const { onSaved } = await submitWithDuplicates();
    act(() => useConfirmStore.getState().handleConfirm());

    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(true));
    const retries = mockCreateBulkRecords.mock.calls.slice(1).map(([a]) => a);
    expect(retries).toEqual([
      expect.objectContaining({ session: 2, entries: [{ clientId: 'c1', isPaid: true }] }),
      expect.objectContaining({ session: 3, entries: [{ clientId: 'c3', isPaid: null }] }),
    ]);
  });

  it('빼고 마치면 더 보내지 않는다', async () => {
    mockCreateBulkRecords.mockResolvedValueOnce(DUPLICATED);
    const { onSaved } = await submitWithDuplicates();
    act(() => useConfirmStore.getState().handleCancel());

    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(true));
    expect(mockCreateBulkRecords).toHaveBeenCalledTimes(1);
  });

  it('모두 이미 등록돼 있어 빼고 마치면 저장됐다고 알리지 않는다', async () => {
    mockCreateBulkRecords.mockResolvedValueOnce({ ...DUPLICATED, added: 0 });
    const { onSaved } = await submitWithDuplicates();
    act(() => useConfirmStore.getState().handleCancel());

    await waitFor(() => expect(screen.getByRole('button', { name: '0명 출석 일괄 등록' })).toBeInTheDocument());
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('다음 회차 등록에 실패한 사람은 체크된 채로 남기고 창을 닫지 않는다', async () => {
    mockCreateBulkRecords
      .mockResolvedValueOnce(DUPLICATED)
      .mockResolvedValueOnce({ added: 1, requested: 1, skipped: 0 })
      .mockRejectedValueOnce(new Error('서버 오류'));
    const { onSaved } = await submitWithDuplicates();
    act(() => useConfirmStore.getState().handleConfirm());

    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(false));
    expect(screen.getByRole('button', { name: '1명 출석 일괄 등록' })).toBeInTheDocument();
  });
});
