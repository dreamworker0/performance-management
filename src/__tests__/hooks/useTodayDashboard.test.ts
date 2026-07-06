import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import type { PerformanceRecord } from '../../types/performance';

// ── Mocks ──────────────────────────────────────────────────────
const mockGetPerformanceRecords = vi.fn();
vi.mock('../../lib/api/performance', () => ({
  getPerformanceRecords: (...args: unknown[]) => mockGetPerformanceRecords(...args),
}));

// 로그인 사용자 = uid 'me'
vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ user: { uid: 'me' }, userData: { name: '홍길동' } }),
}));

import { useTodayDashboard } from '../../components/employee/hooks/useTodayDashboard';

// 최소 필드만 채운 PerformanceRecord 팩토리
function rec(partial: Partial<PerformanceRecord> & { id: string }): PerformanceRecord {
  return {
    organizationId: 'org1',
    categoryId: 'cat1',
    date: '2026-07-06',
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
    createdById: 'me',
    createdAt: '2026-07-06T01:00:00.000Z',
    ...partial,
  };
}

describe('useTodayDashboard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('오늘 날짜 범위(from=to)로 조회하고, 본인이 등록한 실적만 요약한다', async () => {
    mockGetPerformanceRecords.mockResolvedValue([
      rec({ id: 'r1', recordType: 'INDIVIDUAL', clientId: 'c1' }),
      rec({ id: 'r2', recordType: 'ATTENDANCE', clientId: 'c2' }),
      rec({ id: 'r3', recordType: 'PARTNER', partnerId: 'p1', headCount: 30 }),
      rec({ id: 'r4', recordType: 'INDIVIDUAL', clientId: 'c9', createdById: 'someone-else' }), // 타인 → 제외
    ]);

    const { result } = renderHook(() => useTodayDashboard());
    await waitFor(() => expect(result.current.loading).toBe(false));

    // 타인 실적 제외
    expect(result.current.totalCount).toBe(3);
    expect(result.current.recentRecords).toHaveLength(3);

    // 유형별 카운트 (0 유형 포함)
    expect(result.current.byType.INDIVIDUAL).toBe(1);
    expect(result.current.byType.ATTENDANCE).toBe(1);
    expect(result.current.byType.PARTNER).toBe(1);
    expect(result.current.byType.AGGREGATE).toBe(0);
    expect(result.current.byType.STAFF).toBe(0);

    // 수혜 인원: clientId 1명 + clientId 1명 + headCount 30 = 32
    expect(result.current.totalParticipants).toBe(32);

    // 사용자명 전달
    expect(result.current.userName).toBe('홍길동');

    // 오늘 날짜 범위로 호출 (from === to)
    const callArg = mockGetPerformanceRecords.mock.calls[0]?.[0] as { from: string; to: string };
    expect(callArg.from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(callArg.from).toBe(callArg.to);
  });

  it('AGGREGATE 성별 4칸은 합으로 수혜 인원을 센다', async () => {
    mockGetPerformanceRecords.mockResolvedValue([
      rec({
        id: 'agg',
        recordType: 'AGGREGATE',
        freeMaleCount: 3,
        freeFemaleCount: 2,
        paidMaleCount: 1,
        paidFemaleCount: 4,
      }),
    ]);

    const { result } = renderHook(() => useTodayDashboard());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.byType.AGGREGATE).toBe(1);
    expect(result.current.totalParticipants).toBe(10); // 3+2+1+4
  });

  it('최근 실적은 등록시각 내림차순 최대 5건', async () => {
    const recs = Array.from({ length: 7 }, (_, i) =>
      rec({ id: `r${i}`, clientId: `c${i}`, createdAt: `2026-07-06T0${i}:00:00.000Z` }),
    );
    mockGetPerformanceRecords.mockResolvedValue(recs);

    const { result } = renderHook(() => useTodayDashboard());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.recentRecords).toHaveLength(5);
    // 가장 늦게 등록된 r6이 맨 앞
    expect(result.current.recentRecords[0]!.id).toBe('r6');
    expect(result.current.recentRecords[4]!.id).toBe('r2');
  });

  it('오늘 등록이 없으면 건수 0·빈 리스트', async () => {
    mockGetPerformanceRecords.mockResolvedValue([]);

    const { result } = renderHook(() => useTodayDashboard());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.totalCount).toBe(0);
    expect(result.current.recentRecords).toEqual([]);
    expect(result.current.totalParticipants).toBe(0);
    expect(result.current.error).toBe(false);
  });

  it('조회 실패 시 error=true, 로딩 종료', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockGetPerformanceRecords.mockRejectedValue(new Error('boom'));

    const { result } = renderHook(() => useTodayDashboard());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.error).toBe(true);
    expect(result.current.totalCount).toBe(0);
  });
});
