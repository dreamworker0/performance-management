import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import CategoryBulkEditModal from '../../components/admin/CategoryBulkEditModal';

vi.mock('react-hot-toast', () => {
  const fn = Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() });
  return { default: fn };
});

vi.mock('../../lib/api/users', () => ({
  getUsers: vi.fn().mockResolvedValue([]),
}));
vi.mock('../../lib/api/master', () => ({
  getMasterItems: vi.fn().mockResolvedValue([]),
}));

function renderModal() {
  const onSubmit = vi.fn();
  const onClose = vi.fn();
  render(
    <CategoryBulkEditModal
      open
      count={5}
      submitting={false}
      onClose={onClose}
      onSubmit={onSubmit}
    />,
  );
  return { onSubmit, onClose };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('CategoryBulkEditModal — 목표치는 일괄 수정 대상이 아니다', () => {
  it('목표 회수·실인원·연인원 입력이 없다', () => {
    renderModal();

    expect(screen.queryByText('목표 회수')).not.toBeInTheDocument();
    expect(screen.queryByText('목표 실인원')).not.toBeInTheDocument();
    expect(screen.queryByText('목표 연인원')).not.toBeInTheDocument();
    expect(screen.queryAllByRole('spinbutton')).toHaveLength(0);
  });

  it('무료/유료·활성 상태·담당자는 그대로 일괄 수정할 수 있다', () => {
    renderModal();

    expect(screen.getByText('무료 / 유료')).toBeInTheDocument();
    expect(screen.getByText('활성 상태')).toBeInTheDocument();
    expect(screen.getByText('담당자')).toBeInTheDocument();
  });

  it('제출 patch에 목표치 필드가 실리지 않는다', () => {
    const { onSubmit } = renderModal();

    fireEvent.click(screen.getByRole('button', { name: '유료' }));
    fireEvent.click(screen.getByRole('button', { name: '5개 사업 수정' }));

    expect(onSubmit).toHaveBeenCalledWith({ isPaid: true });
  });
});
