import { create } from 'zustand';

export interface PerformanceDraft {
  id: string;
  categoryId: string;
  categoryName: string;
  date: string;
  session: number;
  recordType: 'INDIVIDUAL' | 'ATTENDANCE' | 'AGGREGATE' | 'PARTNER' | 'STAFF';
  clientId?: string;
  clientName?: string;
  participantUserId?: string;
  participantName?: string;
  partnerId?: string;
  partnerName?: string;
  headCount?: number;
  freeMaleCount?: number;
  freeFemaleCount?: number;
  paidMaleCount?: number;
  paidFemaleCount?: number;
  freeUnknownCount?: number;
  paidUnknownCount?: number;
  extraValues?: Record<string, string | number>;
  isPaid?: boolean | null;
  note?: string | null;
  createdAt: string;
}

interface OfflineQueueState {
  /** 큐 소유자 uid — 로그인/로그아웃 시 setOwner로 갱신된다. */
  ownerUid: string | null;
  queue: PerformanceDraft[];
  setOwner: (uid: string | null) => void;
  addToQueue: (draft: Omit<PerformanceDraft, 'id' | 'createdAt'>) => void;
  removeFromQueue: (id: string) => void;
  clearQueue: () => void;
  /** 특정 사용자의 보관분을 지운다 — 로그아웃 뒤 ownerUid가 이미 비워졌어도 쓸 수 있게 uid를 직접 받는다. */
  discardFor: (uid: string) => void;
}

// 소유자 구분 없이 저장하던 이전 버전의 고정 키 — 최초 로그인 사용자에게 1회 귀속 후 제거
const LEGACY_STORAGE_KEY = 'offline-performance-drafts';
const keyFor = (uid: string) => `offline-performance-drafts:${uid}`;

const loadQueue = (uid: string): PerformanceDraft[] => {
  if (typeof window === 'undefined') return [];
  try {
    const own = localStorage.getItem(keyFor(uid));
    const queue = own ? (JSON.parse(own) as PerformanceDraft[]) : [];

    // 레거시 키 마이그레이션: 남아 있던 미전송 드래프트를 현재 사용자에게 병합한다.
    // (기존에도 "로그인한 사람이 동기화" 동작이었으므로 데이터 보존을 우선한다.
    //  타 기관 건은 동기화 시 서버가 403/404로 거부해 걸러진다.)
    const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacy) {
      const merged = [...queue, ...(JSON.parse(legacy) as PerformanceDraft[])];
      localStorage.setItem(keyFor(uid), JSON.stringify(merged));
      localStorage.removeItem(LEGACY_STORAGE_KEY);
      return merged;
    }
    return queue;
  } catch (e) {
    console.error('[OfflineQueueStore] 드래프트 로딩 실패:', e);
    return [];
  }
};

const persist = (uid: string, queue: PerformanceDraft[]) => {
  try {
    localStorage.setItem(keyFor(uid), JSON.stringify(queue));
  } catch (e) {
    console.error('[OfflineQueueStore] 드래프트 저장 실패:', e);
  }
};

export const useOfflineQueueStore = create<OfflineQueueState>((set, get) => ({
  ownerUid: null,
  queue: [],
  setOwner: (uid) => {
    if (uid === get().ownerUid) return;
    if (!uid) {
      // 로그아웃: 메모리만 비운다. localStorage의 uid 키는 보존해
      // 실수 로그아웃으로 미전송 실적이 소실되지 않게 한다. (재로그인 시 복원)
      set({ ownerUid: null, queue: [] });
      return;
    }
    set({ ownerUid: uid, queue: loadQueue(uid) });
  },
  addToQueue: (draft) => set((state) => {
    if (!state.ownerUid) {
      console.warn('[OfflineQueueStore] 로그인 전에는 오프라인 보관을 사용할 수 없습니다.');
      return state;
    }
    const newDraft: PerformanceDraft = {
      ...draft,
      id: `draft_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
      createdAt: new Date().toISOString(),
    };
    const newQueue = [...state.queue, newDraft];
    persist(state.ownerUid, newQueue);
    return { queue: newQueue };
  }),
  removeFromQueue: (id) => set((state) => {
    const newQueue = state.queue.filter((item) => item.id !== id);
    if (state.ownerUid) persist(state.ownerUid, newQueue);
    return { queue: newQueue };
  }),
  clearQueue: () => set((state) => {
    if (state.ownerUid) localStorage.removeItem(keyFor(state.ownerUid));
    return { queue: [] };
  }),
  discardFor: (uid) => set((state) => {
    localStorage.removeItem(keyFor(uid));
    return state.ownerUid === uid ? { queue: [] } : state;
  }),
}));
