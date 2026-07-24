/**
 * 운영 대시보드 전용 프레젠테이션 컴포넌트.
 * admin 통계(GraphStatsTab)와 시각 언어는 비슷하지만, superAdmin 대시보드가
 * 독립적으로 진화할 수 있도록 의도적으로 별도 작성한다.
 */
import type { ReactNode } from 'react';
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
        <div className="bg-surface-50 dark:bg-surface-800/60 rounded-2xl p-4 border border-surface-100 dark:border-surface-700 shadow-sm">
            <div className="flex items-center gap-2.5">
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${accent}`}>
                    {icon}
                </div>
                <div className="min-w-0">
                    <div className="text-xs text-surface-500 dark:text-surface-400 truncate">{label}</div>
                    <div className="text-xl font-bold text-surface-900 dark:text-surface-100 tabular-nums truncate">{value.toLocaleString('ko-KR')}</div>
                </div>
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
