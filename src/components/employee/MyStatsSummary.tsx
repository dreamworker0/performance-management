import { useMemo } from 'react';
import { toLocalDateStr } from '../../lib/dateUtils';
import type { PerformanceRecord } from '../../types/performance';

interface MyStatsSummaryProps {
    records: PerformanceRecord[];
}

/** 이번 달 / 지난 달 기간 계산 */
function getMonthRange(offset = 0) {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth() + offset;
    const start = new Date(y, m, 1);
    const end = offset === 0 ? now : new Date(y, m + 1, 0); // 이번 달이면 오늘까지
    return {
        start: toLocalDateStr(start),
        end: toLocalDateStr(end),
        label: `${start.getFullYear()}년 ${start.getMonth() + 1}월`,
    };
}

// 실적의 수혜 인원 계산 유틸리티
function getRecordParticipants(r: PerformanceRecord): number {
    if (r.headCount != null) return r.headCount;
    const m = (r.freeMaleCount ?? 0) + (r.paidMaleCount ?? 0);
    const f = (r.freeFemaleCount ?? 0) + (r.paidFemaleCount ?? 0);
    if (m + f > 0) return m + f;
    return r.clientId ? 1 : 0;
}

export default function MyStatsSummary({ records }: MyStatsSummaryProps) {
    const thisMonth = useMemo(() => getMonthRange(0), []);
    const lastMonth = useMemo(() => getMonthRange(-1), []);

    const thisMonthRecords = useMemo(
        () => records.filter(r => r.date >= thisMonth.start && r.date <= thisMonth.end),
        [records, thisMonth]
    );

    const lastMonthRecords = useMemo(
        () => records.filter(r => r.date >= lastMonth.start && r.date <= lastMonth.end),
        [records, lastMonth]
    );

    const stats = useMemo(() => {
        const count = thisMonthRecords.length;
        const participants = thisMonthRecords.reduce((sum, r) => sum + getRecordParticipants(r), 0);

        // 이번 달 평균 회기(세션) 수
        const sessions = thisMonthRecords.reduce((sum, r) => sum + (r.session ?? 0), 0);
        const avgSession = count > 0 ? (sessions / count).toFixed(1) : '0';

        // 전월 대비 증감
        const prevCount = lastMonthRecords.length;
        const prevParticipants = lastMonthRecords.reduce((sum, r) => sum + getRecordParticipants(r), 0);
        const countChange = prevCount > 0 ? Math.round(((count - prevCount) / prevCount) * 100) : (count > 0 ? 100 : 0);
        const participantsChange = prevParticipants > 0 ? Math.round(((participants - prevParticipants) / prevParticipants) * 100) : (participants > 0 ? 100 : 0);

        return { count, participants, avgSession, countChange, participantsChange };
    }, [thisMonthRecords, lastMonthRecords]);

    if (records.length === 0) return null;

    return (
        <div className="mb-4 animate-fade-in">
            <h2 className="text-xs font-semibold text-surface-500 dark:text-surface-400 mb-2">
                {getMonthRange(0).label} 내 실적 요약
            </h2>
            <div className="grid grid-cols-3 gap-2">
                {/* 실적 등록 건수 */}
                <div className="glass-card p-3 text-center">
                    <p className="text-2xl font-bold text-primary-600 dark:text-primary-400">{stats.count}</p>
                    <p className="text-[10px] text-surface-500 dark:text-surface-400 mt-0.5">실적 입력(건)</p>
                    <ChangeIndicator value={stats.countChange} />
                </div>

                {/* 총 수혜 인원 */}
                <div className="glass-card p-3 text-center">
                    <p className="text-2xl font-bold text-primary-600 dark:text-primary-400">{stats.participants.toLocaleString()}</p>
                    <p className="text-[10px] text-surface-500 dark:text-surface-400 mt-0.5">수혜 인원(명)</p>
                    <ChangeIndicator value={stats.participantsChange} />
                </div>

                {/* 평균 회기 */}
                <div className="glass-card p-3 text-center">
                    <p className="text-2xl font-bold text-primary-600 dark:text-primary-400">{stats.avgSession}</p>
                    <p className="text-[10px] text-surface-500 dark:text-surface-400 mt-0.5">평균 회기(회)</p>
                    <span className="text-[10px] text-surface-400 dark:text-surface-500 block mt-0.5">기록 기반</span>
                </div>
            </div>
        </div>
    );
}

/** 전월 대비 증감 표시 */
function ChangeIndicator({ value }: { value: number }) {
    if (value === 0) return null;
    const isUp = value > 0;
    return (
        <span className={`text-[10px] font-medium block mt-0.5 ${isUp ? 'text-emerald-600 dark:text-emerald-400' : 'text-blue-600 dark:text-blue-400'}`}>
            {isUp ? '▲' : '▼'} {Math.abs(value)}%
        </span>
    );
}
