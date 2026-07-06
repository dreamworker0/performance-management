import { useState, useEffect, useCallback, useMemo } from 'react';
import { useAuth } from '../../../hooks/useAuth';
import { getPerformanceRecords } from '../../../lib/api/performance';
import type { PerformanceRecord, RecordType } from '../../../types/performance';

// 실적 1건의 수혜 인원 산정: headCount 우선 → 성별 4칸 합 → 대상 이용자 1명.
// (내 실적 화면 useMyRecords.totalParticipants와 동일 규칙)
function participantsOf(r: PerformanceRecord): number {
  if (r.headCount != null) return r.headCount;
  const m = (r.freeMaleCount ?? 0) + (r.paidMaleCount ?? 0);
  const f = (r.freeFemaleCount ?? 0) + (r.paidFemaleCount ?? 0);
  if (m + f > 0) return m + f;
  return r.clientId ? 1 : 0;
}

// 로컬(사용자 기기) 기준 오늘 날짜 YYYY-MM-DD.
function localToday(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

const EMPTY_BY_TYPE: Record<RecordType, number> = {
  INDIVIDUAL: 0,
  ATTENDANCE: 0,
  AGGREGATE: 0,
  PARTNER: 0,
  STAFF: 0,
};

export interface TodayDashboardData {
  loading: boolean;
  error: boolean;
  userName: string;
  /** 오늘 내가 등록한 실적 건수 */
  totalCount: number;
  /** 오늘 내가 등록한 실적의 수혜 인원 합 */
  totalParticipants: number;
  /** 유형별 건수 (0인 유형도 포함) */
  byType: Record<RecordType, number>;
  /** 최근 등록순 최대 5건 */
  recentRecords: PerformanceRecord[];
  reload: () => void;
}

/**
 * 직원 홈(오늘 현황) 데이터 훅.
 * 오늘 날짜로 좁혀 실적을 받아, 로그인한 본인이 등록한 것만 필터링해 요약한다.
 * (백엔드 변경 없이 목록 API + createdById 클라이언트 필터 재사용 — useMyRecords와 동일 패턴)
 */
export function useTodayDashboard(): TodayDashboardData {
  const { user, userData } = useAuth();
  const [records, setRecords] = useState<PerformanceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  useEffect(() => {
    if (!user?.uid) {
      setLoading(false);
      return;
    }
    let isMounted = true;
    const today = localToday();
    (async () => {
      try {
        setLoading(true);
        setError(false);
        const data = await getPerformanceRecords({ from: today, to: today });
        if (!isMounted) return;
        setRecords(data.filter((r) => r.createdById === user.uid));
      } catch (err) {
        console.error('오늘 실적 로드 실패:', err);
        if (isMounted) setError(true);
      } finally {
        if (isMounted) setLoading(false);
      }
    })();
    return () => {
      isMounted = false;
    };
  }, [user?.uid, reloadKey]);

  const summary = useMemo(() => {
    const byType: Record<RecordType, number> = { ...EMPTY_BY_TYPE };
    let totalParticipants = 0;
    for (const r of records) {
      byType[r.recordType] = (byType[r.recordType] ?? 0) + 1;
      totalParticipants += participantsOf(r);
    }
    const recentRecords = [...records]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 5);
    return { byType, totalParticipants, totalCount: records.length, recentRecords };
  }, [records]);

  return {
    loading,
    error,
    userName: userData?.name ?? '',
    totalCount: summary.totalCount,
    totalParticipants: summary.totalParticipants,
    byType: summary.byType,
    recentRecords: summary.recentRecords,
    reload,
  };
}
