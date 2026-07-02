/**
 * 운영 대시보드 중 recharts를 실제로 사용하는 차트 컴포넌트만 모은 파일.
 * charts.tsx의 셸 프리미티브(Section·StatCard·ProgressList)는 recharts를 쓰지 않으므로,
 * 이 파일을 분리해 recharts(≈365KB)가 대시보드 셸의 정적 의존성에 딸려오지 않게 한다.
 * OperationsDashboard는 이 파일을 지연 import(lazy)해 셸을 먼저 렌더한다.
 */
import {
    AreaChart, Area, XAxis, YAxis, CartesianGrid, ResponsiveContainer,
    PieChart, Pie, Cell, Tooltip,
} from 'recharts';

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
            <div className="relative shrink-0">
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
                        <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: d.color }} />
                        <span className="text-sm text-surface-600 dark:text-surface-300">{d.name}</span>
                        <span className="text-sm font-bold text-surface-800 dark:text-surface-100 ml-auto tabular-nums">{d.value.toLocaleString()}{unit}</span>
                        <span className="text-[11px] text-surface-400 dark:text-surface-500 w-10 text-right tabular-nums">{((d.value / total) * 100).toFixed(1)}%</span>
                    </div>
                ))}
            </div>
        </div>
    );
}
