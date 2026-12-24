import { useState } from 'react';
import type {
    AdminPageKey,
    AdminPagePermissionLevel,
    AdminPagePermissions,
    OverridableRole,
    RolePermissionTemplates,
} from '../../types/user';
import { ADMIN_PAGE_KEYS, resolveRolePermissions } from '../../types/user';
import { ADMIN_MENU_GUIDE } from '../../lib/adminMenuGuide';

// 우측 상세 패널 공통 헬퍼 — 이용자 관리 패널과 동일한 시각 패턴(.agent/skills/detail-panel-pattern)
export function EmpSection({
    title,
    children,
    collapsible = false,
    defaultOpen = true,
}: {
    title: string;
    children: React.ReactNode;
    collapsible?: boolean;
    defaultOpen?: boolean;
}) {
    const [open, setOpen] = useState(defaultOpen);
    if (!collapsible) {
        return (
            <div>
                <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 mb-2">{title}</p>
                {children}
            </div>
        );
    }
    return (
        <div>
            <button
                type="button"
                onClick={() => setOpen((v) => !v)}
                className="w-full flex items-center justify-between mb-2 text-left group"
            >
                <span className="text-sm font-semibold text-surface-900 dark:text-surface-100 group-hover:text-primary-600 dark:group-hover:text-primary-400 transition-colors">
                    {title}
                </span>
                <svg
                    className={`w-4 h-4 text-surface-500 transition-transform ${open ? 'rotate-180' : ''}`}
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                >
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
            </button>
            {open && children}
        </div>
    );
}

export function EmpInfoRow({ label, value }: { label: string; value: React.ReactNode }) {
    return (
        <div>
            <p className="text-xs text-surface-500 mb-0.5">{label}</p>
            <div className="text-sm text-surface-900 dark:text-surface-100">{value}</div>
        </div>
    );
}

export function EmpEditField({ label, children, colSpan }: { label: string; children: React.ReactNode; colSpan?: boolean }) {
    return (
        <div className={colSpan ? 'col-span-2' : ''}>
            <p className="text-xs text-surface-500 mb-1">{label}</p>
            {children}
        </div>
    );
}

const EMP_PAGE_LABELS: Record<AdminPageKey, string> = {
    dashboard: '📊 실적 현황판',
    employees: '👥 직원 관리',
    clients: '👤 이용자 관리',
    partners: '🏢 단체 관리',
    categories: '📂 사업 관리',
    records: '✏️ 실적 입력',
    enrollments: '📅 출석부 관리',
    progress: '📈 진척률',
    master: '⚙️ 마스터 데이터',
};

export function PermissionsPanel({
    employeeId,
    employeeRole,
    userOverride,
    orgTemplates,
    onUpdate,
}: {
    employeeId: string;
    employeeRole: OverridableRole;
    userOverride: AdminPagePermissions | null;
    orgTemplates: RolePermissionTemplates | null;
    onUpdate: (empId: string, permissions: AdminPagePermissions | null) => Promise<void>;
}) {
    const hasOverride = !!userOverride && Object.keys(userOverride).length > 0;
    // 표시용 권한: override가 있으면 그것, 아니면 직책 기본값
    const effective = resolveRolePermissions(employeeRole, userOverride, orgTemplates);
    const opts: { value: AdminPagePermissionLevel; label: string }[] = [
        { value: 'none', label: '숨김' },
        { value: 'read', label: '보기' },
        { value: 'write', label: '쓰기' },
    ];

    async function toggleOverride(next: boolean) {
        if (next) {
            // 기본값을 시작점으로 사용자별 override 생성
            await onUpdate(employeeId, { ...effective });
        } else {
            await onUpdate(employeeId, null);
        }
    }

    return (
        <div className="space-y-3">
            <label className="flex items-center justify-between px-3.5 py-2.5 rounded-lg border border-surface-200 dark:border-surface-700 bg-surface-50/50 dark:bg-surface-900/40 cursor-pointer select-none">
                <div className="flex flex-col">
                    <span className="text-sm font-semibold text-surface-900 dark:text-surface-100">
                        이 직원만 따로 설정
                    </span>
                    <span className="text-[11px] text-surface-500 dark:text-surface-400 mt-0.5">
                        {hasOverride
                            ? '아래 값으로 개별 설정되어 있습니다.'
                            : '마스터 데이터의 “직책 권한” 탭에서 정한 기본값을 따릅니다.'}
                    </span>
                </div>
                <input
                    type="checkbox"
                    checked={hasOverride}
                    onChange={(e) => toggleOverride(e.target.checked)}
                    className="w-4 h-4 accent-primary-600"
                />
            </label>
            {employeeRole !== 'teamLeader' && (
                <p className="text-xs leading-relaxed text-surface-600 dark:text-surface-400">
                    {ADMIN_MENU_GUIDE}
                </p>
            )}
            <div
                className={`space-y-1 border border-surface-200/80 dark:border-surface-700/80 rounded-xl p-3.5 select-none ${
                    hasOverride
                        ? 'bg-surface-50/50 dark:bg-surface-900/40'
                        : 'bg-surface-100/40 dark:bg-surface-900/20 opacity-70'
                }`}
            >
                {ADMIN_PAGE_KEYS.map((key) => {
                    const currentPerm = effective[key] ?? 'none';
                    return (
                        <div
                            key={key}
                            className="flex items-center justify-between py-2 border-b border-surface-200/40 dark:border-surface-800/40 last:border-0"
                        >
                            <span className="text-xs font-semibold text-surface-800 dark:text-surface-200 flex-1 min-w-0 truncate pr-2">
                                {EMP_PAGE_LABELS[key]}
                            </span>
                            <div className="flex items-center rounded-lg overflow-hidden border border-surface-200 dark:border-surface-700 shrink-0">
                                {opts.map((opt, idx) => {
                                    const isActive = currentPerm === opt.value;
                                    const colorMap: Record<string, string> = {
                                        none: isActive
                                            ? 'bg-surface-500 dark:bg-surface-500 text-white'
                                            : 'bg-white dark:bg-surface-800 text-surface-400 dark:text-surface-500 hover:bg-surface-100 dark:hover:bg-surface-700',
                                        read: isActive
                                            ? 'bg-primary-500 dark:bg-primary-600 text-white'
                                            : 'bg-white dark:bg-surface-800 text-surface-400 dark:text-surface-500 hover:bg-primary-50 dark:hover:bg-primary-950/30',
                                        write: isActive
                                            ? 'bg-accent-500 dark:bg-accent-600 text-white'
                                            : 'bg-white dark:bg-surface-800 text-surface-400 dark:text-surface-500 hover:bg-accent-50 dark:hover:bg-accent-950/30',
                                    };
                                    return (
                                        <button
                                            key={opt.value}
                                            type="button"
                                            disabled={!hasOverride}
                                            onClick={async () => {
                                                if (isActive || !hasOverride) return;
                                                const next = { ...(userOverride || effective), [key]: opt.value };
                                                await onUpdate(employeeId, next);
                                            }}
                                            className={`text-[11px] font-semibold px-2.5 py-1 transition-colors ${
                                                idx === 0 ? '' : 'border-l border-surface-200 dark:border-surface-700'
                                            } ${colorMap[opt.value]} ${!hasOverride ? 'cursor-not-allowed' : ''}`}
                                        >
                                            {opt.label}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}
