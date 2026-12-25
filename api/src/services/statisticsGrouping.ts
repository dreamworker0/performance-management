// 사업 분류별 실적을 상위 단계로 접는 순수 함수. DB 의존이 없어 단위 테스트가 가능하다.
//
// ── 왜 서버가 접는가 ─────────────────────────────────────────────
// 2026-09-06 장안종합사회복지관 제보: 소분류별 화면에서 실인원이 실제의 두 배 넘게 나왔다.
// 프론트엔드가 리프(세부 프로그램)별 실인원을 **합산**하고 있었기 때문이다.
//
// 실인원은 더할 수 있는 수가 아니다. 정답은 합이 아니라 **합집합의 크기**인데,
// 합집합을 만들려면 "어느 프로그램에 누가 나왔는지"가 필요하고 그건 서버만 안다.
// (프론트에 이용자 id 목록을 내려보내는 것은 크기·개인정보 양쪽에서 안 될 일이다.)
//
// 그래서 리프 행을 만들 때 **id 집합을 들고 있다가** 여기서 단계별로 합집합을 낸다.
// 레코드를 한 번 도는 김에 채우는 것이라 추가 쿼리가 없고, 깊이별로 미리 다 계산해
// 두므로 화면에서 단계를 바꿔도 재요청 없이 즉시 반영된다.
//
// ── 무엇이 합이고 무엇이 합집합인가 ──────────────────────────────
//   합집합 — 실인원 계열(unique*), 실단체 수. "몇 명/몇 단체인가"라서 중복을 걷는다.
//   합     — 연인원(total*), 회수(sessions), 목표치. 참여 "건수"라 더하는 것이 맞다.
import { categoryGroupKey } from '../lib/categoryGroupKey.js';

/** 리프 한 줄. 실인원 계열은 세어 둔 수가 아니라 **id 집합**으로 들고 온다. */
export interface CategoryLeafRowInput {
    categoryId: string;
    name: string;
    path: string;
    sessions: number;
    clientIdsPaidMale: Set<string>;
    clientIdsPaidFemale: Set<string>;
    clientIdsFreeMale: Set<string>;
    clientIdsFreeFemale: Set<string>;
    /** 유료/무료를 정하지 않은 실적. 무료에 섞지 않는다(2026-12-25). */
    clientIdsUnsetMale: Set<string>;
    clientIdsUnsetFemale: Set<string>;
    clientIdsUnknown: Set<string>;
    clientIdsAll: Set<string>;
    partnerIds: Set<string>;
    totalPaidMale: number;
    totalPaidFemale: number;
    totalFreeMale: number;
    totalFreeFemale: number;
    totalUnsetMale: number;
    totalUnsetFemale: number;
    totalUnknown: number;
    totalPartnerHead: number;
    staffSessions: number;
    staffCount: number;
    target: { count: number | null; uniquePeople: number | null; totalPeople: number | null };
}

/** 화면·엑셀이 받는 한 줄. 실인원은 여기서 비로소 수가 된다. */
export interface CategoryStatRow {
    categoryId: string;
    name: string;
    path: string;
    sessions: number;
    uniquePaidMale: number;
    uniquePaidFemale: number;
    uniqueFreeMale: number;
    uniqueFreeFemale: number;
    uniqueUnsetMale: number;
    uniqueUnsetFemale: number;
    uniqueUnknown: number;
    uniqueClientTotal: number;
    totalPaidMale: number;
    totalPaidFemale: number;
    totalFreeMale: number;
    totalFreeFemale: number;
    totalUnsetMale: number;
    totalUnsetFemale: number;
    totalUnknown: number;
    partnerCount: number;
    partnerHead: number;
    staffSessions: number;
    staffCount: number;
    uniqueTotal: number;
    totalAll: number;
    target: { count: number | null; uniquePeople: number | null; totalPeople: number | null };
}

/** 집합을 합친다. 원본을 건드리지 않는다. */
function unionInto(target: Set<string>, source: Set<string>): void {
    for (const v of source) target.add(v);
}

/** 리프 행 하나를 화면용 행으로 — 집합을 크기로 바꾼다. */
export function leafRowToStatRow(r: CategoryLeafRowInput): CategoryStatRow {
    const uniqueTotal = r.clientIdsAll.size + r.partnerIds.size;
    const totalAll =
        r.totalPaidMale + r.totalPaidFemale + r.totalFreeMale + r.totalFreeFemale +
        r.totalUnsetMale + r.totalUnsetFemale + r.totalUnknown + r.totalPartnerHead;
    return {
        categoryId: r.categoryId,
        name: r.name,
        path: r.path,
        sessions: r.sessions,
        uniquePaidMale: r.clientIdsPaidMale.size,
        uniquePaidFemale: r.clientIdsPaidFemale.size,
        uniqueFreeMale: r.clientIdsFreeMale.size,
        uniqueFreeFemale: r.clientIdsFreeFemale.size,
        uniqueUnsetMale: r.clientIdsUnsetMale.size,
        uniqueUnsetFemale: r.clientIdsUnsetFemale.size,
        uniqueUnknown: r.clientIdsUnknown.size,
        uniqueClientTotal: r.clientIdsAll.size,
        totalPaidMale: r.totalPaidMale,
        totalPaidFemale: r.totalPaidFemale,
        totalFreeMale: r.totalFreeMale,
        totalFreeFemale: r.totalFreeFemale,
        totalUnsetMale: r.totalUnsetMale,
        totalUnsetFemale: r.totalUnsetFemale,
        totalUnknown: r.totalUnknown,
        partnerCount: r.partnerIds.size,
        partnerHead: r.totalPartnerHead,
        staffSessions: r.staffSessions,
        staffCount: r.staffCount,
        uniqueTotal,
        totalAll,
        target: r.target,
    };
}

/**
 * 리프 행들을 depth 단계로 접는다.
 *
 * 목표치는 **하나라도 값이 있으면 그 합, 전부 없으면 null**로 둔다(기존 동작 유지) —
 * 0과 "미설정"은 화면에서 다르게 보여야 한다.
 */
export function buildCategoryGroupRows(
    leafRows: CategoryLeafRowInput[],
    depth: number,
): CategoryStatRow[] {
    const groups = new Map<string, CategoryLeafRowInput & { hasTargetCount: boolean; hasTargetUnique: boolean; hasTargetTotal: boolean }>();

    for (const r of leafRows) {
        const key = categoryGroupKey(r.path, depth, false);
        let g = groups.get(key);
        if (!g) {
            g = {
                categoryId: key,
                // 화면에는 마지막 단계 이름만 노출하고, 전체 경로는 path 로 남긴다.
                name: key.split(' > ').pop() || key,
                path: r.path,
                sessions: 0,
                clientIdsPaidMale: new Set(),
                clientIdsPaidFemale: new Set(),
                clientIdsFreeMale: new Set(),
                clientIdsFreeFemale: new Set(),
                clientIdsUnsetMale: new Set(),
                clientIdsUnsetFemale: new Set(),
                clientIdsUnknown: new Set(),
                clientIdsAll: new Set(),
                partnerIds: new Set(),
                totalPaidMale: 0,
                totalPaidFemale: 0,
                totalFreeMale: 0,
                totalFreeFemale: 0,
                totalUnsetMale: 0,
                totalUnsetFemale: 0,
                totalUnknown: 0,
                totalPartnerHead: 0,
                staffSessions: 0,
                staffCount: 0,
                target: { count: null, uniquePeople: null, totalPeople: null },
                hasTargetCount: false,
                hasTargetUnique: false,
                hasTargetTotal: false,
            };
            groups.set(key, g);
        }

        // 합집합 — 실인원·실단체
        unionInto(g.clientIdsPaidMale, r.clientIdsPaidMale);
        unionInto(g.clientIdsPaidFemale, r.clientIdsPaidFemale);
        unionInto(g.clientIdsFreeMale, r.clientIdsFreeMale);
        unionInto(g.clientIdsFreeFemale, r.clientIdsFreeFemale);
        unionInto(g.clientIdsUnsetMale, r.clientIdsUnsetMale);
        unionInto(g.clientIdsUnsetFemale, r.clientIdsUnsetFemale);
        unionInto(g.clientIdsUnknown, r.clientIdsUnknown);
        unionInto(g.clientIdsAll, r.clientIdsAll);
        unionInto(g.partnerIds, r.partnerIds);

        // 합 — 연인원·회수
        g.sessions += r.sessions;
        g.totalPaidMale += r.totalPaidMale;
        g.totalPaidFemale += r.totalPaidFemale;
        g.totalFreeMale += r.totalFreeMale;
        g.totalFreeFemale += r.totalFreeFemale;
        g.totalUnsetMale += r.totalUnsetMale;
        g.totalUnsetFemale += r.totalUnsetFemale;
        g.totalUnknown += r.totalUnknown;
        g.totalPartnerHead += r.totalPartnerHead;
        g.staffSessions += r.staffSessions;
        g.staffCount += r.staffCount;

        // 목표치 — 합, 단 전부 미설정이면 null 로 남긴다
        if (r.target.count !== null) {
            g.hasTargetCount = true;
            g.target.count = (g.target.count ?? 0) + r.target.count;
        }
        if (r.target.uniquePeople !== null) {
            g.hasTargetUnique = true;
            g.target.uniquePeople = (g.target.uniquePeople ?? 0) + r.target.uniquePeople;
        }
        if (r.target.totalPeople !== null) {
            g.hasTargetTotal = true;
            g.target.totalPeople = (g.target.totalPeople ?? 0) + r.target.totalPeople;
        }
    }

    return [...groups.values()].map((g) => leafRowToStatRow(g));
}

/**
 * 1단계부터 maxDepth 까지 전부 미리 접어 둔다.
 *
 * 화면에서 대분류↔중분류↔소분류를 오갈 때 재요청이 없도록 한 응답에 다 담는다.
 * 레코드를 다시 읽지 않고 이미 만든 집합만 합치므로 비용은 무시할 만하다.
 */
export function buildCategoryGroupsByDepth(
    leafRows: CategoryLeafRowInput[],
    maxDepth: number,
): Record<number, CategoryStatRow[]> {
    const out: Record<number, CategoryStatRow[]> = {};
    for (let d = 1; d <= maxDepth; d++) out[d] = buildCategoryGroupRows(leafRows, d);
    return out;
}

// ── 나이대별 ─────────────────────────────────────────────────────
// 같은 이유로 여기도 합이 아니라 합집합이다. 다만 묶는 키가 (분류, 나이대) 둘이다.

export interface AgeLeafRowInput {
    categoryId: string;
    name: string;
    path: string;
    ageBand: string;
    clientIdsPaidMale: Set<string>;
    clientIdsPaidFemale: Set<string>;
    clientIdsFreeMale: Set<string>;
    clientIdsFreeFemale: Set<string>;
    clientIdsUnsetMale: Set<string>;
    clientIdsUnsetFemale: Set<string>;
    /** 칸을 가리지 않은 전체 — 유료·무료 양쪽에 나온 사람을 두 번 세지 않으려면 필요하다. */
    clientIdsAll: Set<string>;
    totalPaidMale: number;
    totalPaidFemale: number;
    totalFreeMale: number;
    totalFreeFemale: number;
    totalUnsetMale: number;
    totalUnsetFemale: number;
}

export interface AgeStatRow {
    categoryId: string;
    name: string;
    path: string;
    ageBand: string;
    uniquePaidMale: number;
    uniquePaidFemale: number;
    uniqueFreeMale: number;
    uniqueFreeFemale: number;
    uniqueUnsetMale: number;
    uniqueUnsetFemale: number;
    uniqueTotal: number;
    totalPaidMale: number;
    totalPaidFemale: number;
    totalFreeMale: number;
    totalFreeFemale: number;
    totalUnsetMale: number;
    totalUnsetFemale: number;
    total: number;
}

export function ageLeafRowToStatRow(r: AgeLeafRowInput): AgeStatRow {
    return {
        categoryId: r.categoryId,
        name: r.name,
        path: r.path,
        ageBand: r.ageBand,
        uniquePaidMale: r.clientIdsPaidMale.size,
        uniquePaidFemale: r.clientIdsPaidFemale.size,
        uniqueFreeMale: r.clientIdsFreeMale.size,
        uniqueFreeFemale: r.clientIdsFreeFemale.size,
        uniqueUnsetMale: r.clientIdsUnsetMale.size,
        uniqueUnsetFemale: r.clientIdsUnsetFemale.size,
        // 칸들의 합이 아니다 — 한 사람이 유료·무료·미지정 여러 칸에 나오면 합은 2가 된다.
        uniqueTotal: r.clientIdsAll.size,
        totalPaidMale: r.totalPaidMale,
        totalPaidFemale: r.totalPaidFemale,
        totalFreeMale: r.totalFreeMale,
        totalFreeFemale: r.totalFreeFemale,
        totalUnsetMale: r.totalUnsetMale,
        totalUnsetFemale: r.totalUnsetFemale,
        total: r.totalPaidMale + r.totalPaidFemale + r.totalFreeMale + r.totalFreeFemale + r.totalUnsetMale + r.totalUnsetFemale,
    };
}

export function buildAgeGroupRows(leafRows: AgeLeafRowInput[], depth: number): AgeStatRow[] {
    const groups = new Map<string, AgeLeafRowInput>();

    for (const r of leafRows) {
        const gKey = categoryGroupKey(r.path, depth, false);
        const key = `${gKey}#${r.ageBand}`;
        let g = groups.get(key);
        if (!g) {
            g = {
                categoryId: gKey,
                name: gKey.split(' > ').pop() || gKey,
                path: r.path,
                ageBand: r.ageBand,
                clientIdsPaidMale: new Set(),
                clientIdsPaidFemale: new Set(),
                clientIdsFreeMale: new Set(),
                clientIdsFreeFemale: new Set(),
                clientIdsUnsetMale: new Set(),
                clientIdsUnsetFemale: new Set(),
                clientIdsAll: new Set(),
                totalPaidMale: 0,
                totalPaidFemale: 0,
                totalFreeMale: 0,
                totalFreeFemale: 0,
                totalUnsetMale: 0,
                totalUnsetFemale: 0,
            };
            groups.set(key, g);
        }
        unionInto(g.clientIdsPaidMale, r.clientIdsPaidMale);
        unionInto(g.clientIdsPaidFemale, r.clientIdsPaidFemale);
        unionInto(g.clientIdsFreeMale, r.clientIdsFreeMale);
        unionInto(g.clientIdsFreeFemale, r.clientIdsFreeFemale);
        unionInto(g.clientIdsUnsetMale, r.clientIdsUnsetMale);
        unionInto(g.clientIdsUnsetFemale, r.clientIdsUnsetFemale);
        unionInto(g.clientIdsAll, r.clientIdsAll);
        g.totalPaidMale += r.totalPaidMale;
        g.totalPaidFemale += r.totalPaidFemale;
        g.totalFreeMale += r.totalFreeMale;
        g.totalFreeFemale += r.totalFreeFemale;
        g.totalUnsetMale += r.totalUnsetMale;
        g.totalUnsetFemale += r.totalUnsetFemale;
    }

    return [...groups.values()].map(ageLeafRowToStatRow);
}

export function buildAgeGroupsByDepth(
    leafRows: AgeLeafRowInput[],
    maxDepth: number,
): Record<number, AgeStatRow[]> {
    const out: Record<number, AgeStatRow[]> = {};
    // 0 = 기관 전체 한 줄(화면의 "기관별"). 단계를 고르지 않은 전체 나이 통계다.
    for (let d = 0; d <= maxDepth; d++) out[d] = buildAgeGroupRows(leafRows, d);
    return out;
}
