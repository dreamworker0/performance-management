import { useState, useEffect, useCallback } from 'react';
import {
    getApprovedOrganizations,
    getPendingOrganizations,
    getRejectedOrganizations,
    getDeletedOrganizations,
} from '../../../lib/firestore/organizations';
import { getOrgMemberCountMap } from '../../../lib/api/organizations';
import { getUnreadFeedbacksCount } from '../../../lib/api/feedback';
import { getSuperAdminsCount } from '../../../lib/firestore/superAdmin';
import { getPlatformOverview, type PlatformOverview } from '../../../lib/api';
import { parseTimestampToDate } from '../../../lib/dateUtils';
import type { Organization } from '../../../types';

export interface OverviewState {
    approvedOrgs: number;
    activeOrgs: number;
    totalMembers: number;
    pendingApps: number;
    rejectedApps: number;
    deletedOrgs: number;
    unreadFeedback: number;
    superAdmins: number;
}

export interface OrgRankRow {
    id: string;
    name: string;
    members: number;
}

/** 최근 6개월 라벨 + 월별 신규 승인 기관 집계 (Firestore approvedAt 기준) */
function buildMonthlyTrend(approved: Organization[]): Array<{ month: string; count: number }> {
    const buckets: Array<{ key: string; month: string; count: number }> = [];
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const key = `${d.getFullYear()}-${d.getMonth()}`;
        buckets.push({ key, month: `${d.getMonth() + 1}월`, count: 0 });
    }
    const indexByKey = new Map(buckets.map((b, i) => [b.key, i]));
    for (const org of approved) {
        const date = parseTimestampToDate(org.approvedAt) ?? parseTimestampToDate(org.createdAt);
        if (!date) continue;
        const key = `${date.getFullYear()}-${date.getMonth()}`;
        const idx = indexByKey.get(key);
        if (idx !== undefined) buckets[idx].count += 1;
    }
    return buckets.map(({ month, count }) => ({ month, count }));
}

export interface OperationsData {
    loading: boolean;
    overview: OverviewState | null;
    trend: Array<{ month: string; count: number }>;
    topOrgs: OrgRankRow[];
    platform: PlatformOverview | null;
    lastUpdated: Date | null;
    refresh: () => void;
}

/**
 * 운영 대시보드 데이터 로드.
 * - Firestore(기관 신청·멤버·피드백): 기존 그대로
 * - platformStats API(실적·이용자·사업 크로스-기관 집계): 신규. 실패해도 null로 격리되어
 *   Firestore 섹션은 정상 렌더된다. (superAdmin 테스트 모드에서는 403 → platform=null)
 */
export function useOperationsData(): OperationsData {
    const [loading, setLoading] = useState(true);
    const [overview, setOverview] = useState<OverviewState | null>(null);
    const [trend, setTrend] = useState<Array<{ month: string; count: number }>>([]);
    const [topOrgs, setTopOrgs] = useState<OrgRankRow[]>([]);
    const [platform, setPlatform] = useState<PlatformOverview | null>(null);
    const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

    const fetchAll = useCallback(async () => {
        setLoading(true);
        try {
            const [approved, rejected, deleted, unreadFeedback, superAdmins, pending, platformRes] = await Promise.all([
                getApprovedOrganizations() as Promise<Organization[]>,
                getRejectedOrganizations().catch(() => []) as Promise<Organization[]>,
                getDeletedOrganizations().catch(() => []) as Promise<Organization[]>,
                getUnreadFeedbacksCount().catch(() => 0),
                getSuperAdminsCount().catch(() => 0),
                getPendingOrganizations().catch(() => []) as Promise<Organization[]>,
                getPlatformOverview().catch(() => null), // 부분 실패 격리
            ]);

            // 멤버 수는 PG(User 정본) 기준 — PG에 없는 기관(가입자 0명)은 0으로 간주
            const counts = await getOrgMemberCountMap().catch(() => ({} as Record<string, number>));
            const totalMembers = approved.reduce((sum, o) => sum + (counts[o.id] ?? 0), 0);
            const activeOrgs = approved.filter((o) => (counts[o.id] ?? 0) > 0).length;

            setOverview({
                approvedOrgs: approved.length,
                activeOrgs,
                totalMembers,
                pendingApps: pending.length,
                rejectedApps: rejected.length,
                deletedOrgs: deleted.length,
                unreadFeedback,
                superAdmins,
            });
            setTrend(buildMonthlyTrend(approved));
            setTopOrgs(
                approved
                    .map((o) => ({ id: o.id, name: o.name, members: counts[o.id] ?? 0 }))
                    .sort((a, b) => b.members - a.members)
                    .slice(0, 10),
            );
            setPlatform(platformRes);
            setLastUpdated(new Date());
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { fetchAll(); }, [fetchAll]);

    return { loading, overview, trend, topOrgs, platform, lastUpdated, refresh: fetchAll };
}
