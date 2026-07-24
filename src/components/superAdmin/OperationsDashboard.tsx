/**
 * OperationsDashboard — 슈퍼관리자 운영 대시보드 (실적관리 도메인)
 *
 * Firestore(기관 신청·승인·멤버·피드백)와 superAdmin 전용 크로스-기관 집계 API
 * (실적·이용자·사업)를 결합한 운영 현황판.
 * - 데이터 로드: ./operations/useOperationsData
 * - 프레젠테이션: ./operations/charts
 * - platform 집계 API가 실패하면(예: superAdmin 테스트 모드) 해당 섹션만 비고
 *   Firestore 섹션은 정상 렌더된다.
 */
import { Suspense, useMemo, type ReactNode } from 'react';
import {
    BuildingIcon, UsersLargeGroupIcon, UserIcon, ClipboardCheckIcon,
    ChartBarIcon, DocumentTextIcon, ChatIcon, RefreshIcon,
} from '../icons';
import { useOperationsData } from './operations/useOperationsData';
import { Section, StatCard, ProgressList } from './operations/charts';
import { PALETTE } from './operations/constants';
import { lazyWithRetry } from '../../lib/lazyWithRetry';

// recharts를 쓰는 차트만 별도 청크로 분리해 지연 로딩한다(운영 대시보드 셸을 먼저 렌더).
const AreaTrend = lazyWithRetry(() => import('./operations/rechartsCharts').then((m) => ({ default: m.AreaTrend })));
const DonutWithLegend = lazyWithRetry(() => import('./operations/rechartsCharts').then((m) => ({ default: m.DonutWithLegend })));

const CHART_FALLBACK = (
    <div className="flex items-center justify-center h-[200px] text-sm text-surface-400 dark:text-surface-500">
        차트 불러오는 중…
    </div>
);

const RECORD_TYPE_LABELS: Record<string, string> = {
    INDIVIDUAL: '개별',
    ATTENDANCE: '출석',
    AGGREGATE: '집계',
    PARTNER: '단체',
    STAFF: '직원',
};

interface KpiDef { icon: ReactNode; label: string; value: number; accent: string; }

export default function OperationsDashboard() {
    const { loading, overview, trend, topOrgs, platform, lastUpdated, refresh } = useOperationsData();

    // ── KPI 카드 (Firestore + API) ──
    const kpiCards = useMemo<KpiDef[]>(() => {
        const fs: KpiDef[] = [
            { icon: <BuildingIcon className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />, label: '승인 기관', value: overview?.approvedOrgs ?? 0, accent: 'bg-emerald-100 dark:bg-emerald-500/15' },
            { icon: <BuildingIcon className="w-5 h-5 text-sky-600 dark:text-sky-400" />, label: '활성 기관', value: overview?.activeOrgs ?? 0, accent: 'bg-sky-100 dark:bg-sky-500/15' },
            { icon: <UsersLargeGroupIcon className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />, label: '총 가입자', value: overview?.totalMembers ?? 0, accent: 'bg-indigo-100 dark:bg-indigo-500/15' },
        ];
        const api: KpiDef[] = platform ? [
            { icon: <UserIcon className="w-5 h-5 text-teal-600 dark:text-teal-400" />, label: '총 이용자', value: platform.kpi.totalClients, accent: 'bg-teal-100 dark:bg-teal-500/15' },
            { icon: <ClipboardCheckIcon className="w-5 h-5 text-amber-600 dark:text-amber-400" />, label: '총 실적건수', value: platform.kpi.totalRecords, accent: 'bg-amber-100 dark:bg-amber-500/15' },
            { icon: <ChartBarIcon className="w-5 h-5 text-violet-600 dark:text-violet-400" />, label: '세부사업 수', value: platform.kpi.totalCategories, accent: 'bg-violet-100 dark:bg-violet-500/15' },
        ] : [];
        const tail: KpiDef[] = [
            { icon: <DocumentTextIcon className="w-5 h-5 text-orange-600 dark:text-orange-400" />, label: '승인 대기', value: overview?.pendingApps ?? 0, accent: 'bg-orange-100 dark:bg-orange-500/15' },
            { icon: <ChatIcon className="w-5 h-5 text-rose-600 dark:text-rose-400" />, label: '미확인 의견', value: overview?.unreadFeedback ?? 0, accent: 'bg-rose-100 dark:bg-rose-500/15' },
        ];
        return [...fs, ...api, ...tail];
    }, [overview, platform]);

    // ── API 집계 파생 데이터 ──
    const recordTypeDonut = useMemo(() => {
        if (!platform) return [];
        return platform.recordTypes.map((r, i) => ({
            name: RECORD_TYPE_LABELS[r.type] ?? r.type,
            value: r.count,
            color: PALETTE[i % PALETTE.length],
        }));
    }, [platform]);

    const genderDonut = useMemo(() => {
        if (!platform) return [];
        const g = platform.clientGender;
        return [
            { name: '여성', value: g.female, color: '#ec4899' },
            { name: '남성', value: g.male, color: '#3b82f6' },
            { name: '미상', value: g.unknown, color: '#94a3b8' },
        ];
    }, [platform]);

    const recordTrend = useMemo(() => {
        if (!platform) return [];
        return platform.monthlyTrend.map((m) => ({ label: `${Number(m.month.slice(5))}월`, value: m.count }));
    }, [platform]);

    const orgRecordRank = useMemo(() => {
        if (!platform) return [];
        return platform.topOrgsByRecords.map((o) => ({ label: o.name, value: o.count }));
    }, [platform]);

    const orgSizeItems = useMemo(() => {
        if (!platform) return [];
        return platform.orgSizeBuckets.map((b) => ({ label: b.label, value: b.count }));
    }, [platform]);

    // ── Firestore 파생: 신규 승인 추이 / 신청 상태 분포 ──
    const newOrgTrend = useMemo(() => trend.map((t) => ({ label: t.month, value: t.count })), [trend]);

    const statusDonut = useMemo(() => {
        if (!overview) return [];
        return [
            { name: '승인', value: overview.approvedOrgs, color: '#22c55e' },
            { name: '대기', value: overview.pendingApps, color: '#f59e0b' },
            { name: '반려', value: overview.rejectedApps, color: '#ef4444' },
            { name: '삭제', value: overview.deletedOrgs, color: '#94a3b8' },
        ];
    }, [overview]);

    if (loading && !overview) {
        return (
            <div className="flex items-center justify-center py-20">
                <div className="w-8 h-8 spinner" />
            </div>
        );
    }

    return (
        <div className="animate-fade-in space-y-6">
            {/* 헤더 */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <h1 className="text-2xl font-bold text-surface-900 dark:text-surface-100 shrink-0">운영 대시보드</h1>
                <div className="flex flex-col items-end gap-1">
                    <button onClick={refresh} disabled={loading} className="btn-ghost w-fit text-sm flex items-center gap-1 disabled:opacity-50">
                        <RefreshIcon className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                        새로고침
                    </button>
                    {lastUpdated && (
                        <div className="text-xs text-surface-500 dark:text-surface-400">
                            {lastUpdated.toLocaleString('ko-KR', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })} 기준
                        </div>
                    )}
                </div>
            </div>

            {/* KPI 카드 */}
            <div className="grid grid-cols-2 lg:grid-cols-4 2xl:grid-cols-8 gap-3">
                {kpiCards.map((c) => (
                    <StatCard key={c.label} icon={c.icon} label={c.label} value={c.value} accent={c.accent} />
                ))}
            </div>

            {/* 실적 추이 + 유형 분포 (API) */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <Section title="월별 실적 추이" subtitle="최근 12개월 · 전체 기관" className="lg:col-span-2">
                    {platform
                        ? <Suspense fallback={CHART_FALLBACK}><AreaTrend data={recordTrend} unit="건" /></Suspense>
                        : <NoData />}
                </Section>
                <Section title="실적 유형 분포" subtitle="5유형 건수">
                    {platform
                        ? <Suspense fallback={CHART_FALLBACK}><DonutWithLegend data={recordTypeDonut} unit="건" /></Suspense>
                        : <NoData />}
                </Section>
            </div>

            {/* 이용자 성별 + 기관 규모 (API) */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <Section title="이용자 성별 분포" subtitle="전체 기관 이용자">
                    {platform
                        ? <Suspense fallback={CHART_FALLBACK}><DonutWithLegend data={genderDonut} unit="명" /></Suspense>
                        : <NoData />}
                </Section>
                <Section title="기관 규모 분포" subtitle="가입자 수 구간별 기관 수">
                    {platform
                        ? <ProgressList items={orgSizeItems} unit="개" />
                        : <NoData />}
                </Section>
            </div>

            {/* 랭킹 (API) — 기관 단위 집계만 노출. 세부사업 단위 랭킹은 기관 내부 정보라 제외. */}
            <Section title="실적 상위 기관" subtitle="Top 10 · 전체 기간">
                {platform
                    ? <ProgressList items={orgRecordRank} unit="건" />
                    : <NoData />}
            </Section>

            {!platform && (
                <p className="text-xs text-amber-600 dark:text-amber-400">
                    * 실적·이용자 집계는 슈퍼관리자 권한으로 직접 로그인했을 때만 표시됩니다. (테스트 모드에서는 표시되지 않습니다.)
                </p>
            )}

            {/* 기관 신청 현황 (Firestore) */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <Section title="월별 신규 승인 기관" subtitle="최근 6개월" className="lg:col-span-2">
                    <Suspense fallback={CHART_FALLBACK}><AreaTrend data={newOrgTrend} color="#22c55e" unit="곳" /></Suspense>
                </Section>
                <Section title="기관 신청 상태">
                    <Suspense fallback={CHART_FALLBACK}><DonutWithLegend data={statusDonut} unit="곳" /></Suspense>
                </Section>
            </div>

            {/* 가입자 상위 기관 (Firestore) */}
            <Section title="가입자 수 상위 기관" subtitle="Top 10">
                <ProgressList items={topOrgs.map((o) => ({ label: o.name, value: o.members }))} unit="명" />
            </Section>

            <p className="text-xs text-surface-400 dark:text-surface-500">
                * 실적·이용자·사업 집계는 전체 기관을 합산한 값입니다. 기관별 상세는 각 기관 통계 화면에서 확인하세요.
            </p>
        </div>
    );
}

function NoData() {
    return <div className="flex items-center justify-center py-12 text-sm text-surface-400">데이터 없음</div>;
}
