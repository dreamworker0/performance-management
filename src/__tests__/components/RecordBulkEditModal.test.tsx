/**
 * RecordBulkEditModal — 선택한 실적의 날짜·회차를 한 번에 고치는 모달
 *
 * 일괄 등록으로 넣은 50건의 회차를 잘못 골랐을 때 하나씩 눌러 고쳐야 했다(2026-09-11 현장 제보).
 * 체크한 항목만 payload에 담기는지가 이 화면의 핵심 계약이다 —
 * 빈 칸을 "안 바꿈"으로 쓰면 활동을 비우는 것과 구별되지 않는다.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import RecordBulkEditModal from '../../components/admin/RecordBulkEditModal';
import type { PerformanceRecord, RecordType } from '../../types/performance';

vi.mock('react-hot-toast', () => {
  const fn = Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() });
  return { default: fn };
});

function makeRecord(over: Partial<PerformanceRecord> = {}): PerformanceRecord {
  return {
    id: 'rec1',
    organizationId: 'org1',
    categoryId: 'cat1',
    date: '2026-09-10',
    session: 1,
    recordType: 'ATTENDANCE' as RecordType,
    clientId: 'cli1',
    participantUserId: null,
    partnerId: null,
    headCount: null,
    freeMaleCount: null,
    freeFemaleCount: null,
    paidMaleCount: null,
    paidFemaleCount: null,
    extraValues: null,
    isPaid: null,
    note: null,
    createdById: 'u1',
    createdAt: '2026-09-10T00:00:00.000Z',
    ...over,
  };
}

function renderModal(over: Partial<React.ComponentProps<typeof RecordBulkEditModal>> = {}) {
  const onSubmit = vi.fn();
  const onClose = vi.fn();
  render(
    <RecordBulkEditModal
      open
      records={[makeRecord(), makeRecord({ id: 'rec2', clientId: 'cli2' })]}
      submitting={false}
      onClose={onClose}
      onSubmit={onSubmit}
      {...over}
    />,
  );
  return { onSubmit, onClose };
}

function check(label: string) {
  fireEvent.click(screen.getByRole('checkbox', { name: label }));
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('RecordBulkEditModal', () => {
  it('아무 항목도 체크하지 않으면 수정 버튼이 눌리지 않는다', () => {
    renderModal();
    expect(screen.getByRole('button', { name: '2건 수정' })).toBeDisabled();
  });

  it('체크한 항목만 보낸다 — 회차만 체크하면 회차만 담긴다', () => {
    const { onSubmit } = renderModal();

    check('회차');
    fireEvent.change(screen.getByLabelText('바꿀 회차'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: '2건 수정' }));

    expect(onSubmit).toHaveBeenCalledWith({ session: 2 });
  });

  it('날짜와 회차를 함께 바꾼다', () => {
    const { onSubmit } = renderModal();

    check('날짜');
    fireEvent.change(screen.getByLabelText('바꿀 날짜'), { target: { value: '2026-09-11' } });
    check('회차');
    fireEvent.change(screen.getByLabelText('바꿀 회차'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: '2건 수정' }));

    expect(onSubmit).toHaveBeenCalledWith({ date: '2026-09-11', session: 3 });
  });

  it('활동을 체크하고 비워 두면 null로 보낸다(활동 지우기)', () => {
    const { onSubmit } = renderModal();

    check('활동');
    fireEvent.click(screen.getByRole('button', { name: '2건 수정' }));

    expect(onSubmit).toHaveBeenCalledWith({ note: null });
  });

  it('체크하지 않은 입력란은 비활성이다', () => {
    renderModal();
    expect(screen.getByLabelText('바꿀 회차')).toBeDisabled();
    check('회차');
    expect(screen.getByLabelText('바꿀 회차')).toBeEnabled();
  });

  it('회차가 1보다 작으면 보내지 않는다', async () => {
    const { onSubmit } = renderModal();
    const toast = (await import('react-hot-toast')).default;

    check('회차');
    fireEvent.change(screen.getByLabelText('바꿀 회차'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: '2건 수정' }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(vi.mocked(toast.error)).toHaveBeenCalled();
  });

  it('유료/무료를 쓰지 않는 유형이 섞이면 그 항목을 감춘다', () => {
    renderModal({
      records: [makeRecord(), makeRecord({ id: 'rec2', recordType: 'AGGREGATE', clientId: null })],
    });
    expect(screen.queryByRole('checkbox', { name: '유료/무료' })).not.toBeInTheDocument();
  });

  it('선택한 실적의 현재 날짜·회차를 보여준다', () => {
    renderModal();
    expect(screen.getByText(/2026-09-10/)).toBeInTheDocument();
    expect(screen.getByText(/1회차/)).toBeInTheDocument();
  });

  it('현재 값이 섞여 있으면 몇 종인지 알려준다', () => {
    renderModal({
      records: [makeRecord(), makeRecord({ id: 'rec2', date: '2026-09-11', clientId: 'cli2' })],
    });
    expect(screen.getByText(/여러 값\(2종\)/)).toBeInTheDocument();
  });
});
