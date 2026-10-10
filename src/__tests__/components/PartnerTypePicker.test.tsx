import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { PartnerTypePicker } from '../../components/admin/PartnerTypePicker';

const TYPES = [
  { id: 't-shop', name: '상가(공항동)' },
  { id: 't-donor', name: '후원처' },
  { id: 't-vol', name: '자원봉사단체' },
];

// 한 단체가 상가이면서 후원처·자원봉사단체이기도 하다 — 여러 개를 고른다(2026-10-10 현장 요청).
describe('PartnerTypePicker', () => {
  it('여러 개를 고를 수 있고, 고른 순서가 아니라 목록 순서로 돌려준다', () => {
    const onChange = vi.fn();
    render(<PartnerTypePicker types={TYPES} value={['t-vol']} onChange={onChange} />);

    fireEvent.click(screen.getByLabelText(/상가\(공항동\)/));

    expect(onChange).toHaveBeenCalledWith(['t-shop', 't-vol']);
  });

  it('고른 것을 다시 누르면 뺀다', () => {
    const onChange = vi.fn();
    render(<PartnerTypePicker types={TYPES} value={['t-shop', 't-donor']} onChange={onChange} />);

    fireEvent.click(screen.getByLabelText(/후원처/));

    expect(onChange).toHaveBeenCalledWith(['t-shop']);
  });

  it('고른 상태가 체크박스로 드러난다(화면 읽기 프로그램용)', () => {
    render(<PartnerTypePicker types={TYPES} value={['t-donor']} onChange={vi.fn()} />);

    expect(screen.getByRole('group', { name: '단체유형' })).toBeInTheDocument();
    expect(screen.getByLabelText(/후원처/)).toBeChecked();
    expect(screen.getByLabelText(/상가\(공항동\)/)).not.toBeChecked();
  });
});
