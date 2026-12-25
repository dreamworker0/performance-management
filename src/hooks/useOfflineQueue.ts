import { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { useOfflineQueueStore, type PerformanceDraft } from '../store/useOfflineQueueStore';
import { createPerformanceRecord, type CreatePerformanceRecordInput } from '../lib/api/performance';
import { auth } from '../lib/firebase';

export interface UseOfflineQueueResult {
  isOnline: boolean;
  queue: PerformanceDraft[];
  syncing: boolean;
  addToQueue: (draft: Omit<PerformanceDraft, 'id' | 'createdAt'>) => void;
  removeFromQueue: (id: string) => void;
  clearQueue: () => void;
  syncAll: () => Promise<{ successCount: number; skippedCount: number; failedCount: number }>;
}

export function useOfflineQueue(): UseOfflineQueueResult {
  const { queue, addToQueue, removeFromQueue, clearQueue } = useOfflineQueueStore();
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [syncing, setSyncing] = useState(false);
  // 동시 실행 방지 가드 (수동 버튼 중복 탭 + 자동 동기화 겹침 차단)
  const syncingRef = useRef(false);
  // online 이벤트 핸들러가 항상 최신 syncAll을 호출하도록 하는 ref
  const syncAllRef = useRef<(() => Promise<{ successCount: number; skippedCount: number; failedCount: number }>) | undefined>(undefined);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleOnline = () => {
      setIsOnline(true);
      // 연결이 복구되면 보관된 실적을 자동으로 전송한다 (배너 안내와 동작 일치).
      // syncAll이 큐·로그인 사용자·온라인 여부를 실행 시점에 재확인하므로 안전하다.
      if (useOfflineQueueStore.getState().queue.length > 0) {
        toast.success('네트워크가 복구되었습니다. 보관된 실적을 자동 전송합니다.', {
          id: 'network-restored',
          duration: 4000,
        });
        void syncAllRef.current?.();
      } else {
        toast.success('네트워크가 복구되었습니다.', { id: 'network-restored', duration: 3000 });
      }
    };

    const handleOffline = () => {
      setIsOnline(false);
      toast.error('네트워크 연결이 끊겼습니다. 오프라인 입력 모드로 자동 전환됩니다.', {
        id: 'network-disconnected',
        duration: 4000,
      });
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  async function syncAll() {
    // 큐는 실행 시점에 스토어에서 fresh하게 읽는다 (자동 동기화의 stale 클로저 방지).
    const currentQueue = useOfflineQueueStore.getState().queue;
    if (currentQueue.length === 0) return { successCount: 0, skippedCount: 0, failedCount: 0 };
    // 온라인 여부는 state 대신 navigator.onLine로 항상 최신값을 본다.
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      toast.error('오프라인 상태에서는 동기화를 진행할 수 없습니다.');
      return { successCount: 0, skippedCount: 0, failedCount: 0 };
    }
    // 이미 동기화 중이면 중복 실행하지 않는다.
    if (syncingRef.current) return { successCount: 0, skippedCount: 0, failedCount: 0 };

    // 큐 소유자와 현재 로그인 사용자가 다르면 전송하지 않는다 (타 계정 드래프트 오귀속 방지)
    const ownerUid = useOfflineQueueStore.getState().ownerUid;
    if (!ownerUid || auth.currentUser?.uid !== ownerUid) {
      toast.error('로그인 사용자가 바뀌어 동기화를 중단합니다. 다시 로그인 후 시도해주세요.');
      return { successCount: 0, skippedCount: 0, failedCount: 0 };
    }

    syncingRef.current = true;
    setSyncing(true);
    let successCount = 0;
    let skippedCount = 0;
    let failedCount = 0;

    // 순차 동기화 진행 (병렬로 쏘면 API 503이나 RDBMS Lock 우려가 있어 순차가 안전합니다.)
    const draftsToSync = [...currentQueue];
    for (const draft of draftsToSync) {
      try {
        const payload: Record<string, unknown> = {
          recordType: draft.recordType,
          categoryId: draft.categoryId,
          date: draft.date,
          session: draft.session,
          note: draft.note,
          clientId: draft.clientId,
          participantUserId: draft.participantUserId,
          partnerId: draft.partnerId,
          headCount: draft.headCount,
          freeMaleCount: draft.freeMaleCount,
          freeFemaleCount: draft.freeFemaleCount,
          paidMaleCount: draft.paidMaleCount,
          paidFemaleCount: draft.paidFemaleCount,
          freeUnknownCount: draft.freeUnknownCount,
          paidUnknownCount: draft.paidUnknownCount,
          extraValues: draft.extraValues,
          isPaid: draft.isPaid,
        };

        // 불필요한 null/undefined 필드 축소 정제
        Object.keys(payload).forEach((key) => {
          if (payload[key] === undefined || payload[key] === null) {
            delete payload[key];
          }
        });

        // payload는 null/undefined 필드를 동적으로 정제(delete)하므로 Record로 구성한 뒤,
        // 대상 입력 타입으로 좁혀 넘긴다(과거 `as never` 대신 실제 의도 타입 명시).
        await createPerformanceRecord(payload as CreatePerformanceRecordInput);
        successCount++;
        removeFromQueue(draft.id); // 성공 시 보관함에서 소거
      } catch (err: unknown) {
        // HTTP 409(중복 등록) 혹은 Zod 스키마 검증 에러 등은 클라이언트 에러로 간주해 스킵 소거합니다.
        const status = (err as { status?: number })?.status;
        const message = (err as { error?: string; message?: string })?.error || (err as Error)?.message || '';

        const isConflict = status === 409 || message.includes('이미 등록') || message.includes('중복');
        // 403/404: 권한 없음·타 기관 참조 등 서버가 거부한 건 — 재시도해도 성공할 수 없으므로 소거
        const isRejected = status === 403 || status === 404;
        if (isConflict || isRejected) {
          skippedCount++;
          removeFromQueue(draft.id); // 서버가 거부했거나 이미 존재하므로 보관함에서 소거
          console.warn(`[OfflineSync] 전송 불가 건 자동 건너뜀(${status ?? '중복'}): ${draft.categoryName} (${draft.date})`);
        } else {
          // 일시적 네트워크 순단이나 500/503 에러 등의 경우, 큐에 안전히 보존하고 루프 탈출
          failedCount++;
          console.error('[OfflineSync] 동기화 중 일시적 전송 지연 발생:', err);
          toast.error(`일부 실적 동기화 지연: "${draft.categoryName}" 건 전송 실패 (서버 불안정). 남은 건들은 보관함에 보존됩니다.`);
          break;
        }
      }
    }

    syncingRef.current = false;
    setSyncing(false);

    if (successCount > 0 || skippedCount > 0) {
      toast.success(
        `실적 동기화 완료: 성공 ${successCount}건 ${
          skippedCount > 0 ? `· 중복 자동 제외 ${skippedCount}건` : ''
        }`
      );
    }

    return { successCount, skippedCount, failedCount };
  }

  // 최신 syncAll을 ref에 반영 (online 이벤트 핸들러가 최신 클로저를 호출하도록)
  useEffect(() => {
    syncAllRef.current = syncAll;
  });

  return {
    isOnline,
    queue,
    syncing,
    addToQueue,
    removeFromQueue,
    clearQueue,
    syncAll,
  };
}
