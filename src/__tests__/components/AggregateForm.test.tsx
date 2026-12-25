import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const mockCreate = vi.fn();
vi.mock('../../lib/api/performance', () => ({ createPerformanceRecord: (...a: unknown[]) => mockCreate(...a) }));
vi.mock('react-hot-toast', () => ({ default: { error: vi.fn(), success: vi.fn() } }));

import { AggregateForm } from '../../components/admin/AggregateForm';

describe('AggregateForm — 성별 미상', () => {
  beforeEach(() => mockCreate.mockReset().mockResolvedValue({ id: 'r1' }));

  it('무료·유료 미상을 합계에 더해 저장한다', async () => {
    const onSaved = vi.fn();
    render(<AggregateForm categoryId="c1" date="2026-12-25" session={1} onSaved={onSaved} />);

    const inputs = screen.getAllByRole('spinbutton');
    expect(inputs).toHaveLength(6);
    // 화면 순서: 무료 남·여·미상, 유료 남·여·미상
    fireEvent.change(inputs[0]!, { target: { value: '2' } });
    fireEvent.change(inputs[2]!, { target: { value: '30' } });
    fireEvent.change(inputs[5]!, { target: { value: '5' } });
    expect(screen.getByText('37명')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '등록' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(mockCreate).toHaveBeenCalledWith(expect.objectContaining({
      freeMaleCount: 2, freeFemaleCount: 0, freeUnknownCount: 30, paidMaleCount: 0, paidFemaleCount: 0, paidUnknownCount: 5,
    }));
  });
});
