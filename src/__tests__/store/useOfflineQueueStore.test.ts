import { describe, it, expect, beforeEach } from 'vitest';
import { useOfflineQueueStore } from '../../store/useOfflineQueueStore';

const LEGACY_KEY = 'offline-performance-drafts';
const keyFor = (uid: string) => `offline-performance-drafts:${uid}`;

function makeDraft(name: string) {
  return {
    categoryId: 'cat-1',
    categoryName: '한글교실',
    date: '2026-07-11',
    session: 1,
    recordType: 'INDIVIDUAL' as const,
    clientId: 'c1',
    clientName: name,
  };
}

describe('useOfflineQueueStore — 사용자별 격리', () => {
  beforeEach(() => {
    localStorage.clear();
    useOfflineQueueStore.setState({ ownerUid: null, queue: [] });
  });

  it('로그인 전(소유자 없음)에는 addToQueue가 저장하지 않는다', () => {
    useOfflineQueueStore.getState().addToQueue(makeDraft('김복지'));
    expect(useOfflineQueueStore.getState().queue).toHaveLength(0);
    expect(localStorage.getItem(LEGACY_KEY)).toBeNull();
  });

  it('드래프트는 uid별 키에 저장된다', () => {
    useOfflineQueueStore.getState().setOwner('user-a');
    useOfflineQueueStore.getState().addToQueue(makeDraft('김복지'));

    expect(useOfflineQueueStore.getState().queue).toHaveLength(1);
    expect(localStorage.getItem(keyFor('user-a'))).toContain('김복지');
    expect(localStorage.getItem(LEGACY_KEY)).toBeNull();
  });

  it('다른 사용자로 전환하면 이전 사용자의 큐가 보이지 않는다', () => {
    useOfflineQueueStore.getState().setOwner('user-a');
    useOfflineQueueStore.getState().addToQueue(makeDraft('A기관 이용자'));

    useOfflineQueueStore.getState().setOwner('user-b');
    expect(useOfflineQueueStore.getState().queue).toHaveLength(0);

    // A로 돌아오면 복원된다
    useOfflineQueueStore.getState().setOwner('user-a');
    expect(useOfflineQueueStore.getState().queue).toHaveLength(1);
    expect(useOfflineQueueStore.getState().queue[0].clientName).toBe('A기관 이용자');
  });

  it('로그아웃(setOwner null) 시 메모리는 비우되 localStorage는 보존한다', () => {
    useOfflineQueueStore.getState().setOwner('user-a');
    useOfflineQueueStore.getState().addToQueue(makeDraft('김복지'));

    useOfflineQueueStore.getState().setOwner(null);
    expect(useOfflineQueueStore.getState().queue).toHaveLength(0);
    // 미전송 실적 소실 방지 — 재로그인 시 복원 가능
    expect(localStorage.getItem(keyFor('user-a'))).toContain('김복지');
  });

  it('레거시 고정 키 데이터는 최초 로그인 사용자에게 1회 병합 후 제거된다', () => {
    localStorage.setItem(LEGACY_KEY, JSON.stringify([
      { ...makeDraft('레거시 이용자'), id: 'legacy-1', createdAt: '2026-07-01T00:00:00Z' },
    ]));

    useOfflineQueueStore.getState().setOwner('user-a');

    expect(useOfflineQueueStore.getState().queue).toHaveLength(1);
    expect(localStorage.getItem(LEGACY_KEY)).toBeNull();
    expect(localStorage.getItem(keyFor('user-a'))).toContain('레거시 이용자');

    // 다음 사용자에게는 병합되지 않는다
    useOfflineQueueStore.getState().setOwner('user-b');
    expect(useOfflineQueueStore.getState().queue).toHaveLength(0);
  });

  it('clearQueue는 현재 소유자의 localStorage 키만 제거한다', () => {
    useOfflineQueueStore.getState().setOwner('user-a');
    useOfflineQueueStore.getState().addToQueue(makeDraft('A'));
    useOfflineQueueStore.getState().setOwner('user-b');
    useOfflineQueueStore.getState().addToQueue(makeDraft('B'));

    useOfflineQueueStore.getState().clearQueue();

    expect(localStorage.getItem(keyFor('user-b'))).toBeNull();
    expect(localStorage.getItem(keyFor('user-a'))).toContain('A');
  });
});
