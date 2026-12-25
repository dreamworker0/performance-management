import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ── Mocks ──────────────────────────────────────────────────────
const mockApiFetch = vi.fn();
vi.mock('../../lib/api/client', () => ({
  apiFetch: (...args: unknown[]) => mockApiFetch(...args),
}));

vi.mock('react-hot-toast', () => ({
  default: { error: vi.fn(), success: vi.fn() },
}));

import { createBulkRecords } from '../../lib/api/performance';
import { useOfflineQueueStore } from '../../store/useOfflineQueueStore';

function setOnline(value: boolean) {
  Object.defineProperty(navigator, 'onLine', { value, configurable: true });
}

describe('createBulkRecords 오프라인 인터셉트', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useOfflineQueueStore.getState().setOwner('test-uid');
    useOfflineQueueStore.getState().clearQueue();
    setOnline(true);
  });

  afterEach(() => {
    useOfflineQueueStore.getState().clearQueue();
    setOnline(true);
  });

  it('오프라인 ATTENDANCE 일괄 저장은 단건 드래프트로 분해해 큐에 보관한다', async () => {
    setOnline(false);

    const result = await createBulkRecords({
      recordType: 'ATTENDANCE',
      categoryId: 'cat-1',
      categoryName: '한글교실',
      date: '2026-07-06',
      entries: [
        { clientId: 'c1', clientName: '김복지' },
        { clientId: 'c2', clientName: '박행복' },
        { clientId: 'c3' },
      ],
    });

    // 서버 호출 없이 성공 형태를 반환
    expect(mockApiFetch).not.toHaveBeenCalled();
    expect(result).toEqual({ added: 3, requested: 3, skipped: 0 });

    // 큐에 단건 3개로 분해 보관 (syncAll이 단건 API로 재전송할 수 있는 형태)
    const queue = useOfflineQueueStore.getState().queue;
    expect(queue).toHaveLength(3);
    expect(queue[0]).toMatchObject({
      recordType: 'ATTENDANCE',
      categoryId: 'cat-1',
      date: '2026-07-06',
      session: 1,
      clientId: 'c1',
      clientName: '김복지',
    });
    // 보관함 표시용 이름에 사업명·이용자명 포함
    expect(queue[0]!.categoryName).toContain('한글교실');
    expect(queue[0]!.categoryName).toContain('김복지');
    // 이름이 없는 항목도 보관은 된다
    expect(queue[2]).toMatchObject({ clientId: 'c3' });
  });

  it('오프라인 STAFF 일괄 저장은 participantUserId로 큐잉한다', async () => {
    setOnline(false);

    const result = await createBulkRecords({
      recordType: 'STAFF',
      categoryId: 'cat-2',
      date: '2026-07-06',
      session: 2,
      entries: [{ participantUserId: 'u1', participantName: '이직원' }],
    });

    expect(mockApiFetch).not.toHaveBeenCalled();
    expect(result).toEqual({ added: 1, requested: 1, skipped: 0 });

    const queue = useOfflineQueueStore.getState().queue;
    expect(queue).toHaveLength(1);
    expect(queue[0]).toMatchObject({
      recordType: 'STAFF',
      categoryId: 'cat-2',
      session: 2,
      participantUserId: 'u1',
      participantName: '이직원',
    });
  });

  it('오프라인 직원교육은 교육 시간·구분도 함께 보관한다', async () => {
    setOnline(false);

    await createBulkRecords({
      recordType: 'STAFF',
      categoryId: 'cat-2',
      date: '2026-07-06',
      entries: [
        { participantUserId: 'u1', extraValues: { eduHours: 1.5, eduTopic: '법정의무교육' } },
        { participantUserId: 'u2' },
      ],
    });

    const queue = useOfflineQueueStore.getState().queue;
    expect(queue[0]!.extraValues).toEqual({ eduHours: 1.5, eduTopic: '법정의무교육' });
    expect(queue[1]!.extraValues).toBeUndefined();
  });

  it('온라인이면 기존대로 bulk API를 호출하고 큐를 사용하지 않는다', async () => {
    mockApiFetch.mockResolvedValue({ added: 2, requested: 2, skipped: 0 });

    const result = await createBulkRecords({
      recordType: 'ATTENDANCE',
      categoryId: 'cat-1',
      date: '2026-07-06',
      entries: [{ clientId: 'c1' }, { clientId: 'c2' }],
    });

    expect(mockApiFetch).toHaveBeenCalledWith(
      '/performance-records/bulk',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(result.added).toBe(2);
    expect(useOfflineQueueStore.getState().queue).toHaveLength(0);
  });
});
