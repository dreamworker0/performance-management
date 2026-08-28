import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { PerformanceRecord } from '../../types/performance';
import type { CategoryNode } from '../../types/category';

// ── 모킹 ─────────────────────────────────────────────
vi.mock('react-hot-toast', () => ({
  default: { error: vi.fn(), success: vi.fn() },
}));

const mockUpdate = vi.fn();
vi.mock('../../lib/api/performance', () => ({
  updatePerformanceRecord: (...args: unknown[]) => mockUpdate(...args),
}));

import toast from 'react-hot-toast';
import RecordDetailPanel from '../../components/admin/RecordDetailPanel';

// ── 픽스처 ────────────────────────────────────────────
function makeCategory(id: string, name: string): CategoryNode {
  return {
    id,
    organizationId: 'org1',
    fiscalYear: 2026,
    parentId: null,
    level: 1,
    path: `/${name}`,
    name,
    isLeaf: true,
    isActive: true,
    targetCount: null,
    targetUniquePeople: null,
    targetTotalPeople: null,
    isPaid: null,
    assignedUserIds: [],
    assignedTeamIds: [],
    instructorUserIds: [],
    sessionLabels: [],
    extraFieldsDef: null,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
  };
}

const CATEGORIES = [makeCategory('cat-1', '연중노노케어'), makeCategory('cat-2', '지역사회 참여 활동')];

const RECORD: PerformanceRecord = {
  id: 'rec-1',
  organizationId: 'org1',
  categoryId: 'cat-1',
  date: '2026-08-31',
  session: 1,
  recordType: 'INDIVIDUAL',
  clientId: 'client-1',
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
  createdById: 'user-1',
  createdAt: '2026-08-26T09:04:51.000Z',
  client: { id: 'client-1', clientNumber: '3RSM-4Z5W', name: '곽요순', profile: { gender: 'female', birthDate: '1947-01-01' } },
  category: { id: 'cat-1', name: '연중노노케어', path: '/연중노노케어' },
  createdBy: { id: 'user-1', name: '이현민' },
};

function renderPanel(overrides: Partial<Parameters<typeof RecordDetailPanel>[0]> = {}) {
  const onUpdated = vi.fn();
  render(
    <RecordDetailPanel
      record={RECORD}
      categories={CATEGORIES}
      onClose={vi.fn()}
      onDelete={vi.fn()}
      onUpdated={onUpdated}
      {...overrides}
    />,
  );
  return { onUpdated };
}

beforeEach(() => {
  mockUpdate.mockReset();
  vi.mocked(toast.error).mockReset();
  vi.mocked(toast.success).mockReset();
});

describe('RecordDetailPanel 수정', () => {
  it('처음에는 읽기 전용이고 [실적 수정]으로 편집을 시작한다', () => {
    renderPanel();

    expect(screen.queryByLabelText('유료/무료')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /실적 수정/ }));

    expect(screen.getByLabelText('유료/무료')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '저장' })).toBeInTheDocument();
  });

  it('바꾼 값만 PATCH로 보낸다', async () => {
    mockUpdate.mockResolvedValue({ ...RECORD, date: '2026-08-20', isPaid: true });
    const { onUpdated } = renderPanel();

    fireEvent.click(screen.getByRole('button', { name: /실적 수정/ }));
    fireEvent.change(screen.getByLabelText('날짜'), { target: { value: '2026-08-20' } });
    fireEvent.change(screen.getByLabelText('유료/무료'), { target: { value: 'true' } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() => expect(mockUpdate).toHaveBeenCalled());
    // 회차·사업·메모는 건드리지 않았으므로 payload에 없다.
    expect(mockUpdate).toHaveBeenCalledWith('rec-1', { date: '2026-08-20', isPaid: true });
    await waitFor(() => expect(onUpdated).toHaveBeenCalled());
  });

  it('바꾼 값이 없으면 요청하지 않고 편집만 닫는다', async () => {
    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: /실적 수정/ }));
    fireEvent.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() => expect(screen.getByRole('button', { name: /실적 수정/ })).toBeInTheDocument());
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('취소하면 고치던 값이 원래대로 돌아온다', () => {
    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: /실적 수정/ }));
    fireEvent.change(screen.getByLabelText('날짜'), { target: { value: '2026-08-20' } });
    fireEvent.click(screen.getByRole('button', { name: '취소' }));

    fireEvent.click(screen.getByRole('button', { name: /실적 수정/ }));
    expect(screen.getByLabelText('날짜')).toHaveValue('2026-08-31');
  });

  it('서버가 막으면(회계연도 불일치 등) 사유를 그대로 알린다', async () => {
    mockUpdate.mockRejectedValue(new Error('이 사업은 2026년도 트리에 속해 있어 2025년도 일자로는 입력할 수 없습니다.'));
    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: /실적 수정/ }));
    fireEvent.change(screen.getByLabelText('날짜'), { target: { value: '2025-08-20' } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        '이 사업은 2026년도 트리에 속해 있어 2025년도 일자로는 입력할 수 없습니다.',
      ),
    );
    // 실패했으면 편집 상태를 유지해 다시 고칠 수 있어야 한다.
    expect(screen.getByRole('button', { name: '저장' })).toBeInTheDocument();
  });

  it('회차가 0 이하면 요청 전에 막는다', async () => {
    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: /실적 수정/ }));
    fireEvent.change(screen.getByLabelText('회차'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('회차는 1 이상의 숫자여야 합니다.'));
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('단체 실적은 참여 인원수를 고칠 수 있다', async () => {
    const partnerRecord: PerformanceRecord = {
      ...RECORD,
      recordType: 'PARTNER',
      clientId: null,
      client: null,
      partnerId: 'p1',
      partner: { id: 'p1', name: '이웃돕기회' },
      headCount: 10,
    };
    mockUpdate.mockResolvedValue({ ...partnerRecord, headCount: 12 });
    renderPanel({ record: partnerRecord });

    fireEvent.click(screen.getByRole('button', { name: /실적 수정/ }));
    fireEvent.change(screen.getByLabelText('참여 인원수'), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() => expect(mockUpdate).toHaveBeenCalledWith('rec-1', { headCount: 12 }));
  });
});
