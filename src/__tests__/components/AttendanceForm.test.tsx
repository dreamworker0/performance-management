import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { AttendanceForm } from '../../components/admin/AttendanceForm';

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
const ENROLLMENTS = [
  { id: 'e1', clientId: 'c1', defaultIsPaid: true, client: { name: '권민지', clientNumber: 'GYWD-78BR' } },
  { id: 'e2', clientId: 'c2', defaultIsPaid: false, client: { name: '김유빈', clientNumber: 'KRM9-U74S' } },
  { id: 'e3', clientId: 'c3', defaultIsPaid: null, client: { name: '나재현', clientNumber: 'DDSQ-FBGG' } },
];

function renderForm() {
  const onSaved = vi.fn();
  render(<AttendanceForm categoryId="cat-1" date="2026-09-16" session={1} onSaved={onSaved} />);
  return { onSaved };
}

async function checkAll() {
  await screen.findByText('권민지');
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
    await screen.findByText('권민지');

    const options = Array.from(
      screen.getByLabelText('유료/무료').querySelectorAll('option'),
    ).map((o) => o.textContent);
    expect(options).toEqual(['명단 기준', '무료', '유료']);
  });
});
