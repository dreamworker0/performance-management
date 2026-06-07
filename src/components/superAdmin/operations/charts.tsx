/**
 * 운영 대시보드 전용 프레젠테이션 컴포넌트.
 * admin 통계(GraphStatsTab)와 시각 언어는 비슷하지만, superAdmin 대시보드가
 * 독립적으로 진화할 수 있도록 의도적으로 별도 작성한다.
 */
import type { ReactNode } from 'react';
import {
    AreaChart, Area, XAxis, YAxis, CartesianGrid, ResponsiveContainer,
    PieChart, Pie, Cell, Tooltip,
} from 'recharts';
import { PALETTE } from './constants';

// 카드 래퍼 (제목 + 선택적 부제 + 우측 액션)
export function Section({ title, subtitle, right, children, className = '' }: {
    title: string; subtitle?: string; right?: ReactNode; children: ReactNode; className?: string;
}) {
    return (
        <div className={`bg-surface-50 dark:bg-surface-900/50 p-5 rounded-2xl border border-surface-100 dark:border-surface-700 shadow-sm ${className}`}>
            <div className="flex items-start justify-between gap-2 mb-4">
                <div>
                    <h2 className="text-base font-semibold text-surface-900 dark:text-surface-100">{title}</h2>
                    {subtitle && <p className="text-xs text-surface-400 dark:text-surface-500 mt-0.5">{subtitle}</p>}
                </div>
                {right}
            </div>
            {children}
        </div>
    );
}

// KPI 카드 (아이콘 칩 + 라벨 + 값)
export function StatCard({ icon, label, value, accent }: {
    icon: ReactNode; label: string; value: number; accent: string;
}) {
    return (
        <div className="bg-surface-50 dark:bg-surface-800/60 rounded-2xl p-5 border border-surface-100 dark:border-surface-700 shadow-sm">
            <div className="flex items-center gap-3">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${accent}`}>
                    {icon}
                </div>
                <div className="min-w-0">
                    <div className="text-sm text-surface-500 dark:text-surface-400 truncate">{label}</div>
                    <div className="text-2xl font-bold text-surface-900 dark:text-surface-100 tabular-nums">{value.toLocaleString('ko-KR')}</div>
                </div>
            </div>
        </div>
    );
}

// recharts 공용 툴팁
export function ChartTooltip({ active, payload, label, unit = '' }: {
    active?: boolean; payload?: Array<{ name?: string; value?: number }>; label?: string; unit?: string;
}) {
    if (!active || !payload?.length) return null;
    return (
        <div className="rounded-lg bg-surface-900/90 dark:bg-surface-700 px-3 py-2 text-xs text-white shadow-lg">
            <div className="font-medium">{label ?? payload[0]?.name}</div>
            <div>{payload[0]?.value?.toLocaleString('ko-KR')}{unit}</div>
        </div>
    );
}

// 월별 추이 영역 차트
export function AreaTrend({ data, color = '#6366f1', unit = '건' }: {
    data: Array<{ label: string; value: number }>;
    color?: string;
    unit?: string;
}) {
    return (
        <ResponsiveContainer width="100%" height={240}>
            <AreaChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <defs>
                    <linearGradient id="areaTrendFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={color} stopOpacity={0.35} />
                        <stop offset="100%" stopColor={color} stopOpacity={0.02} />
                    </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="currentColor" className="text-surface-200 dark:text-surface-700" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} stroke="currentColor" className="text-surface-400" />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} stroke="currentColor" className="text-surface-400" />
                <Tooltip content={<ChartTooltip unit={unit} />} cursor={{ stroke: 'rgba(148,163,184,0.3)' }} />
                <Area type="monotone" dataKey="value" stroke={color} strokeWidth={2} fill="url(#areaTrendFill)" />
            </AreaChart>
        </ResponsiveContainer>
    );
}

// 도넛 + 우측 범례 (중앙 합계)
export function DonutWithLegend({ data, centerLabel = '계', unit = '' }: {
    data: Array<{ name: string; value: number; color: string }>;
    centerLabel?: string;
    unit?: string;
}) {
    const filtered = data.filter((d) => d.value > 0);
    const total = filtered.reduce((s, d) => s + d.value, 0);
    if (total === 0) return <div className="flex items-center justify-center py-12 text-surface-400">데이터가 없습니다.</div>;
    return (
        <div className="flex items-center justify-center gap-6 flex-wrap">
            <div className="relative flex-shrink-0">
                <ResponsiveContainer width={180} height={180}>
                    <PieChart>
                        <Pie data={filtered} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={55} outerRadius={80} paddingAngle={3} startAngle={90} endAngle={-270} stroke="none">
                            {filtered.map((d, i) => <Cell key={i} fill={d.color} />)}
                        </Pie>
                        <Tooltip content={<ChartTooltip unit={unit} />} />
                    </PieChart>
                </ResponsiveContainer>
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                    <span className="text-2xl font-bold text-surface-800 dark:text-surface-100 tabular-nums">{total.toLocaleString()}</span>
                    <span className="text-xs text-surface-400 dark:text-surface-500">{centerLabel}</span>
                </div>
            </div>
            <div className="space-y-2.5 min-w-[140px] max-h-[200px] overflow-y-auto pr-1">
                {filtered.map((d, i) => (
                    <div key={i} className="flex items-center gap-2">
                        <span className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: d.color }} />
                        <span className="text-sm text-surface-600 dark:text-surface-300">{d.name}</span>
                        <span className="text-sm font-bold text-surface-800 dark:text-surface-100 ml-auto tabular-nums">{d.value.toLocaleString()}{unit}</span>
                        <span className="text-[11px] text-surface-400 dark:text-surface-500 w-10 text-right tabular-nums">{((d.value / total) * 100).toFixed(1)}%</span>
                    </div>
                ))}
            </div>
        </div>
    );
}

// 랭킹 프로그레스바 리스트 (팔레트 순환)
export function ProgressList({ items, unit = '', sub }: {
    items: Array<{ label: string; value: number; sub?: string }>;
    unit?: string;
    sub?: boolean;
}) {
    const rows = items.filter((i) => i.value > 0);
    const max = Math.max(...rows.map((i) => i.value), 1);
    if (rows.length === 0) return <div className="flex items-center justify-center py-12 text-surface-400">데이터가 없습니다.</div>;
    return (
        <div className="space-y-2.5">
            {rows.map((it, i) => (
                <div key={`${it.label}-${i}`}>
                    <div className="flex items-center justify-between mb-1 gap-2">
                        <span className="text-sm text-surface-600 dark:text-surface-300 truncate">
                            <span className="text-surface-400 mr-1.5 tabular-nums">{i + 1}</span>{it.label}
                            {sub && it.sub && <span className="text-xs text-surface-400 ml-1.5">{it.sub}</span>}
                        </span>
                        <span className="text-sm font-semibold text-surface-800 dark:text-surface-100 tabular-nums shrink-0">{it.value.toLocaleString()}{unit}</span>
                    </div>
                    <div className="h-2.5 bg-surface-100 dark:bg-surface-800 rounded-full overflow-hidden">
                        <div className="h-full rounded-full transition-all duration-500" style={{ width: `${(it.value / max) * 100}%`, backgroundColor: PALETTE[i % PALETTE.length] }} />
                    </div>
                </div>
            ))}
        </div>
    );
}
