import { useState, useEffect, useMemo } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { getPerformanceRecords } from '../../lib/api/performance';
import { RECORD_TYPE_LABEL } from '../../types/performance';
import type { PerformanceRecord, RecordType } from '../../types/performance';
import { SkeletonBox, SkeletonList } from '../common/Skeleton';
import toast from 'react-hot-toast';

/* ── 유틸 ───────────────────────────── */

function getRecordParticipants(r: PerformanceRecord): number {
    if (r.headCount != null) return r.headCount;
    const m = (r.freeMaleCount ?? 0) + (r.paidMaleCount ?? 0);
    const f = (r.freeFemaleCount ?? 0) + (r.paidFemaleCount ?? 0);
    if (m + f > 0) return m + f;
    return r.clientId ? 1 : 0;
}

function getMonthKey(dateStr: string) {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return null;
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** 1일로 맞춘 Date → 'YYYY-MM' */
function ymKey(d: Date) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function addMonths(d: Date, delta: number) {
    return new Date(d.getFullYear(), d.getMonth() + delta, 1);
}

function endOfMonth(d: Date) {
    return new Date(d.getFullYear(), d.getMonth() + 1, 0);
}

function toDateStr(d: Date) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatMonthLabel(key: string) {
    const [y, m] = key.split('-');
    return `${y}년 ${parseInt(m)}월`;
}

function formatShortMonth(key: string) {
    const m = key.split('-')[1];
    return `${parseInt(m)}월`;
}

/* ── 타입별 컬러 ──────────────────────── */
const TYPE_COLORS: Record<string, { bg: string; text: string; ring: string }> = {
    INDIVIDUAL: { bg: 'bg-blue-500', text: 'text-blue-600 dark:text-blue-400', ring: 'ring-blue-200 dark:ring-blue-800' },
    ATTENDANCE: { bg: 'bg-emerald-500', text: 'text-emerald-600 dark:text-emerald-400', ring: 'ring-emerald-200 dark:ring-emerald-800' },
    AGGREGATE: { bg: 'bg-purple-500', text: 'text-purple-600 dark:text-purple-400', ring: 'ring-purple-200 dark:ring-purple-800' },
    PARTNER: { bg: 'bg-amber-500', text: 'text-amber-600 dark:text-amber-400', ring: 'ring-amber-200 dark:ring-amber-800' },
    STAFF: { bg: 'bg-rose-500', text: 'text-rose-600 dark:text-rose-400', ring: 'ring-rose-200 dark:ring-rose-800' },
};

/* ── 메인 컴포넌트 ─────────────────────── */

export default function MyStatsPage() {
    const { user } = useAuth();
    const [records, setRecords] = useState<PerformanceRecord[]>([]);
    const [loading, setLoading] = useState(true);

    /**
     * 보고 있는 달(1일로 맞춘 Date).
     *
     * 예전에는 이번 달만 볼 수 있었다 — 지난달 실적을 확인하려면 방법이 없었다.
     * 화살표로 앞뒤 달을 오간다. 앞으로는 이번 달을 넘지 않는다(미래는 볼 것이 없다).
     */
    const [monthAnchor, setMonthAnchor] = useState(() => {
        const d = new Date();
        return new Date(d.getFullYear(), d.getMonth(), 1);
    });

    const viewMonthKey = ymKey(monthAnchor);
    const prevMonthKey = ymKey(addMonths(monthAnchor, -1));
    const isCurrentMonth = viewMonthKey === ymKey(new Date());

    // 조회는 화면에 쓰는 6개월(추이) + 비교용 지난달까지만 가져온다.
    // 전 기간을 끌어오면 상한(1,000건)에 걸려 옛 달이 조용히 비어 보인다.
    const rangeFrom = toDateStr(addMonths(monthAnchor, -5));
    const rangeTo = toDateStr(endOfMonth(monthAnchor));

    useEffect(() => {
        if (!user?.uid) { setLoading(false); return; }
        let cancelled = false;
        (async () => {
            try {
                setLoading(true);
                const data = await getPerformanceRecords({ from: rangeFrom, to: rangeTo });
                if (!cancelled) setRecords(data.filter(r => r.createdById === user.uid));
            } catch {
                if (!cancelled) toast.error('통계 데이터를 불러오지 못했습니다.');
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();
        return () => { cancelled = true; };
    }, [user?.uid, rangeFrom, rangeTo]);

    const viewMonthRecords = useMemo(() => records.filter(r => getMonthKey(r.date) === viewMonthKey), [records, viewMonthKey]);
    const prevMonthRecords = useMemo(() => records.filter(r => getMonthKey(r.date) === prevMonthKey), [records, prevMonthKey]);

    /* ── 보고 있는 달 요약(지난달 대비 증감 포함) ── */
    const summary = useMemo(() => {
        const count = viewMonthRecords.length;
        const participants = viewMonthRecords.reduce((s, r) => s + getRecordParticipants(r), 0);
        const sessions = viewMonthRecords.reduce((s, r) => s + (r.session ?? 0), 0);
        const avgSession = count > 0 ? (sessions / count).toFixed(1) : '0';

        const prevCount = prevMonthRecords.length;
        const prevParticipants = prevMonthRecords.reduce((s, r) => s + getRecordParticipants(r), 0);
        const countChange = prevCount > 0 ? Math.round(((count - prevCount) / prevCount) * 100) : (count > 0 ? 100 : 0);
        const participantsChange = prevParticipants > 0 ? Math.round(((participants - prevParticipants) / prevParticipants) * 100) : (participants > 0 ? 100 : 0);

        return { count, participants, avgSession, countChange, participantsChange };
    }, [viewMonthRecords, prevMonthRecords]);

    /* ── 월별 추이 — 보고 있는 달로 끝나는 6개월 ── */
    const monthlyTrend = useMemo(() => {
        const months: Record<string, number> = {};
        for (let i = 5; i >= 0; i--) {
            months[ymKey(addMonths(monthAnchor, -i))] = 0;
        }
        records.forEach(r => {
            const k = getMonthKey(r.date);
            if (k && k in months) months[k]++;
        });
        const entries = Object.entries(months);
        const maxVal = Math.max(...entries.map(([, v]) => v), 1);
        return { entries, maxVal };
    }, [records, monthAnchor]);

    /* ── 사업별 분포 ── */
    const categoryDist = useMemo(() => {
        const map: Record<string, number> = {};
        viewMonthRecords.forEach(r => {
            const name = r.category?.name || '기타 사업';
            map[name] = (map[name] || 0) + 1;
        });
        const sorted = Object.entries(map).sort((a, b) => b[1] - a[1]);
        const total = viewMonthRecords.length || 1;
        return { sorted, total };
    }, [viewMonthRecords]);

    /* ── 실적 유형별 분포 ── */
    const typeDist = useMemo(() => {
        const map: Record<string, number> = {};
        viewMonthRecords.forEach(r => { map[r.recordType] = (map[r.recordType] || 0) + 1; });
        const total = viewMonthRecords.length || 1;
        const entries = Object.entries(map).sort((a, b) => b[1] - a[1]);

        // CSS conic-gradient용 세그먼트 계산 — 직전 세그먼트의 end를 이어받아 누적
        const segments: { type: string; count: number; pct: number; start: number; end: number }[] = [];
        for (const [type, count] of entries) {
            const pct = (count / total) * 100;
            const start = segments[segments.length - 1]?.end ?? 0;
            segments.push({ type, count, pct, start, end: start + pct });
        }
        return { entries, total, segments };
    }, [viewMonthRecords]);

    /* ── 최근 활동 ── */
    const recentRecords = useMemo(() =>
        [...viewMonthRecords].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5),
        [viewMonthRecords]
    );

    if (loading) {
        return (
            <div className="max-w-lg mx-auto animate-fade-in">
                <SkeletonBox className="h-6 w-32 mb-4" />
                <div className="grid grid-cols-3 gap-2 mb-6">
                    <SkeletonBox className="h-24 rounded-xl" />
                    <SkeletonBox className="h-24 rounded-xl" />
                    <SkeletonBox className="h-24 rounded-xl" />
                </div>
                <SkeletonList count={4} />
            </div>
        );
    }

    // 달을 옮겨 가며 보므로, 비어 있을 때도 이동 수단은 남겨 둔다.
    const monthNav = (
        <div className="flex items-center justify-between">
            <h1 className="text-lg font-bold text-surface-900 dark:text-surface-100">내 통계</h1>
            <div className="flex items-center gap-1">
                <button
                    type="button"
                    onClick={() => setMonthAnchor(m => addMonths(m, -1))}
                    aria-label="이전 달"
                    className="w-8 h-8 rounded-lg border border-surface-200 dark:border-surface-700 text-surface-600 dark:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-800"
                >
                    ‹
                </button>
                <span className="text-sm font-semibold text-surface-900 dark:text-surface-100 tabular-nums min-w-[92px] text-center">
                    {formatMonthLabel(viewMonthKey)}
                </span>
                <button
                    type="button"
                    onClick={() => setMonthAnchor(m => addMonths(m, 1))}
                    disabled={isCurrentMonth}
                    aria-label="다음 달"
                    className="w-8 h-8 rounded-lg border border-surface-200 dark:border-surface-700 text-surface-600 dark:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-800 disabled:opacity-30"
                >
                    ›
                </button>
            </div>
        </div>
    );

    if (viewMonthRecords.length === 0) {
        return (
            <div className="max-w-lg mx-auto animate-fade-in space-y-4">
                {monthNav}
                <div className="glass-card p-12 text-center">
                    <div className="text-4xl mb-3">📊</div>
                    <p className="text-surface-400 font-medium">
                        {records.length === 0
                            ? '통계를 보려면 먼저 실적을 입력해주세요'
                            : `${formatMonthLabel(viewMonthKey)}에 입력한 실적이 없습니다`}
                    </p>
                    <p className="text-xs text-surface-300 dark:text-surface-500 mt-1">
                        {records.length === 0
                            ? '실적 등록 탭에서 기록을 추가하면 여기에 통계가 표시됩니다'
                            : '화살표로 다른 달을 볼 수 있습니다'}
                    </p>
                </div>
            </div>
        );
    }

    return (
        <div className="max-w-lg mx-auto animate-fade-in space-y-5">
            {monthNav}

            {/* ─── 보고 있는 달 요약 카드 ─── */}
            <section>
                <h2 className="text-xs font-semibold text-surface-500 dark:text-surface-400 mb-2">
                    {formatMonthLabel(viewMonthKey)} 요약
                </h2>
                <div className="grid grid-cols-3 gap-2">
                    <SummaryCard value={summary.count} unit="건" label="실적 입력" change={summary.countChange} />
                    <SummaryCard value={summary.participants} unit="명" label="수혜 인원" change={summary.participantsChange} />
                    <SummaryCard value={summary.avgSession} unit="회" label="평균 회기" />
                </div>
            </section>

            {/* ─── 월별 실적 추이 (가로 막대) ─── */}
            <section className="glass-card p-4">
                <h2 className="text-sm font-semibold text-surface-900 dark:text-surface-100 mb-3">📈 월별 실적 추이</h2>
                <div className="space-y-2.5">
                    {monthlyTrend.entries.map(([month, count]) => {
                        const widthPct = (count / monthlyTrend.maxVal) * 100;
                        const isCurrent = month === viewMonthKey;
                        return (
                            <div key={month} className="flex items-center gap-2">
                                <span className={`text-xs w-10 text-right shrink-0 ${isCurrent ? 'font-bold text-primary-600 dark:text-primary-400' : 'text-surface-500 dark:text-surface-400'}`}>
                                    {formatShortMonth(month)}
                                </span>
                                <div className="flex-1 h-6 bg-surface-100 dark:bg-surface-800 rounded-lg overflow-hidden">
                                    <div
                                        className={`h-full rounded-lg transition-all duration-700 ease-out ${isCurrent ? 'bg-gradient-to-r from-primary-500 to-primary-400' : 'bg-surface-300 dark:bg-surface-600'}`}
                                        style={{ width: `${Math.max(widthPct, count > 0 ? 4 : 0)}%` }}
                                    />
                                </div>
                                <span className={`text-xs w-8 text-right shrink-0 font-semibold ${isCurrent ? 'text-primary-600 dark:text-primary-400' : 'text-surface-600 dark:text-surface-300'}`}>
                                    {count}
                                </span>
                            </div>
                        );
                    })}
                </div>
            </section>

            {/* ─── 실적 유형별 비율 (도넛) ─── */}
            <section className="glass-card p-4">
                <h2 className="text-sm font-semibold text-surface-900 dark:text-surface-100 mb-3">🏷 실적 유형별 비율 <span className="text-xs font-normal text-surface-400">· {formatShortMonth(viewMonthKey)}</span></h2>
                <div className="flex items-center gap-5">
                    {/* CSS 도넛 차트 */}
                    <div className="relative w-28 h-28 shrink-0">
                        <div
                            className="w-full h-full rounded-full"
                            style={{
                                background: `conic-gradient(${typeDist.segments.map(s => {
                                    const color = s.type === 'INDIVIDUAL' ? '#3b82f6'
                                        : s.type === 'ATTENDANCE' ? '#10b981'
                                        : s.type === 'AGGREGATE' ? '#a855f7'
                                        : s.type === 'PARTNER' ? '#f59e0b'
                                        : '#f43f5e';
                                    return `${color} ${s.start}% ${s.end}%`;
                                }).join(', ')})`,
                            }}
                        />
                        <div className="absolute inset-3 bg-white dark:bg-surface-800 rounded-full flex items-center justify-center">
                            <div className="text-center">
                                <p className="text-lg font-bold text-surface-900 dark:text-surface-100">{records.length}</p>
                                <p className="text-[9px] text-surface-400">전체</p>
                            </div>
                        </div>
                    </div>
                    {/* 범례 */}
                    <div className="flex-1 space-y-1.5">
                        {typeDist.entries.map(([type, count]) => (
                            <div key={type} className="flex items-center gap-2">
                                <div className={`w-2.5 h-2.5 rounded-full shrink-0 ${TYPE_COLORS[type]?.bg || 'bg-surface-400'}`} />
                                <span className="text-xs text-surface-600 dark:text-surface-300 flex-1 truncate">
                                    {RECORD_TYPE_LABEL[type as RecordType] || type}
                                </span>
                                <span className="text-xs font-semibold text-surface-900 dark:text-surface-100">{count}건</span>
                                <span className="text-[10px] text-surface-400 w-10 text-right">
                                    {Math.round((count / typeDist.total) * 100)}%
                                </span>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* ─── 사업별 실적 분포 ─── */}
            <section className="glass-card p-4">
                <h2 className="text-sm font-semibold text-surface-900 dark:text-surface-100 mb-3">📁 사업별 실적 분포 <span className="text-xs font-normal text-surface-400">· {formatShortMonth(viewMonthKey)}</span></h2>
                <div className="space-y-3">
                    {categoryDist.sorted.slice(0, 8).map(([name, count]) => {
                        const pct = Math.round((count / categoryDist.total) * 100);
                        return (
                            <div key={name}>
                                <div className="flex items-center justify-between mb-1">
                                    <span className="text-xs text-surface-700 dark:text-surface-300 font-medium truncate flex-1 mr-2">{name}</span>
                                    <span className="text-xs text-surface-500 dark:text-surface-400 shrink-0">{count}건 ({pct}%)</span>
                                </div>
                                <div className="h-2 bg-surface-100 dark:bg-surface-800 rounded-full overflow-hidden">
                                    <div
                                        className="h-full bg-gradient-to-r from-primary-500 to-primary-300 dark:from-primary-600 dark:to-primary-400 rounded-full transition-all duration-700 ease-out"
                                        style={{ width: `${Math.max(pct, 2)}%` }}
                                    />
                                </div>
                            </div>
                        );
                    })}
                    {categoryDist.sorted.length > 8 && (
                        <p className="text-xs text-surface-400 text-center">외 {categoryDist.sorted.length - 8}개 사업</p>
                    )}
                </div>
            </section>

            {/* ─── 최근 활동 ─── */}
            <section className="glass-card p-4">
                <h2 className="text-sm font-semibold text-surface-900 dark:text-surface-100 mb-3">📅 최근 활동 <span className="text-xs font-normal text-surface-400">· {formatShortMonth(viewMonthKey)}</span></h2>
                <div className="space-y-2">
                    {recentRecords.map(rec => (
                        <div key={rec.id} className="flex items-center gap-3 py-2 border-b border-surface-100 dark:border-surface-800 last:border-0">
                            <div className={`w-2 h-2 rounded-full shrink-0 ${TYPE_COLORS[rec.recordType]?.bg || 'bg-surface-400'}`} />
                            <div className="flex-1 min-w-0">
                                <p className="text-sm text-surface-900 dark:text-surface-100 font-medium truncate">{rec.category?.name || '기타 사업'}</p>
                                <p className="text-[11px] text-surface-400">{rec.date.slice(0, 10)} · {RECORD_TYPE_LABEL[rec.recordType]} · {rec.session}회기</p>
                            </div>
                            <span className="text-sm font-bold text-primary-600 dark:text-primary-400 shrink-0">
                                {getRecordParticipants(rec)}명
                            </span>
                        </div>
                    ))}
                </div>
            </section>
        </div>
    );
}

/* ── 요약 카드 서브 컴포넌트 ─── */

function SummaryCard({ value, unit, label, change }: { value: number | string; unit: string; label: string; change?: number }) {
    return (
        <div className="glass-card p-3 text-center">
            <p className="text-2xl font-bold text-primary-600 dark:text-primary-400">
                {typeof value === 'number' ? value.toLocaleString() : value}
            </p>
            <p className="text-[10px] text-surface-500 dark:text-surface-400 mt-0.5">{label}({unit})</p>
            {change != null && change !== 0 && (
                <span className={`text-[10px] font-medium block mt-0.5 ${change > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-blue-600 dark:text-blue-400'}`}>
                    {change > 0 ? '▲' : '▼'} {Math.abs(change)}%
                </span>
            )}
        </div>
    );
}
