/**
 * ClientDuplicateModal — 중복 이용자 정리.
 *
 * 되돌릴 수 없는 화면이라 안전장치를 테스트로 못 박는다.
 *  · 미리보기를 거치기 전에는 병합 버튼이 나오지 않는다.
 *  · 지워지는 실적 건수를 숨기지 않는다.
 *  · 남길 사람을 바꾸면 앞서 본 미리보기가 무효가 된다.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';

vi.mock('react-hot-toast', () => ({
  default: { success: vi.fn(), error: vi.fn() },
}));

const mockGetGroups = vi.hoisted(() => vi.fn());
const mockPreview = vi.hoisted(() => vi.fn());
const mockMerge = vi.hoisted(() => vi.fn());
vi.mock('../../lib/api/clients', () => ({
  getDuplicateClientGroups: mockGetGroups,
  previewClientMerge: mockPreview,
  mergeClients: mockMerge,
}));

import ClientDuplicateModal from '../../components/admin/ClientDuplicateModal';

const GROUP = {
  name: '홍길동',
  birthDate: '2015-03-02',
  clients: [
    {
      id: 'c1', clientNumber: 'A-0001', name: '홍길동', status: 'active',
      phone: null, createdAt: '2026-01-01', performanceRecordCount: 12, counselingRecordCount: 1,
    },
    {
      id: 'c2', clientNumber: 'A-0042', name: '홍길동', status: 'active',
      phone: '010-1111-2222', createdAt: '2026-05-01', performanceRecordCount: 3, counselingRecordCount: 0,
    },
  ],
};

const PLAN = {
  keepId: 'c1',
  mergeIds: ['c2'],
  performanceRecordsMoved: 2,
  performanceRecordsDropped: 1,
  collisions: [{ categoryId: 'cat1', date: '2026-06-01', session: 1 }],
  counselingRecordsMoved: 0,
  enrollmentsMoved: 1,
  enrollmentsDropped: 0,
  statusChangesMoved: 0,
  profileFieldsFilled: ['phone'],
};

function open() {
  return render(<ClientDuplicateModal open onClose={vi.fn()} onMerged={vi.fn()} />);
}

beforeEach(() => {
  vi.clearAllMocks();
  mockGetGroups.mockResolvedValue({ groups: [GROUP] });
  mockPreview.mockResolvedValue(PLAN);
  mockMerge.mockResolvedValue(PLAN);
});

describe('중복 목록', () => {
  it('이름·생년월일과 각자의 기록 수를 보여준다', async () => {
    open();

    expect(await screen.findByText('홍길동')).toBeInTheDocument();
    expect(screen.getByText('2015-03-02')).toBeInTheDocument();
    expect(screen.getByText(/실적 12건 · 상담 1건/)).toBeInTheDocument();
    expect(screen.getByText(/실적 3건 · 상담 0건/)).toBeInTheDocument();
  });

  it('기록이 많은 쪽을 남길 후보로 제안한다 — 옮길 것이 가장 적어진다', async () => {
    open();
    await screen.findByText('홍길동');

    const radios = screen.getAllByRole('radio') as HTMLInputElement[];
    expect(radios[0]!.checked).toBe(true);   // A-0001, 실적 12건
    expect(radios[1]!.checked).toBe(false);
  });

  it('중복이 없으면 그렇게 말한다', async () => {
    mockGetGroups.mockResolvedValue({ groups: [] });
    open();

    expect(await screen.findByText(/이름·생년월일이 같은 이용자가 없습니다/)).toBeInTheDocument();
  });
});

describe('되돌릴 수 없는 작업의 안전장치', () => {
  it('미리보기 전에는 병합 버튼이 없다', async () => {
    open();
    await screen.findByText('홍길동');

    expect(screen.queryByRole('button', { name: /병합 \(되돌릴 수 없음\)/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /어떻게 되는지 보기/ })).toBeInTheDocument();
  });

  it('미리보기를 보고 나서야 병합 버튼이 나온다', async () => {
    open();
    await screen.findByText('홍길동');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /어떻게 되는지 보기/ }));
    });

    expect(mockPreview).toHaveBeenCalledWith({ keepId: 'c1', mergeIds: ['c2'] });
    expect(await screen.findByRole('button', { name: /1건 병합 \(되돌릴 수 없음\)/ })).toBeInTheDocument();
    // 미리보기만으로는 아무것도 바뀌지 않는다.
    expect(mockMerge).not.toHaveBeenCalled();
  });

  it('지워지는 실적 건수를 숨기지 않는다', async () => {
    open();
    await screen.findByText('홍길동');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /어떻게 되는지 보기/ }));
    });

    expect(await screen.findByText(/실적 1건은\s*한 건만 남고 나머지가 지워집니다/)).toBeInTheDocument();
    expect(screen.getByText('실적 2건 이동')).toBeInTheDocument();
  });

  it('남길 사람을 바꾸면 앞서 본 미리보기가 무효가 된다', async () => {
    open();
    await screen.findByText('홍길동');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /어떻게 되는지 보기/ }));
    });
    expect(await screen.findByRole('button', { name: /병합 \(되돌릴 수 없음\)/ })).toBeInTheDocument();

    // 다른 사람을 남기기로 바꾼다 — 옮겨질 내용이 달라지므로 다시 봐야 한다.
    fireEvent.click(screen.getAllByRole('radio')[1]!);

    expect(screen.queryByRole('button', { name: /병합 \(되돌릴 수 없음\)/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /어떻게 되는지 보기/ })).toBeInTheDocument();
  });
});

describe('병합 실행', () => {
  it('고른 남길 사람과 나머지로 병합을 부른다', async () => {
    open();
    await screen.findByText('홍길동');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /어떻게 되는지 보기/ }));
    });
    await act(async () => {
      fireEvent.click(await screen.findByRole('button', { name: /병합 \(되돌릴 수 없음\)/ }));
    });

    expect(mockMerge).toHaveBeenCalledWith({ keepId: 'c1', mergeIds: ['c2'] });
  });

  it('병합 뒤 목록을 다시 부르고 상위에 알린다', async () => {
    const onMerged = vi.fn();
    render(<ClientDuplicateModal open onClose={vi.fn()} onMerged={onMerged} />);
    await screen.findByText('홍길동');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /어떻게 되는지 보기/ }));
    });
    await act(async () => {
      fireEvent.click(await screen.findByRole('button', { name: /병합 \(되돌릴 수 없음\)/ }));
    });

    await waitFor(() => expect(onMerged).toHaveBeenCalled());
    // 최초 1회 + 병합 후 1회
    expect(mockGetGroups).toHaveBeenCalledTimes(2);
  });

  it('종결된 이용자는 병합 대상에 넣지 않는다 — 이미 정리된 것이다', async () => {
    mockGetGroups.mockResolvedValue({
      groups: [{
        ...GROUP,
        clients: [
          GROUP.clients[0]!,
          { ...GROUP.clients[1]!, status: 'closed' },
        ],
      }],
    });
    open();
    await screen.findByText('홍길동');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /어떻게 되는지 보기/ }));
    });

    // 활성이 하나뿐이라 옮길 대상이 없다 → 미리보기 자체를 부르지 않는다.
    expect(mockPreview).not.toHaveBeenCalled();
  });
});
