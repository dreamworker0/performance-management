/**
 * useAttendanceCheck — 출석 체크 패널의 페칭·오프라인 병합·낙관적 토글
 *
 * 강사가 가장 자주 쓰는 화면인데 로직이 렌더와 한 함수에 있었다(useState 6개 +
 * Promise.all 페칭 + 오프라인 큐 병합 + 낙관적 토글). 그중 순수 계산은
 * lib/attendanceMerge.ts로, 나머지 상태·부수효과는 여기로 나눴다.
 *
 * 오프라인 정책(v1)
 *   · 저장 전 체크만 큐에 임시 보관된다.
 *   · 서버에 이미 저장된 출석의 "취소"는 큐잉하지 않는다 — 추가와 취소가 섞인
 *     오프라인 저장은 복구 순서에 따라 결과가 달라져 예측할 수 없다.
 */
import { useCallback, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { useAsyncData } from './useAsyncData';
import {
  getEnrollments,
  getPerformanceRecords,
  createBulkRecords,
  deletePerformanceRecord,
} from '../lib/api/performance';
import { useOfflineQueueStore } from '../store/useOfflineQueueStore';
import type { Enrollment, PerformanceRecord } from '../types/performance';
import {
  buildInitialChecked,
  pickQueuedByClient,
  countChecked,
  planAttendanceSave,
  saveSummaryMessage,
} from '../lib/attendanceMerge';

interface Params {
  categoryId: string;
  categoryName: string;
  date: string;
  /** 오프라인이면 저장된 출석의 취소를 막는다 */
  isOnline: boolean;
}

interface AttendanceSnapshot {
  enrollments: Enrollment[];
  existingRecords: PerformanceRecord[];
}

/** 첫 로드 전 빈 값 — 매 렌더 새 배열을 만들면 아래 useMemo가 매번 다시 돈다. */
const EMPTY_SNAPSHOT: AttendanceSnapshot = { enrollments: [], existingRecords: [] };

export function useAttendanceCheck({ categoryId, categoryName, date, isOnline }: Params) {
  const [saving, setSaving] = useState(false);

  // 체크 상태: clientId → record.id (출석O) 또는 undefined (출석X)
  // 초기값은 기존 기록에서 채움
  const [checked, setChecked] = useState<Map<string, string | null>>(new Map());
  const [dirty, setDirty] = useState(false);

  // 동기화 대기(오프라인 임시 보관) 출석 — 이 수업·날짜의 드래프트: clientId → draftId
  const queue = useOfflineQueueStore((s) => s.queue);
  const removeFromQueue = useOfflineQueueStore((s) => s.removeFromQueue);
  const queuedByClient = useMemo(
    () => pickQueuedByClient(queue, categoryId, date),
    [queue, categoryId, date],
  );

  // 수업이나 날짜를 바꾸면 요청이 겹친다 — 먼저 보낸 쪽의 응답이 늦게 도착해도
  // 명단과 체크맵을 덮어쓰지 않아야 한다. useAsyncData가 마지막 요청만 반영한다.
  const fetchAttendance = useCallback(async (): Promise<AttendanceSnapshot> => {
    const [enrollments, existingRecords] = await Promise.all([
      getEnrollments(categoryId),
      getPerformanceRecords({ categoryId, recordType: 'ATTENDANCE', from: date, to: date }),
    ]);
    return { enrollments, existingRecords };
  }, [categoryId, date]);

  // 체크맵은 조회 결과에서 만들어진다. data를 보고 이펙트로 파생시키면 렌더가 한 번
  // 더 돌면서 옛 체크맵이 새 명단과 함께 잠깐 보인다 — onSuccess에서 같은 턴에 세운다.
  const { data, loading, refresh: load } = useAsyncData<AttendanceSnapshot>(fetchAttendance, {
    initialData: EMPTY_SNAPSHOT,
    onSuccess: (snapshot) => {
      setChecked(buildInitialChecked(snapshot.enrollments, snapshot.existingRecords));
      setDirty(false);
    },
    onError: () => toast.error('출석 정보를 불러오지 못했습니다.'),
  });

  const { enrollments, existingRecords } = data ?? EMPTY_SNAPSHOT;

  // 기존 출석된 clientId 집합 (초기값 기준)
  const initialCheckedIds = useMemo(
    () => new Set(existingRecords.map((r) => r.clientId).filter(Boolean) as string[]),
    [existingRecords],
  );

  function toggle(clientId: string) {
    // 동기화 대기 중인 출석: 아직 서버로 안 갔으므로 큐에서만 제거하면 취소 완료
    const draftId = queuedByClient.get(clientId);
    if (draftId) {
      removeFromQueue(draftId);
      toast.success('임시 보관된 출석을 취소했습니다.');
      return;
    }

    // 서버에 이미 저장된 출석의 취소는 온라인에서만 가능 (오프라인 삭제 큐잉 미지원 — v1 정책)
    const current = checked.get(clientId);
    if (!isOnline && current !== null && current !== 'pending' && current !== undefined) {
      toast.error('오프라인에서는 저장된 출석을 취소할 수 없습니다. 연결 후 다시 시도해주세요.');
      return;
    }

    setChecked((prev) => {
      const next = new Map(prev);
      if (next.get(clientId) !== null) {
        // 출석 → 미출석
        next.set(clientId, null);
      } else {
        // 미출석 → 출석 (새 항목이므로 임시로 'pending' 표시)
        next.set(clientId, 'pending');
      }
      return next;
    });
    setDirty(true);
  }

  async function handleSave() {
    if (!dirty) return;
    const offline = typeof navigator !== 'undefined' && !navigator.onLine;

    const { toAdd, toDelete } = planAttendanceSave({
      enrollments,
      existingRecords,
      checked,
      initialCheckedIds,
      queuedByClient,
    });

    // 오프라인에서는 삭제(취소)를 저장할 수 없다 — 혼합 저장은 예측이 어려우므로 안내 후 중단
    if (offline && toDelete.length > 0) {
      toast.error('오프라인 상태에서는 출석 취소를 저장할 수 없습니다. 취소한 인원을 다시 체크하거나, 연결 후 저장해주세요.');
      return;
    }

    setSaving(true);
    try {
      const tasks: Promise<unknown>[] = [];

      if (toAdd.length > 0) {
        tasks.push(createBulkRecords({ recordType: 'ATTENDANCE', categoryId, categoryName, date, entries: toAdd }));
      }
      toDelete.forEach((r) => tasks.push(deletePerformanceRecord(r.id)));

      await Promise.all(tasks);

      if (offline) {
        // 오프라인: 큐에 임시 보관됨(안내 토스트는 API 인터셉트가 표시). 서버 재조회가 불가하므로
        // 방금 보관된 인원의 checked를 비워 큐 오버레이('대기' 배지)가 표시를 이어받게 한다.
        setChecked((prev) => {
          const next = new Map(prev);
          toAdd.forEach((a) => next.set(a.clientId, null));
          return next;
        });
        setDirty(false);
        return;
      }

      toast.success(saveSummaryMessage(toAdd.length, toDelete.length));

      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '저장에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  }

  // 화면 표시는 체크맵 + 동기화 대기 오버레이의 합집합
  const checkedCount = countChecked(checked, queuedByClient);
  const totalCount = enrollments.length;

  /** 전원 출석 — 아직 체크되지 않은 명단만 켠다(기존 기록은 그대로 둔다). */
  function checkAll() {
    setChecked((prev) => {
      const next = new Map(prev);
      enrollments.forEach((e) => { if (next.get(e.clientId) === null) next.set(e.clientId, 'pending'); });
      return next;
    });
    setDirty(true);
  }

  /** 전원 해제 */
  function uncheckAll() {
    setChecked((prev) => {
      const next = new Map(prev);
      enrollments.forEach((e) => next.set(e.clientId, null));
      return next;
    });
    setDirty(true);
  }

  return {
    enrollments,
    loading,
    saving,
    dirty,
    checked,
    queuedByClient,
    checkedCount,
    totalCount,
    toggle,
    checkAll,
    uncheckAll,
    handleSave,
  };
}
