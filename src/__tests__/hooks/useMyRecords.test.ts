import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import type { PerformanceRecord } from '../../types/performance';

// ── Mocks ──
vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ user: { uid: 'u1' } }),
}));

// react-hot-toast 모킹 — 기본 export 는 함수이면서 .success/.error 를 갖는다.
// vi.hoisted 로 감싼다 — vi.mock 은 파일 맨 위로 끌어올려지므로 일반 const 는
// 팩토리가 도는 시점에 아직 초기화 전이다(TDZ). 이전 useToast 목은 팩토리가 값을
// 즉시 읽지 않고 호출 시점에 읽어서 우연히 피해 가던 형태였다.
const mockToast = vi.hoisted(() =>
    Object.assign(vi.fn(), {
        success: vi.fn(),
        error: vi.fn(),
        dismiss: vi.fn(),
    }),
);
vi.mock('react-hot-toast', () => ({ default: mockToast }));

const mockConfirm = vi.fn();
vi.mock('../../hooks/useConfirm', () => ({
  useConfirm: () => ({ confirm: mockConfirm }),
}));

const mockGetPerformanceRecords = vi.fn();
const mockDeletePerformanceRecord = vi.fn();
vi.mock('../../lib/api/performance', () => ({
  getPerformanceRecords: (...args: unknown[]) => mockGetPerformanceRecords(...args),
  deletePerformanceRecord: (...args: unknown[]) => mockDeletePerformanceRecord(...args),
}));

import { useMyRecords } from '../../components/employee/hooks/useMyRecords';

// ── Fixture ──
// 공통 필드 헬퍼: 필요한 필드만 오버라이드
function makeRecord(over: Partial<PerformanceRecord>): PerformanceRecord {
  return {
    id: 'x',
    organizationId: 'org1',
    categoryId: 'cat',
    date: '2026-05-10',
    session: 1,
    recordType: 'INDIVIDUAL',
    clientId: null,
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
    createdAt: '2026-05-10T00:00:00Z',
    ...over,
  };
}

const MOCK_RECORDS: PerformanceRecord[] = [
  // PARTNER: headCount 우선 → 10
  makeRecord({
    id: 'rec1',
    recordType: 'PARTNER',
    date: '2026-05-10',
    headCount: 10,
    partnerId: 'ptn1',
    partner: { id: 'ptn1', name: '서울봉사단' },
    category: { id: 'c-a', name: '복지사업', path: '복지사업' },
  }),
  // AGGREGATE: 남 (1+2)=3, 여 (3+4)=7 → 10
  makeRecord({
    id: 'rec2',
    recordType: 'AGGREGATE',
    date: '2026-05-15',
    freeMaleCount: 1,
    paidMaleCount: 2,
    freeFemaleCount: 3,
    paidFemaleCount: 4,
    category: { id: 'c-b', name: '후원', path: '후원' },
  }),
  // INDIVIDUAL: clientId 있음 → 1
  makeRecord({
    id: 'rec3',
    recordType: 'INDIVIDUAL',
    date: '2026-06-20',
    clientId: 'cl1',
    client: { id: 'cl1', clientNumber: 'A1', name: '홍길동' },
    category: { id: 'c-a', name: '복지사업', path: '복지사업' },
    note: '메모테스트',
  }),
  // INDIVIDUAL: clientId 없음, 카운트 없음 → 0
  makeRecord({
    id: 'rec4',
    recordType: 'INDIVIDUAL',
    date: '2026-06-25',
    clientId: null,
    category: { id: 'c-c', name: '상담', path: '상담' },
  }),
  // 다른 사용자 소유 → 제외되어야 함
  makeRecord({
    id: 'rec5',
    recordType: 'PARTNER',
    date: '2026-05-01',
    headCount: 99,
    createdById: 'u2',
    category: { id: 'c-d', name: '타인사업', path: '타인사업' },
  }),
];

describe('useMyRecords', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetPerformanceRecords.mockResolvedValue(MOCK_RECORDS);
    mockDeletePerformanceRecord.mockResolvedValue(undefined);
    mockConfirm.mockResolvedValue(true);
  });

  it('로딩 완료 후 내 소유 실적만 남긴다 (createdById 필터)', async () => {
    const { result } = renderHook(() => useMyRecords());

    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.records).toHaveLength(4);
    expect(result.current.records.map(r => r.id)).not.toContain('rec5');
  });

  it('monthOptions와 categoryOptions를 파생한다', async () => {
    const { result } = renderHook(() => useMyRecords());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.monthOptions).toEqual(['2026-06', '2026-05']);
    expect(result.current.categoryOptions).toEqual(['복지사업', '상담', '후원']);
  });

  it('totalParticipants가 headCount·남녀합·clientId 폴백을 합산한다', async () => {
    const { result } = renderHook(() => useMyRecords());
    await waitFor(() => expect(result.current.loading).toBe(false));

    // 전체(월 필터 해제)에서 10 + 10 + 1 + 0 = 21
    act(() => result.current.setSelectedMonth('all'));

    expect(result.current.finalRecords).toHaveLength(4);
    expect(result.current.totalParticipants).toBe(21);
  });

  it('월 필터(selectedMonth)가 finalRecords와 합계를 좁힌다', async () => {
    const { result } = renderHook(() => useMyRecords());
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.setSelectedMonth('2026-05'));

    // rec1(10) + rec2(10)
    expect(result.current.finalRecords.map(r => r.id).sort()).toEqual(['rec1', 'rec2']);
    expect(result.current.totalParticipants).toBe(20);
  });

  it('카테고리 필터(selectedCategory)가 finalRecords를 좁힌다', async () => {
    const { result } = renderHook(() => useMyRecords());
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.setSelectedMonth('all'));
    act(() => result.current.setSelectedCategory('복지사업'));

    // rec1(headCount 10) + rec3(clientId 1)
    expect(result.current.finalRecords.map(r => r.id).sort()).toEqual(['rec1', 'rec3']);
    expect(result.current.totalParticipants).toBe(11);
  });

  it('searchQuery로 filteredRecords가 걸러진다 (note/이름/카테고리 매칭)', async () => {
    const { result } = renderHook(() => useMyRecords());
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.setSelectedMonth('all'));
    act(() => result.current.setSearchQuery('메모테스트'));

    expect(result.current.finalRecords.map(r => r.id)).toEqual(['rec3']);

    // 검색어에 매칭되는 이름
    act(() => result.current.setSearchQuery('서울봉사단'));
    expect(result.current.finalRecords.map(r => r.id)).toEqual(['rec1']);
  });

  it('handleToggleSearch가 검색창을 토글하고 닫을 때 검색어를 비운다', async () => {
    const { result } = renderHook(() => useMyRecords());
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.setSearchQuery('무언가'));
    act(() => result.current.handleToggleSearch());
    expect(result.current.showSearch).toBe(true);

    // 닫으면 검색어 초기화
    act(() => result.current.handleToggleSearch());
    expect(result.current.showSearch).toBe(false);
    expect(result.current.searchQuery).toBe('');
  });

  it('handleDelete: confirm 승인 시 API 호출 후 목록에서 제거된다', async () => {
    const { result } = renderHook(() => useMyRecords());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.handleDelete('rec1');
    });

    expect(mockConfirm).toHaveBeenCalled();
    expect(mockDeletePerformanceRecord).toHaveBeenCalledWith('rec1');
    expect(mockToast.success).toHaveBeenCalledWith('실적 기록이 성공적으로 삭제되었습니다.');
    expect(result.current.records.map(r => r.id)).not.toContain('rec1');
    expect(result.current.records).toHaveLength(3);
  });

  it('handleDelete: confirm 취소 시 삭제하지 않는다', async () => {
    mockConfirm.mockResolvedValue(false);
    const { result } = renderHook(() => useMyRecords());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.handleDelete('rec1');
    });

    expect(mockDeletePerformanceRecord).not.toHaveBeenCalled();
    expect(result.current.records).toHaveLength(4);
  });

  it('handleDelete: API 실패 시 에러 토스트를 표시한다', async () => {
    mockDeletePerformanceRecord.mockRejectedValue(new Error('네트워크'));
    const { result } = renderHook(() => useMyRecords());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.handleDelete('rec1');
    });

    expect(mockToast.error).toHaveBeenCalledWith('실적 기록 삭제에 실패했습니다.');
    expect(result.current.records).toHaveLength(4);
  });

  it('로딩 실패 시 에러 토스트를 표시한다', async () => {
    mockGetPerformanceRecords.mockRejectedValue(new Error('불러오기 실패'));
    const { result } = renderHook(() => useMyRecords());

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(mockToast.error).toHaveBeenCalledWith('실적 기록을 불러오는데 실패했습니다.');
    expect(result.current.records).toHaveLength(0);
  });

  // 월 단위로만 고를 수 있어 특정 날짜·기간 실적을 찾기 어렵다는 요청(2026-12).
  // 또 기관 전체 최근 1000건에서 내 것을 고르던 탓에 예전 내 실적이 빠질 수 있었다.
  describe('기간으로 서버에서 받아 오기', () => {
    it('처음 목록은 내가 입력한 것만 서버에 요청한다(mine=1)', async () => {
      const { result } = renderHook(() => useMyRecords());
      await waitFor(() => expect(result.current.loading).toBe(false));

      expect(mockGetPerformanceRecords).toHaveBeenCalledWith({ mine: '1' });
    });

    it('월을 고르면 그 달 첫날~마지막 날을 서버에 요청한다', async () => {
      const { result } = renderHook(() => useMyRecords());
      await waitFor(() => expect(result.current.loading).toBe(false));

      act(() => result.current.setSelectedMonth('2026-02'));

      await waitFor(() =>
        expect(mockGetPerformanceRecords).toHaveBeenCalledWith({ mine: '1', from: '2026-02-01', to: '2026-02-28' }),
      );
    });

    it('기간 직접 지정 — 시작일~종료일을 서버에 요청하고 그 안의 실적만 보여 준다', async () => {
      const { result } = renderHook(() => useMyRecords());
      await waitFor(() => expect(result.current.loading).toBe(false));

      act(() => result.current.setSelectedMonth('custom'));
      act(() => result.current.setCustomFrom('2026-05-12'));
      act(() => result.current.setCustomTo('2026-06-21'));

      await waitFor(() =>
        expect(mockGetPerformanceRecords).toHaveBeenCalledWith({ mine: '1', from: '2026-05-12', to: '2026-06-21' }),
      );
      await waitFor(() => expect(result.current.rangeLoading).toBe(false));
      // rec2(05-15)·rec3(06-20)만 — rec1(05-10)·rec4(06-25)는 기간 밖
      expect(result.current.finalRecords.map(r => r.id).sort()).toEqual(['rec2', 'rec3']);
      expect(result.current.rangeError).toBeNull();
    });

    it('시작일이 종료일보다 늦으면 요청하지 않고 이유를 알려 준다', async () => {
      const { result } = renderHook(() => useMyRecords());
      await waitFor(() => expect(result.current.loading).toBe(false));

      act(() => result.current.setSelectedMonth('custom'));
      act(() => result.current.setCustomFrom('2026-06-30'));
      act(() => result.current.setCustomTo('2026-06-01'));

      expect(result.current.rangeError).toBe('시작일이 종료일보다 늦습니다.');
      expect(mockGetPerformanceRecords).not.toHaveBeenCalledWith({ mine: '1', from: '2026-06-30', to: '2026-06-01' });
      expect(result.current.finalRecords).toHaveLength(0);
    });
  });
});
