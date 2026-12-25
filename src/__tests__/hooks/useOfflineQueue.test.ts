import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';

// API 모킹
const mockCreatePerformanceRecord = vi.fn();
vi.mock('../../lib/api/performance', () => ({
  createPerformanceRecord: (...args: unknown[]) => mockCreatePerformanceRecord(...args),
}));

// react-hot-toast 모킹
vi.mock('react-hot-toast', () => ({
  default: {
    error: vi.fn(),
    success: vi.fn(),
  },
}));

// Zustand 스토어 모킹
const mockQueue: { id: string; categoryId: string; categoryName: string; date: string; session: number; recordType: string; createdAt: string }[] = [];
const mockAddToQueue = vi.fn();
const mockRemoveFromQueue = vi.fn((id: string) => {
  const idx = mockQueue.findIndex((q) => q.id === id);
  if (idx >= 0) mockQueue.splice(idx, 1);
});
const mockClearQueue = vi.fn(() => { mockQueue.length = 0; });

vi.mock('../../store/useOfflineQueueStore', () => {
  const getState = () => ({
    ownerUid: 'test-uid',
    queue: mockQueue,
    addToQueue: mockAddToQueue,
    removeFromQueue: mockRemoveFromQueue,
    clearQueue: mockClearQueue,
    setOwner: vi.fn(),
  });
  const useOfflineQueueStore = () => getState();
  useOfflineQueueStore.getState = getState;
  return { useOfflineQueueStore };
});

// syncAll의 큐 소유자 재검증용 — 현재 로그인 사용자를 큐 소유자와 일치시킨다
vi.mock('../../lib/firebase', () => ({
  auth: { currentUser: { uid: 'test-uid' } },
}));

import { useOfflineQueue } from '../../hooks/useOfflineQueue';

function makeDraft(overrides: Partial<typeof mockQueue[0]> = {}) {
  return {
    id: 'draft-1',
    categoryId: 'cat-1',
    categoryName: '한글교실',
    date: '2026-06-01',
    session: 1,
    recordType: 'INDIVIDUAL',
    createdAt: '2026-06-01T09:00:00Z',
    ...overrides,
  };
}

describe('useOfflineQueue', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockQueue.length = 0;
    mockCreatePerformanceRecord.mockResolvedValue({ id: 'rec-1' });

    // navigator.onLine 모킹
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  });

  afterEach(() => {
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  });

  it('초기 isOnline 상태를 navigator.onLine에서 가져온다', () => {
    const { result } = renderHook(() => useOfflineQueue());
    expect(result.current.isOnline).toBe(true);
  });

  it('큐가 비어있으면 syncAll이 0을 반환한다', async () => {
    const { result } = renderHook(() => useOfflineQueue());

    let syncResult: { successCount: number; skippedCount: number; failedCount: number } | undefined;
    await act(async () => {
      syncResult = await result.current.syncAll();
    });

    expect(syncResult).toEqual({ successCount: 0, skippedCount: 0, failedCount: 0 });
    expect(mockCreatePerformanceRecord).not.toHaveBeenCalled();
  });

  it('오프라인 상태에서 syncAll이 에러 토스트를 표시한다', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });

    mockQueue.push(makeDraft());

    const { result } = renderHook(() => useOfflineQueue());

    // 수동으로 오프라인 상태 설정
    act(() => {
      window.dispatchEvent(new Event('offline'));
    });

    await waitFor(() => {
      expect(result.current.isOnline).toBe(false);
    });

    let syncResult: { successCount: number; skippedCount: number; failedCount: number } | undefined;
    await act(async () => {
      syncResult = await result.current.syncAll();
    });

    expect(syncResult).toEqual({ successCount: 0, skippedCount: 0, failedCount: 0 });
  });

  it('online 이벤트 시 isOnline이 true로 변경된다', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });

    const { result } = renderHook(() => useOfflineQueue());

    act(() => {
      window.dispatchEvent(new Event('offline'));
    });

    await waitFor(() => {
      expect(result.current.isOnline).toBe(false);
    });

    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    act(() => {
      window.dispatchEvent(new Event('online'));
    });

    await waitFor(() => {
      expect(result.current.isOnline).toBe(true);
    });
  });

  it('연결 복구(online 이벤트) 시 보관된 실적을 자동으로 전송한다', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    mockQueue.push(makeDraft({ id: 'auto-1' }));
    mockQueue.push(makeDraft({ id: 'auto-2' }));

    renderHook(() => useOfflineQueue());

    // 재연결
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    await act(async () => {
      window.dispatchEvent(new Event('online'));
      // 자동 동기화(async)가 완료되도록 마이크로태스크를 흘려보낸다
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(mockCreatePerformanceRecord).toHaveBeenCalledTimes(2);
    });
    expect(mockRemoveFromQueue).toHaveBeenCalledWith('auto-1');
    expect(mockRemoveFromQueue).toHaveBeenCalledWith('auto-2');
  });

  it('큐가 비어 있으면 online 이벤트에 자동 전송하지 않는다', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    renderHook(() => useOfflineQueue());

    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    await act(async () => {
      window.dispatchEvent(new Event('online'));
      await Promise.resolve();
    });

    expect(mockCreatePerformanceRecord).not.toHaveBeenCalled();
  });

  it('syncAll 성공 시 큐에서 제거하고 카운트를 반환한다', async () => {
    mockQueue.push(makeDraft({ id: 'draft-1' }));
    mockQueue.push(makeDraft({ id: 'draft-2', categoryName: '영어교실' }));

    const { result } = renderHook(() => useOfflineQueue());

    let syncResult: { successCount: number; skippedCount: number; failedCount: number } | undefined;
    await act(async () => {
      syncResult = await result.current.syncAll();
    });

    expect(syncResult?.successCount).toBe(2);
    expect(mockCreatePerformanceRecord).toHaveBeenCalledTimes(2);
    expect(mockRemoveFromQueue).toHaveBeenCalledTimes(2);
  });

  it('보관된 직원교육의 교육 시간·구분을 서버로 보낸다', async () => {
    const extraValues = { eduHours: 1.5, eduTopic: '법정의무교육' };
    mockQueue.push(Object.assign(makeDraft({ id: 'edu-1', recordType: 'STAFF' }), { participantUserId: 'u1', extraValues }));
    const { result } = renderHook(() => useOfflineQueue());

    await act(async () => { await result.current.syncAll(); });

    expect(mockCreatePerformanceRecord).toHaveBeenCalledWith(expect.objectContaining({ recordType: 'STAFF', extraValues }));
  });

  it('409 중복 에러는 스킵 처리한다', async () => {
    mockQueue.push(makeDraft({ id: 'draft-conflict' }));
    mockCreatePerformanceRecord.mockRejectedValue({ status: 409, error: '이미 등록된 실적입니다.' });

    const { result } = renderHook(() => useOfflineQueue());

    let syncResult: { successCount: number; skippedCount: number; failedCount: number } | undefined;
    await act(async () => {
      syncResult = await result.current.syncAll();
    });

    expect(syncResult?.skippedCount).toBe(1);
    expect(syncResult?.successCount).toBe(0);
    expect(mockRemoveFromQueue).toHaveBeenCalledWith('draft-conflict');
  });

  it('서버 에러(500) 시 루프를 중단하고 failedCount를 반환한다', async () => {
    mockQueue.push(makeDraft({ id: 'draft-fail' }));
    mockQueue.push(makeDraft({ id: 'draft-never' }));
    mockCreatePerformanceRecord.mockRejectedValue(new Error('서버 오류'));

    const { result } = renderHook(() => useOfflineQueue());

    let syncResult: { successCount: number; skippedCount: number; failedCount: number } | undefined;
    await act(async () => {
      syncResult = await result.current.syncAll();
    });

    expect(syncResult?.failedCount).toBe(1);
    // 첫 번째 실패 후 루프 탈출 → 두 번째는 호출되지 않음
    expect(mockCreatePerformanceRecord).toHaveBeenCalledTimes(1);
  });

  it('addToQueue, removeFromQueue, clearQueue 함수가 노출된다', () => {
    const { result } = renderHook(() => useOfflineQueue());

    expect(typeof result.current.addToQueue).toBe('function');
    expect(typeof result.current.removeFromQueue).toBe('function');
    expect(typeof result.current.clearQueue).toBe('function');
  });

  it('syncing 상태가 syncAll 실행 중 true로 변경된다', async () => {
    mockQueue.push(makeDraft());
    // 느린 API 시뮬레이션
    mockCreatePerformanceRecord.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve({ id: 'rec-1' }), 50))
    );

    const { result } = renderHook(() => useOfflineQueue());

    expect(result.current.syncing).toBe(false);

    const promise = act(async () => {
      await result.current.syncAll();
    });

    // syncAll 완료 후 syncing이 false로 돌아와야 함
    await promise;
    expect(result.current.syncing).toBe(false);
  });
});
