/**
 * 중복 이용자 병합.
 *
 * 2026-09-06 현장 제보 — 이름+생년월일이 같은 사람이 여러 번 등록돼 있었다. 그 중복은
 * 통계에도 번진다: `clientId` 가 다르면 실인원 Set 이 두 명으로 센다. 등록 시 확인창을
 * 넓혀 **앞으로 쌓이는 것**은 막았지만(clientService.checkClientDuplicate), 이미 쌓인
 * 것은 합쳐야 사라진다.
 *
 * ── 되돌리기 어려운 작업이다. 그래서 이렇게 만든다 ──────────────────
 * 1. **미리보기와 실행이 같은 계산을 쓴다.** 화면에서 본 숫자와 실제로 옮겨진 숫자가
 *    다르면 신뢰가 무너진다. planMerge() 하나를 양쪽이 부른다.
 * 2. **흡수된 쪽을 지우지 않는다.** 기록을 다 옮긴 뒤 '병합됨' 사유로 종결한다.
 *    기록이 0건이라 통계·실인원에 영향이 없고, 잘못 합쳤을 때 어느 번호가 어디로
 *    갔는지 추적할 수 있다(사용자 확정).
 * 3. **감사 로그를 남긴다** (절대 규칙 9). 이름·생년월일 같은 PII 는 metadata 에 넣지
 *    않는다 — 남기는 것은 id 와 건수뿐이다.
 * 4. **한 트랜잭션이다.** 중간에 실패하면 아무것도 옮겨지지 않아야 한다.
 */
import { prisma } from '../lib/prisma.js';

/**
 * 트랜잭션 클라이언트 타입.
 *
 * lib/prisma.ts 가 `$extends` 로 확장한 클라이언트라 Prisma.TransactionClient 와 모양이
 * 다르다. 확장된 클라이언트의 $transaction 콜백이 실제로 받는 타입을 그대로 끌어 쓴다.
 */
type Db = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

export interface MergeCollision {
    /** 남길 쪽에 이미 같은 (사업·날짜·회차) 실적이 있어 흡수 쪽 사본을 지운다. */
    categoryId: string;
    date: string;
    session: number;
}

export interface MergePlan {
    keepId: string;
    mergeIds: string[];
    /** 남길 쪽으로 옮겨지는 실적 수. */
    performanceRecordsMoved: number;
    /**
     * 옮기지 않고 **지우는** 실적 수 — 남길 쪽에 같은 사업·날짜·회차가 이미 있는 경우다.
     * 프로그램이 원래 그 조합을 중복으로 막고 있으므로, 한 사람이 두 번 등록돼 생긴
     * 중복을 합치면서 거르는 것이다(사용자 확정).
     */
    performanceRecordsDropped: number;
    collisions: MergeCollision[];
    counselingRecordsMoved: number;
    /** 옮겨지는 사업별 등록 명단 수. */
    enrollmentsMoved: number;
    /** 남길 쪽에 이미 같은 사업 등록이 있어 지우는 수(`@@unique(categoryId, clientId)`). */
    enrollmentsDropped: number;
    statusChangesMoved: number;
    /** 남길 쪽 프로필의 빈 칸을 흡수 쪽 값으로 채우는 항목 이름들. */
    profileFieldsFilled: string[];
}

/** 프로필에서 "비어 있으면 채워 오는" 항목. 이미 값이 있으면 건드리지 않는다. */
const PROFILE_FILLABLE = [
    'gender', 'birthDate', 'phone', 'address', 'adminDistrictId', 'incomeBracketId', 'note',
] as const;

function dateKey(d: Date): string {
    return d.toISOString().slice(0, 10);
}

/**
 * 묶음 키에 쓸 이름 — 화면에 같게 보이는 이름은 같은 키가 되게 한다.
 *
 * 2026-09-18 현장 제보: 이름도 생년월일도 같아 보이는 두 사람이 목록에 나란히 있는데
 * 이 화면은 "같은 이용자가 없습니다"라고 했다. 한글은 조합형(NFD)과 완성형(NFC)이
 * 눈으로 구분되지 않고, 엑셀에서 들어온 이름에는 사이 공백이나 제로폭 문자가 섞인다.
 * 어느 쪽이든 사람은 같은 이름으로 읽으므로 키에서는 그 차이를 지운다.
 * (화면에 적는 이름은 손대지 않은 원본 그대로 둔다.)
 */
function nameKey(name: string): string {
    return name.normalize('NFC').replace(/[\s\u200B-\u200D\uFEFF]/g, '');
}

/**
 * 병합하면 무엇이 어떻게 되는지 계산한다. **아무것도 바꾸지 않는다.**
 * 미리보기와 실행이 이 함수를 함께 쓴다.
 */
export async function planMerge(
    organizationId: string,
    keepId: string,
    mergeIds: string[],
    tx: Db = prisma as unknown as Db,
): Promise<MergePlan> {
    if (mergeIds.includes(keepId)) {
        throw Object.assign(new Error('남길 이용자를 병합 대상에 함께 넣을 수 없습니다.'), { status: 400 });
    }
    if (mergeIds.length === 0) {
        throw Object.assign(new Error('병합할 이용자를 한 명 이상 지정해주세요.'), { status: 400 });
    }

    // 절대 규칙 1 — 전부 같은 기관 소속인지 확인한다. 하나라도 아니면 중단한다.
    const all = await tx.client.findMany({
        where: { organizationId, id: { in: [keepId, ...mergeIds] } },
        select: { id: true },
    });
    if (all.length !== mergeIds.length + 1) {
        throw Object.assign(new Error('기관에 속하지 않은 이용자가 포함돼 있습니다.'), { status: 404 });
    }

    // ── 실적: 남길 쪽에 이미 있는 (사업·날짜·회차)와 부딪히는지 본다 ──
    const keepRecords = await tx.performanceRecord.findMany({
        where: { organizationId, clientId: keepId },
        select: { categoryId: true, date: true, session: true },
    });
    const keepKeys = new Set(keepRecords.map((r) => `${r.categoryId}#${dateKey(r.date)}#${r.session}`));

    const mergeRecords = await tx.performanceRecord.findMany({
        where: { organizationId, clientId: { in: mergeIds } },
        select: { id: true, categoryId: true, date: true, session: true },
        orderBy: { date: 'asc' },
    });

    const collisions: MergeCollision[] = [];
    let moved = 0;
    // 흡수 대상이 여럿이면 그들끼리도 부딪힐 수 있다 — 먼저 옮긴 것이 기준이 된다.
    const seen = new Set(keepKeys);
    for (const r of mergeRecords) {
        const key = `${r.categoryId}#${dateKey(r.date)}#${r.session}`;
        if (seen.has(key)) {
            collisions.push({ categoryId: r.categoryId, date: dateKey(r.date), session: r.session });
        } else {
            seen.add(key);
            moved++;
        }
    }

    // ── 등록 명단: @@unique(categoryId, clientId) 라 같은 사업이면 옮길 수 없다 ──
    const keepEnrollments = await tx.programEnrollment.findMany({
        where: { organizationId, clientId: keepId },
        select: { categoryId: true },
    });
    const keepCategoryIds = new Set(keepEnrollments.map((e) => e.categoryId));

    const mergeEnrollments = await tx.programEnrollment.findMany({
        where: { organizationId, clientId: { in: mergeIds } },
        select: { id: true, categoryId: true },
    });
    const seenCategories = new Set(keepCategoryIds);
    let enrollmentsMoved = 0;
    let enrollmentsDropped = 0;
    for (const e of mergeEnrollments) {
        if (seenCategories.has(e.categoryId)) enrollmentsDropped++;
        else { seenCategories.add(e.categoryId); enrollmentsMoved++; }
    }

    const [counselingRecordsMoved, statusChangesMoved] = await Promise.all([
        tx.counselingRecord.count({ where: { organizationId, clientId: { in: mergeIds } } }),
        tx.clientStatusChange.count({ where: { organizationId, clientId: { in: mergeIds } } }),
    ]);

    // ── 프로필: 남길 쪽의 빈 칸만 채운다. 있는 값은 절대 덮지 않는다 ──
    const keepProfile = await tx.clientProfile.findUnique({ where: { clientId: keepId } });
    const mergeProfiles = await tx.clientProfile.findMany({ where: { clientId: { in: mergeIds } } });

    const profileFieldsFilled: string[] = [];
    for (const field of PROFILE_FILLABLE) {
        const keepValue = keepProfile?.[field] ?? null;
        if (keepValue !== null && keepValue !== '') continue;
        const donor = mergeProfiles.find((p) => {
            const v = p[field];
            return v !== null && v !== undefined && v !== '';
        });
        if (donor) profileFieldsFilled.push(field);
    }

    return {
        keepId,
        mergeIds,
        performanceRecordsMoved: moved,
        performanceRecordsDropped: collisions.length,
        collisions,
        counselingRecordsMoved,
        enrollmentsMoved,
        enrollmentsDropped,
        statusChangesMoved,
        profileFieldsFilled,
    };
}

/**
 * 실제로 병합한다. 한 트랜잭션이라 중간에 실패하면 아무것도 옮겨지지 않는다.
 *
 * 반환값은 planMerge 와 같은 모양이다 — 화면이 "미리 본 것"과 "실제로 된 것"을
 * 같은 형식으로 비교할 수 있게 한다.
 */
export async function mergeClients(
    organizationId: string,
    keepId: string,
    mergeIds: string[],
): Promise<MergePlan> {
    return prisma.$transaction(async (tx) => {
        // 트랜잭션 안에서 다시 계산한다 — 미리보기 이후에 데이터가 바뀌었을 수 있다.
        const plan = await planMerge(organizationId, keepId, mergeIds, tx);

        // 1) 실적 — 부딪히는 것부터 지우고, 나머지를 옮긴다.
        const keepRecords = await tx.performanceRecord.findMany({
            where: { organizationId, clientId: keepId },
            select: { categoryId: true, date: true, session: true },
        });
        const seen = new Set(keepRecords.map((r) => `${r.categoryId}#${dateKey(r.date)}#${r.session}`));

        const mergeRecords = await tx.performanceRecord.findMany({
            where: { organizationId, clientId: { in: mergeIds } },
            select: { id: true, categoryId: true, date: true, session: true },
            orderBy: { date: 'asc' },
        });

        const toDelete: string[] = [];
        const toMove: string[] = [];
        for (const r of mergeRecords) {
            const key = `${r.categoryId}#${dateKey(r.date)}#${r.session}`;
            if (seen.has(key)) toDelete.push(r.id);
            else { seen.add(key); toMove.push(r.id); }
        }
        if (toDelete.length > 0) {
            await tx.performanceRecord.deleteMany({ where: { organizationId, id: { in: toDelete } } });
        }
        if (toMove.length > 0) {
            await tx.performanceRecord.updateMany({
                where: { organizationId, id: { in: toMove } },
                data: { clientId: keepId },
            });
        }

        // 2) 등록 명단 — 같은 사업이 이미 있으면 옮길 수 없으므로(unique) 지운다.
        const keepEnrollments = await tx.programEnrollment.findMany({
            where: { organizationId, clientId: keepId },
            select: { categoryId: true },
        });
        const seenCategories = new Set(keepEnrollments.map((e) => e.categoryId));
        const mergeEnrollments = await tx.programEnrollment.findMany({
            where: { organizationId, clientId: { in: mergeIds } },
            select: { id: true, categoryId: true },
        });
        const enrollDelete: string[] = [];
        const enrollMove: string[] = [];
        for (const e of mergeEnrollments) {
            if (seenCategories.has(e.categoryId)) enrollDelete.push(e.id);
            else { seenCategories.add(e.categoryId); enrollMove.push(e.id); }
        }
        if (enrollDelete.length > 0) {
            await tx.programEnrollment.deleteMany({ where: { organizationId, id: { in: enrollDelete } } });
        }
        if (enrollMove.length > 0) {
            await tx.programEnrollment.updateMany({
                where: { organizationId, id: { in: enrollMove } },
                data: { clientId: keepId },
            });
        }

        // 3) 상담·상태 이력 — 제약이 없어 그대로 옮긴다.
        await tx.counselingRecord.updateMany({
            where: { organizationId, clientId: { in: mergeIds } },
            data: { clientId: keepId },
        });
        await tx.clientStatusChange.updateMany({
            where: { organizationId, clientId: { in: mergeIds } },
            data: { clientId: keepId },
        });

        // 4) 프로필 — 남길 쪽의 빈 칸만 채운다.
        if (plan.profileFieldsFilled.length > 0) {
            const mergeProfiles = await tx.clientProfile.findMany({ where: { clientId: { in: mergeIds } } });
            const patch: Record<string, unknown> = {};
            for (const field of plan.profileFieldsFilled) {
                const donor = mergeProfiles.find((p) => {
                    const v = (p as Record<string, unknown>)[field];
                    return v !== null && v !== undefined && v !== '';
                });
                if (donor) patch[field] = (donor as Record<string, unknown>)[field];
            }
            if (Object.keys(patch).length > 0) {
                // ClientProfile 은 clientId 가 PK 다(기관 컬럼이 없다 — 이용자를 통해 따라간다).
                await tx.clientProfile.upsert({
                    where: { clientId: keepId },
                    create: { clientId: keepId, ...patch },
                    update: patch,
                });
            }
        }

        // 5) 흡수된 쪽은 지우지 않고 종결한다 — 기록이 0건이라 통계에 영향이 없고,
        //    잘못 합쳤을 때 어느 번호가 어디로 갔는지 남는다.
        await tx.client.updateMany({
            where: { organizationId, id: { in: mergeIds } },
            data: {
                status: 'closed',
                closedAt: new Date(),
                closureReason: `중복 병합됨 → ${keepId}`,
            },
        });

        return plan;
    });
}

/** 이름+생년월일이 같은 이용자 묶음. 생년월일이 없는 사람은 판정하지 않는다. */
export interface DuplicateGroup {
    name: string;
    birthDate: string;
    clients: {
        id: string;
        clientNumber: string;
        name: string;
        status: string;
        phone: string | null;
        createdAt: Date;
        performanceRecordCount: number;
        counselingRecordCount: number;
    }[];
}

/**
 * 기관 안의 중복 후보를 모아 준다.
 *
 * 이름만 같은 사람은 넣지 않는다 — 동명이인 위험이 너무 크다(lib/clientMatch.ts 와 같은 판단).
 * 종결된 이용자도 포함한다: 이미 병합해 둔 것을 다시 보여주지 않도록 호출부가 거른다.
 */
export async function findDuplicateGroups(organizationId: string): Promise<DuplicateGroup[]> {
    const clients = await prisma.client.findMany({
        where: { organizationId, profile: { birthDate: { not: null } } },
        select: {
            id: true,
            clientNumber: true,
            name: true,
            status: true,
            createdAt: true,
            profile: { select: { birthDate: true, phone: true } },
            _count: { select: { performanceRecords: true, counselingRecords: true } },
        },
        orderBy: { createdAt: 'asc' },
    });

    const groups = new Map<string, DuplicateGroup>();
    for (const c of clients) {
        const birthDate = c.profile?.birthDate ? dateKey(c.profile.birthDate) : null;
        if (!birthDate) continue;
        const key = `${nameKey(c.name)}#${birthDate}`;
        let g = groups.get(key);
        if (!g) {
            g = { name: c.name, birthDate, clients: [] };
            groups.set(key, g);
        }
        g.clients.push({
            id: c.id,
            clientNumber: c.clientNumber,
            name: c.name,
            status: c.status,
            phone: c.profile?.phone ?? null,
            createdAt: c.createdAt,
            performanceRecordCount: c._count.performanceRecords,
            counselingRecordCount: c._count.counselingRecords,
        });
    }

    // 둘 이상인 것만, 그리고 **활성이 둘 이상**인 것만 남긴다 —
    // 이미 병합해 종결해 둔 쌍이 계속 목록에 남으면 정리가 끝나지 않는다.
    return [...groups.values()]
        .filter((g) => g.clients.filter((c) => c.status === 'active').length >= 2)
        .sort((a, b) => b.clients.length - a.clients.length);
}
