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
  extraValues?: Record<string, string | number>;
  isPaid?: boolean | null;
  note?: string | null;
  createdAt: string;
}

interface OfflineQueueState {
  queue: PerformanceDraft[];
  addToQueue: (draft: Omit<PerformanceDraft, 'id' | 'createdAt'>) => void;
  removeFromQueue: (id: string) => void;
  clearQueue: () => void;
}

const STORAGE_KEY = 'offline-performance-drafts';

const getInitialQueue = (): PerformanceDraft[] => {
  if (typeof window === 'undefined') return [];
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored ? (JSON.parse(stored) as PerformanceDraft[]) : [];
  } catch (e) {
    console.error('[OfflineQueueStore] 초기 드래프트 로딩 실패:', e);
    return [];
  }
};

export const useOfflineQueueStore = create<OfflineQueueState>((set) => ({
  queue: getInitialQueue(),
  addToQueue: (draft) => set((state) => {
    const newDraft: PerformanceDraft = {
      ...draft,
      id: `draft_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
      createdAt: new Date().toISOString(),
    };
    const newQueue = [...state.queue, newDraft];
    localStorage.setItem(STORAGE_KEY, JSON.stringify(newQueue));
    return { queue: newQueue };
  }),
  removeFromQueue: (id) => set((state) => {
    const newQueue = state.queue.filter((item) => item.id !== id);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(newQueue));
    return { queue: newQueue };
  }),
  clearQueue: () => set(() => {
    localStorage.removeItem(STORAGE_KEY);
    return { queue: [] };
  }),
}));
