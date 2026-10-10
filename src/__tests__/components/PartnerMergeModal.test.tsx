import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import type { Partner } from '../../types/partner';

vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}));

const mockGetPartners = vi.fn();
const mockPreview = vi.fn();
const mockMerge = vi.fn();
vi.mock('../../lib/api/partners', () => ({
  getPartners: (...a: unknown[]) => mockGetPartners(...a),
  previewPartnerMerge: (...a: unknown[]) => mockPreview(...a),
  mergePartners: (...a: unknown[]) => mockMerge(...a),
}));

import { PartnerMergeModal } from '../../components/admin/PartnerMergeModal';

function partner(id: string, name: string, types: string[], over: Partial<Partner> = {}): Partner {
  return {
    id, name, organizationId: 'org1', contactName: null, phone: null, isActive: true,
    createdAt: '', updatedAt: '',
    partnerTypes: types.map((t) => ({ id: t, name: t })),
    ...over,
  };
}

const KEEP = partner('p-keep', '미누플레르', ['상가(공항동)']);
const DUP = partner('p-dup', '미누플레르', ['유관기관']);
const OTHER = partner('p-other', '가나다마트', ['상가(방화2동)']);

const PLAN = {
  keepId: 'p-keep', mergeId: 'p-dup', keepName: '미누플레르', mergeName: '미누플레르',
  performanceRecordsMoved: 4, performanceRecordsDropped: 1,
  typesAdded: [{ id: '유관기관', name: '유관기관' }], fieldsFilled: ['phone'],
};

function renderModal() {
  const onClose = vi.fn();
  const onMerged = vi.fn();
  render(<PartnerMergeModal keep={KEEP} onClose={onClose} onMerged={onMerged} />);
  return { onClose, onMerged };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockGetPartners.mockResolvedValue([OTHER, KEEP, DUP]);
  mockPreview.mockResolvedValue(PLAN);
  mockMerge.mockResolvedValue(PLAN);
});

// 유형이 하나뿐이던 시절 같은 단체를 유형마다 따로 등록해 둔 것을 하나로 합친다(2026-10-10).
describe('PartnerMergeModal', () => {
  it('지금 단체는 후보에서 빼고, 이름이 같은 단체를 맨 위에 둔다(저절로 고르지는 않는다)', async () => {
    renderModal();

    const group = await screen.findByRole('radiogroup', { name: '합칠 단체' });
    await waitFor(() => expect(within(group).getAllByRole('radio')).toHaveLength(2));
    const labels = within(group).getAllByRole('radio').map((r) => r.closest('label')!.textContent);
    expect(labels[0]).toContain('미누플레르');
    expect(labels[0]).toContain('이름 같음');
    expect(labels[1]).toContain('가나다마트');
    expect(within(group).getAllByRole('radio').every((r) => !(r as HTMLInputElement).checked)).toBe(true);
    // 비활성 단체도 합칠 수 있게 필터 없이 불러온다
    expect(mockGetPartners).toHaveBeenCalledWith();
  });

  it('고르면 미리보기를 보여주기 전까지는 합칠 수 없다', async () => {
    let resolve: (v: typeof PLAN) => void = () => {};
    mockPreview.mockReturnValueOnce(new Promise((r) => { resolve = r; }));
    renderModal();

    fireEvent.click(await screen.findByRole('radio', { name: /미누플레르/ }));
    expect(screen.getByRole('button', { name: '합치기' })).toBeDisabled();

    resolve(PLAN);
    expect(await screen.findByText(/4건/)).toBeInTheDocument();
    expect(screen.getByText(/1건은 남길 쪽 것만 두고/)).toBeInTheDocument();
    expect(screen.getByText(/유형 추가: 유관기관/)).toBeInTheDocument();
    expect(screen.getByText(/빈 칸 채움: 연락처/)).toBeInTheDocument();
    expect(mockPreview).toHaveBeenCalledWith({ keepId: 'p-keep', mergeId: 'p-dup' });
    expect(screen.getByRole('button', { name: '합치기' })).toBeEnabled();
  });

  it('합치면 지금 단체를 남기고, 끝나면 목록을 다시 읽고 창을 닫는다', async () => {
    const { onClose, onMerged } = renderModal();

    fireEvent.click(await screen.findByRole('radio', { name: /미누플레르/ }));
    await screen.findByText(/4건/);
    fireEvent.click(screen.getByRole('button', { name: '합치기' }));

    await waitFor(() => expect(mockMerge).toHaveBeenCalledWith({ keepId: 'p-keep', mergeId: 'p-dup' }));
    await waitFor(() => expect(onMerged).toHaveBeenCalled());
    expect(onClose).toHaveBeenCalled();
  });

  it('미리보기가 겹쳐 도착해도 마지막으로 고른 단체의 것만 보여준다', async () => {
    let resolveFirst: (v: typeof PLAN) => void = () => {};
    mockPreview
      .mockReturnValueOnce(new Promise((r) => { resolveFirst = r; }))
      .mockResolvedValueOnce({ ...PLAN, mergeId: 'p-other', mergeName: '가나다마트', performanceRecordsMoved: 9 });
    renderModal();

    fireEvent.click(await screen.findByRole('radio', { name: /미누플레르/ }));
    fireEvent.click(screen.getByRole('radio', { name: /가나다마트/ }));
    expect(await screen.findByText(/9건/)).toBeInTheDocument();

    resolveFirst(PLAN);
    await waitFor(() => expect(screen.queryByText(/4건/)).not.toBeInTheDocument());
    expect(screen.getByText(/9건/)).toBeInTheDocument();
  });
});
