import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import RecordBulkRegisterModal from '../../components/admin/RecordBulkRegisterModal';
import type { CategoryNode } from '../../types/category';

vi.mock('react-hot-toast', () => {
  const fn = Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() });
  return { default: fn };
});

vi.mock('../../lib/api/performance', () => ({
  createBulkAggregate: vi.fn(),
  createBulkIndividual: vi.fn(),
  createBulkPartner: vi.fn(),
}));

const CATEGORIES = [
  { id: 'c1', name: '한글교실', isLeaf: true, isActive: true },
] as unknown as CategoryNode[];

function renderModal() {
  const onClose = vi.fn();
  render(<RecordBulkRegisterModal open onClose={onClose} categories={CATEGORIES} />);
  return { onClose };
}

// fixed inset-0으로 직접 만든 껍데기였다 — Escape·포커스 트랩·포커스 복원·
// 배경 스크롤 잠금이 없었다. common/Modal로 옮기면서 계약을 고정한다.
describe('RecordBulkRegisterModal 접근성', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('Escape로 닫힌다', () => {
    const { onClose } = renderModal();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  it('열리면 표의 첫 입력 요소로 포커스가 간다', () => {
    renderModal();
    act(() => { vi.advanceTimersByTime(60); });

    const first = document.querySelector<HTMLElement>('table select, table input');
    expect(first).not.toBeNull();
    expect(document.activeElement).toBe(first);
  });

  it('dialog 역할과 제목 연결을 갖는다', () => {
    renderModal();
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAccessibleName(/실적 일괄 등록/);
  });
});
