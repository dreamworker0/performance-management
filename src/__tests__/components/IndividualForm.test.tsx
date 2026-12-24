import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import type { ClientListItem } from '../../types/client';

// ── 모킹 ─────────────────────────────────────────────
// react-hot-toast
vi.mock('react-hot-toast', () => ({
  default: {
    error: vi.fn(),
    success: vi.fn(),
  },
}));

// useConfirm (회차 자동 조정 확인 다이얼로그)
const mockConfirm = vi.fn();
vi.mock('../../hooks/useConfirm', () => ({
  useConfirm: () => ({ confirm: mockConfirm }),
}));

// 이용자 검색 API
const mockGetClients = vi.fn();
vi.mock('../../lib/api/clients', () => ({
  getClients: (...args: unknown[]) => mockGetClients(...args),
}));

// 실적 생성 API
const mockCreatePerformanceRecord = vi.fn();
vi.mock('../../lib/api/performance', () => ({
  createPerformanceRecord: (...args: unknown[]) => mockCreatePerformanceRecord(...args),
}));

import toast from 'react-hot-toast';
import { IndividualForm } from '../../components/admin/IndividualForm';

// ── 픽스처 ────────────────────────────────────────────
const CLIENT_A: ClientListItem = {
  id: 'c1',
  clientNumber: '00000001',
  name: '홍길동',
  status: 'active',
  closedAt: null,
  createdAt: '2026-01-01',
  profile: { gender: 'male', birthDate: '1990-01-01', phone: null },
};

const CLIENT_B: ClientListItem = {
  id: 'c2',
  clientNumber: '00000002',
  name: '김철수',
  status: 'active',
  closedAt: null,
  createdAt: '2026-01-02',
  profile: { gender: 'male', birthDate: '1985-05-05', phone: null },
};

const SEARCH_INPUT = /이름 또는 이용자번호 검색/;

function renderForm(overrides: Partial<React.ComponentProps<typeof IndividualForm>> = {}) {
  const onSaved = vi.fn();
  const props = {
    categoryId: 'cat1',
    date: '2026-07-12',
    session: 1,
    onSaved,
    ...overrides,
  };
  render(<IndividualForm {...props} />);
  return { onSaved };
}

// 검색어 입력 → 디바운스 경과 → getClients 결과 → 첫 결과 선택
async function searchAndSelect(name: string) {
  const input = screen.getByPlaceholderText(SEARCH_INPUT);
  fireEvent.change(input, { target: { value: name } });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(260);
  });
  fireEvent.click(screen.getByText(name));
}

describe('IndividualForm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    mockGetClients.mockResolvedValue({ clients: [CLIENT_A], total: 1, page: 1, limit: 20 });
    mockCreatePerformanceRecord.mockResolvedValue({ id: 'rec-1' });
    mockConfirm.mockResolvedValue(true);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('폼의 기본 요소(검색 입력·유료/무료·메모·등록 버튼)를 렌더링한다', () => {
    renderForm();
    expect(screen.getByPlaceholderText(SEARCH_INPUT)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '등록' })).toBeInTheDocument();
    expect(screen.getByText('계속해서 실적 입력')).toBeInTheDocument();
  });

  it('검색어 입력 시 디바운스 후 getClients를 호출하고 결과를 드롭다운에 표시한다', async () => {
    renderForm();
    const input = screen.getByPlaceholderText(SEARCH_INPUT);

    fireEvent.change(input, { target: { value: '홍길동' } });
    // 디바운스(useClientSearch 기본 250ms) 전에는 호출되지 않는다
    expect(mockGetClients).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(260);
    });

    expect(mockGetClients).toHaveBeenCalledWith(
      { search: '홍길동', status: 'active', page: 1, limit: 20 },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(screen.getByText('홍길동')).toBeInTheDocument();
  });

  it('검색 결과를 선택하면 선택 칩으로 추가되고 검색어가 초기화된다', async () => {
    renderForm();
    await searchAndSelect('홍길동');

    // 칩에 이름과 이용자번호가 표시된다
    expect(screen.getByText('홍길동')).toBeInTheDocument();
    expect(screen.getByText('(00000001)')).toBeInTheDocument();
    // 검색어 입력이 비워진다
    expect(screen.getByPlaceholderText(SEARCH_INPUT)).toHaveValue('');
  });

  it('이용자 미선택 상태로 등록하면 토스트 경고를 띄우고 API를 호출하지 않는다', async () => {
    renderForm();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '등록' }));
    });

    expect(toast.error).toHaveBeenCalledWith('이용자를 한 명 이상 선택해주세요.');
    expect(mockCreatePerformanceRecord).not.toHaveBeenCalled();
    expect(screen.getByText('이용자를 한 명 이상 선택해주세요.')).toBeInTheDocument();
  });

  it('단일 이용자 등록 성공 시 기대한 payload로 createPerformanceRecord를 호출하고 onSaved(true)를 부른다', async () => {
    const { onSaved } = renderForm();
    await searchAndSelect('홍길동');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '등록' }));
    });

    expect(mockCreatePerformanceRecord).toHaveBeenCalledTimes(1);
    expect(mockCreatePerformanceRecord).toHaveBeenCalledWith({
      recordType: 'INDIVIDUAL',
      categoryId: 'cat1',
      date: '2026-07-12',
      session: 1,
      clientId: 'c1',
      isPaid: null,
      note: null,
    });
    expect(toast.success).toHaveBeenCalledWith('1명의 실적이 정상 등록되었습니다.');
    // keepOpen=false 이므로 onSaved(true)로 모달 닫기
    expect(onSaved).toHaveBeenCalledWith(true);
  });

  it('유료/무료·메모 입력값이 payload에 반영된다', async () => {
    renderForm();
    await searchAndSelect('홍길동');

    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'true' } });
    // textbox 두 개(검색 input·메모 textarea) 중 textarea만 선택
    const textarea = screen
      .getAllByRole('textbox')
      .find((el) => el.tagName === 'TEXTAREA') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: '테스트 메모' } });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '등록' }));
    });

    expect(mockCreatePerformanceRecord).toHaveBeenCalledWith(
      expect.objectContaining({ isPaid: true, note: '테스트 메모' })
    );
  });

  it('중복(이미 등록) 실패 시 confirm 후 다음 회차(session+1)로 재시도한다', async () => {
    mockCreatePerformanceRecord
      .mockRejectedValueOnce(new Error('이미 등록된 실적입니다.'))
      .mockResolvedValueOnce({ id: 'rec-retry' });

    const { onSaved } = renderForm();
    await searchAndSelect('홍길동');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '등록' }));
    });

    // 회차 자동 조정 확인 다이얼로그가 떴다
    expect(mockConfirm).toHaveBeenCalledWith(
      expect.objectContaining({ title: '회차 자동 조정 등록' })
    );
    // 1차(session 1) + 2차 재시도(session 2)로 총 2번 호출
    expect(mockCreatePerformanceRecord).toHaveBeenCalledTimes(2);
    expect(mockCreatePerformanceRecord).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ session: 2, clientId: 'c1' })
    );
    // 최종 전원 성공 → 모달 닫기
    expect(onSaved).toHaveBeenCalledWith(true);
  });

  it('중복 confirm을 거부하면 재시도하지 않고 실패 리포트를 표시한다', async () => {
    mockConfirm.mockResolvedValue(false);
    mockCreatePerformanceRecord.mockRejectedValueOnce(new Error('이미 등록된 실적입니다.'));

    const { onSaved } = renderForm();
    await searchAndSelect('홍길동');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '등록' }));
    });

    expect(mockConfirm).toHaveBeenCalled();
    // 재시도 없음 → 1차 호출만
    expect(mockCreatePerformanceRecord).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith('1명의 실적 등록에 실패했습니다.');
    // 리프레시만 하고 모달 유지
    expect(onSaved).toHaveBeenCalledWith(false);
  });

  it('lockedClients가 주어지면 초기 선택 칩으로 표시된다', () => {
    renderForm({ lockedClients: [CLIENT_A, CLIENT_B] });
    expect(screen.getByText('홍길동')).toBeInTheDocument();
    expect(screen.getByText('김철수')).toBeInTheDocument();
    // 2명이면 버튼 라벨이 일괄 등록으로 바뀐다
    expect(screen.getByRole('button', { name: '2명 일괄 등록' })).toBeInTheDocument();
  });
});

// ── 같은 날 같은 이용자를 두 번 등록 (2026-09-06 현장 제보) ────────────
// "같은 날짜에 수업 2번 한 아동을 1번 입력하고 1번 더 입력하려고 검색"했더니
// [추가됨]으로 비활성화돼 선택이 안 됐다. 실제로 두 번 참여했다면 두 건이 맞다.
// 다만 같은 날짜·같은 회차에 같은 사람을 두 번 넣을 수는 없어서(서버가 막는다),
// 두 번째부터 회차를 하나씩 올린다.
// 한 번 고르고 나면 칩과 드롭다운에 같은 이름이 함께 뜬다.
// 그래서 드롭다운 항목만 집어서 누른다.
async function searchAndPickFromDropdown(name: string) {
  const input = screen.getByPlaceholderText(SEARCH_INPUT);
  fireEvent.change(input, { target: { value: name } });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(260);
  });
  const item = screen.getAllByText(name).find((el) => el.closest('.autocomplete-item'));
  if (!item) throw new Error(`${name} 항목이 드롭다운에 없습니다`);
  fireEvent.click(item);
}

describe('IndividualForm — 같은 이용자 두 번 선택', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    mockGetClients.mockResolvedValue({ clients: [CLIENT_A], total: 1, page: 1, limit: 20 });
    mockCreatePerformanceRecord.mockResolvedValue({ id: 'rec-1' });
    mockConfirm.mockResolvedValue(true);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('이미 고른 이용자도 다시 고를 수 있다 (예전에는 비활성화됐다)', async () => {
    renderForm();
    await searchAndPickFromDropdown('홍길동');
    await searchAndPickFromDropdown('홍길동');

    // 칩이 두 개 — 두 번째에는 회차가 적힌다.
    expect(screen.getAllByText('홍길동')).toHaveLength(2);
    expect(screen.getByText('2회차')).toBeInTheDocument();
  });

  it('두 번째 선택은 다음 회차로 등록된다', async () => {
    renderForm({ session: 1 });
    await searchAndPickFromDropdown('홍길동');
    await searchAndPickFromDropdown('홍길동');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /등록/ }));
    });

    const sessions = mockCreatePerformanceRecord.mock.calls.map((c) => (c[0] as { session: number }).session);
    expect(sessions).toEqual([1, 2]);
    // 같은 사람이지만 두 건이다 — 연인원 2, 실인원 1이 된다.
    const ids = mockCreatePerformanceRecord.mock.calls.map((c) => (c[0] as { clientId: string }).clientId);
    expect(ids).toEqual(['c1', 'c1']);
  });

  it('시작 회차가 3이면 두 번째는 4회차다', async () => {
    renderForm({ session: 3 });
    await searchAndPickFromDropdown('홍길동');
    await searchAndPickFromDropdown('홍길동');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /등록/ }));
    });

    const sessions = mockCreatePerformanceRecord.mock.calls.map((c) => (c[0] as { session: number }).session);
    expect(sessions).toEqual([3, 4]);
  });

  it('검색 목록이 몇 회차로 들어갈지 미리 알려준다', async () => {
    renderForm({ session: 1 });
    await searchAndPickFromDropdown('홍길동');

    const input = screen.getByPlaceholderText(SEARCH_INPUT);
    fireEvent.change(input, { target: { value: '홍길동' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(260);
    });

    expect(screen.getByText(/추가됨 · 누르면 2회차/)).toBeInTheDocument();
  });

  it('두 번 고른 뒤 하나만 빼면 나머지는 원래 회차로 돌아온다', async () => {
    renderForm({ session: 1 });
    await searchAndPickFromDropdown('홍길동');
    await searchAndPickFromDropdown('홍길동');
    expect(screen.getByText('2회차')).toBeInTheDocument();

    // 두 번째 칩의 제외 버튼
    fireEvent.click(screen.getAllByTitle('제외')[1]!);

    expect(screen.getAllByText('홍길동')).toHaveLength(1);
    expect(screen.queryByText('2회차')).not.toBeInTheDocument();
  });
});

describe('IndividualForm — 사업에 정한 유료/무료', () => {
  it.each([[true, 'true'], [false, 'false'], [undefined, 'null']] as const)('%s 이면 %s 로 시작한다', (paid, value) => {
    renderForm({ categoryIsPaid: paid });
    const select = Array.from(document.querySelectorAll('select')).find((s) => s.textContent?.includes('유료'));
    expect(select).toHaveValue(value);
  });
});
