import { prisma } from '../lib/prisma.js';
import type { RecordType } from '@prisma/client';
import { scopeCategoriesForRole } from '../middleware/auth.js';
import type { Role } from '../middleware/auth.js';
import { assertStatsScope } from '../lib/statsGuard.js';
import {
  buildCategoryGroupsByDepth,
  leafRowToStatRow,
  buildAgeGroupsByDepth,
  ageLeafRowToStatRow,
  type CategoryLeafRowInput,
  type AgeLeafRowInput,
} from './statisticsGrouping.js';
import {
  resolveCategoryIdsParam,
  ageBandLabel,
  loadAnalyzeFields,
  initExtraMaps,
  accumulateExtra,
  buildExtraResponse,
  AGE_BAND_ORDER,
} from './statisticsHelpers.js';

export type LeafCategory = { id: string; path: string; name: string; targetCount: number | null; targetUniquePeople: number | null; targetTotalPeople: number | null };

// 지정한 카테고리 노드(또는 미지정)의 하위 leaf 카테고리 목록을 회계연도 기준으로 반환.
export async function resolveLeafCategories(
  organizationId: string,
  fiscalYear: number,
  categoryIds: string[],
  scope: Record<string, unknown>,
): Promise<LeafCategory[]> {
  if (categoryIds.length > 0) {
    const resultMap = new Map<string, LeafCategory>();
    const leafSelect = {
      id: true, path: true, name: true,
      targetCount: true, targetUniquePeople: true, targetTotalPeople: true,
    } as const;

    // 지정된 노드를 한 번에 조회한다. (이전엔 id마다 순차 쿼리를 돌려 커넥션 풀을
    // 오래 점유했고, 다중 선택 시 풀 고갈·타임아웃의 원인이 됐다.)
    const nodes = await prisma.category.findMany({
      where: { id: { in: categoryIds }, organizationId },
      select: { id: true, path: true, isLeaf: true, fiscalYear: true },
    });

    const leafNodeIds = nodes.filter((n) => n.isLeaf).map((n) => n.id);
    const branchNodes = nodes.filter((n) => !n.isLeaf);

    // leaf로 지정된 노드: scope 통과분만 한 번에 조회.
    if (leafNodeIds.length > 0) {
      const leaves = await prisma.category.findMany({
        where: { id: { in: leafNodeIds }, organizationId, ...scope },
        select: leafSelect,
      });
      for (const l of leaves) resultMap.set(l.id, l);
    }

    // branch 노드: 하위 leaf들을 회계연도·경로 OR 조건으로 한 번에 조회.
    if (branchNodes.length > 0) {
      const children = await prisma.category.findMany({
        where: {
          organizationId,
          isLeaf: true,
          ...scope,
          OR: branchNodes.map((n) => ({
            fiscalYear: n.fiscalYear,
            path: { startsWith: n.path + '/' },
          })),
        },
        select: leafSelect,
        orderBy: { path: 'asc' },
      });
      for (const c of children) resultMap.set(c.id, c);
    }

    return Array.from(resultMap.values()).sort((a, b) => a.path.localeCompare(b.path));
  }

  return prisma.category.findMany({
    where: { organizationId, fiscalYear, isLeaf: true, ...scope },
    select: { id: true, path: true, name: true, targetCount: true, targetUniquePeople: true, targetTotalPeople: true },
    orderBy: { path: 'asc' },
  });
}

export async function getStatisticsByCategory(
  organizationId: string,
  role: Role,
  uid: string,
  teamId: string | null,
  from: Date,
  to: Date,
  categoryIdsParam?: string | string[],
  categoryIdParam?: string,
) {
  const fiscalYear = from.getUTCFullYear();
  const scope = await scopeCategoriesForRole(organizationId, role, uid, fiscalYear, teamId);

  const ids = resolveCategoryIdsParam(categoryIdsParam, categoryIdParam);
  const leaves = await resolveLeafCategories(organizationId, fiscalYear, ids, scope);
  if (leaves.length === 0) {
    return { rows: [] };
  }
  const leafIds = leaves.map((l) => l.id);

  const recordWhere = {
    organizationId,
    categoryId: { in: leafIds },
    date: { gte: from, lte: to },
  };
  await assertStatsScope(recordWhere);

  // ── 집계는 DB 가 한다 (2026-09-25) ──────────────────────────────
  // 예전에는 기간 내 실적을 행 단위로 전부 읽어(관계 조인 포함) JS 루프로 셌다. 이제 groupBy 로
  // 이미 묶인 행만 받는다 — 규모가 "실적 행 수"에서 "(사업 × 이용자 × 유무료) 조합 수"로 준다.
  // 실인원은 여전히 **집합**으로 만든다. 상위 단계로 접을 때 합이 아니라 합집합이어야 해서다
  // (statisticsGrouping.ts). 옛 구현과 같은 값인지는 통합 테스트가 무작위 픽스처로 나란히 비교한다
  // (__tests__/integration/statisticsEquivalence.integration.test.ts).
  // groupBy 는 lib/prisma.ts 확장을 거치므로 soft delete 자동 제외가 그대로 적용된다.
  const PERSON_TYPES: RecordType[] = ['INDIVIDUAL', 'ATTENDANCE'];
  const SESSION_TYPES: RecordType[] = ['INDIVIDUAL', 'ATTENDANCE', 'AGGREGATE', 'PARTNER'];

  const [personRows, sessionRows, staffRows, aggregateRows, partnerRows, clientGenders] = await Promise.all([
    // 이용자 × 유무료별 행 수 — 실인원 집합과 연인원(행 수)을 함께 만든다
    prisma.performanceRecord.groupBy({
      by: ['categoryId', 'clientId', 'isPaid'],
      where: { ...recordWhere, organizationId, recordType: { in: PERSON_TYPES } },
      _count: { _all: true },
    }),
    // 회차 — (날짜, 회차) 조합. 개별·출석·집계·단체가 한 집합을 쓴다(직원은 따로)
    prisma.performanceRecord.groupBy({
      by: ['categoryId', 'date', 'session'],
      where: { ...recordWhere, organizationId, recordType: { in: SESSION_TYPES } },
    }),
    prisma.performanceRecord.groupBy({
      by: ['categoryId', 'date', 'session'],
      where: { ...recordWhere, organizationId, recordType: 'STAFF' },
      _count: { _all: true },
    }),
    prisma.performanceRecord.groupBy({
      by: ['categoryId'],
      where: { ...recordWhere, organizationId, recordType: 'AGGREGATE' },
      _sum: { paidMaleCount: true, paidFemaleCount: true, freeMaleCount: true, freeFemaleCount: true },
    }),
    prisma.performanceRecord.groupBy({
      by: ['categoryId', 'partnerId'],
      where: { ...recordWhere, organizationId, recordType: 'PARTNER' },
      _sum: { headCount: true },
    }),
    // 성별 — 이 기간·사업에 개별·출석 실적이 있는 이용자만. 관계 필터라 IN 목록이 커지지 않는다.
    // ⚠️ 관계 필터 안(some)은 soft delete 확장이 닿지 않으므로 deletedAt 을 직접 건다.
    prisma.client.findMany({
      where: {
        organizationId,
        performanceRecords: { some: { ...recordWhere, recordType: { in: PERSON_TYPES }, deletedAt: null } },
      },
      select: { id: true, profile: { select: { gender: true } } },
    }),
  ]);

  type Bucket = {
    sessions: Set<string>;
    uniqueClients: Set<string>;
    uniquePartners: Set<string>;
    uniquePaidMale: Set<string>;
    uniquePaidFemale: Set<string>;
    uniqueFreeMale: Set<string>;
    uniqueFreeFemale: Set<string>;
    uniqueUnknown: Set<string>;
    totalPaidMale: number;
    totalPaidFemale: number;
    totalFreeMale: number;
    totalFreeFemale: number;
    totalUnknown: number;
    totalPartnerHead: number;
    staffSessions: Set<string>;
    staffCount: number;
  };
  const empty = (): Bucket => ({
    sessions: new Set(),
    uniqueClients: new Set(),
    uniquePartners: new Set(),
    uniquePaidMale: new Set(),
    uniquePaidFemale: new Set(),
    uniqueFreeMale: new Set(),
    uniqueFreeFemale: new Set(),
    uniqueUnknown: new Set(),
    totalPaidMale: 0,
    totalPaidFemale: 0,
    totalFreeMale: 0,
    totalFreeFemale: 0,
    totalUnknown: 0,
    totalPartnerHead: 0,
    staffSessions: new Set(),
    staffCount: 0,
  });
  const buckets = new Map<string, Bucket>();
  leafIds.forEach((id) => buckets.set(id, empty()));

  const sessKey = (date: Date, session: number) => `${date.toISOString().slice(0, 10)}#${session}`;
  const genderOf = new Map(clientGenders.map((c) => [c.id, c.profile?.gender ?? null]));

  for (const row of personRows) {
    const b = buckets.get(row.categoryId);
    if (!b || !row.clientId) continue;
    const n = row._count._all;
    b.uniqueClients.add(row.clientId);
    const gender = genderOf.get(row.clientId) ?? null;
    const paid = row.isPaid === true;
    const isMale = gender === 'male';
    const isFemale = gender === 'female';
    if (paid && isMale) { b.uniquePaidMale.add(row.clientId); b.totalPaidMale += n; }
    else if (paid && isFemale) { b.uniquePaidFemale.add(row.clientId); b.totalPaidFemale += n; }
    else if (!paid && isMale) { b.uniqueFreeMale.add(row.clientId); b.totalFreeMale += n; }
    else if (!paid && isFemale) { b.uniqueFreeFemale.add(row.clientId); b.totalFreeFemale += n; }
    else { b.uniqueUnknown.add(row.clientId); b.totalUnknown += n; }
  }
  for (const row of sessionRows) {
    buckets.get(row.categoryId)?.sessions.add(sessKey(row.date, row.session));
  }
  for (const row of staffRows) {
    const b = buckets.get(row.categoryId);
    if (!b) continue;
    b.staffSessions.add(sessKey(row.date, row.session));
    b.staffCount += row._count._all;
  }
  for (const row of aggregateRows) {
    const b = buckets.get(row.categoryId);
    if (!b) continue;
    b.totalPaidMale += row._sum.paidMaleCount ?? 0;
    b.totalPaidFemale += row._sum.paidFemaleCount ?? 0;
    b.totalFreeMale += row._sum.freeMaleCount ?? 0;
    b.totalFreeFemale += row._sum.freeFemaleCount ?? 0;
  }
  for (const row of partnerRows) {
    const b = buckets.get(row.categoryId);
    if (!b) continue;
    if (row.partnerId) b.uniquePartners.add(row.partnerId);
    b.totalPartnerHead += row._sum.headCount ?? 0;
  }

  // 실인원 계열은 여기서 수로 바꾸지 않고 **집합 그대로** 넘긴다.
  // 상위 단계로 접을 때 합이 아니라 합집합을 내야 하기 때문이다(statisticsGrouping.ts).
  const leafInputs: CategoryLeafRowInput[] = leaves.map((leaf) => {
    const b = buckets.get(leaf.id)!;
    return {
      categoryId: leaf.id,
      name: leaf.name,
      path: leaf.path,
      sessions: b.sessions.size,
      clientIdsPaidMale: b.uniquePaidMale,
      clientIdsPaidFemale: b.uniquePaidFemale,
      clientIdsFreeMale: b.uniqueFreeMale,
      clientIdsFreeFemale: b.uniqueFreeFemale,
      clientIdsUnknown: b.uniqueUnknown,
      clientIdsAll: b.uniqueClients,
      partnerIds: b.uniquePartners,
      totalPaidMale: b.totalPaidMale,
      totalPaidFemale: b.totalPaidFemale,
      totalFreeMale: b.totalFreeMale,
      totalFreeFemale: b.totalFreeFemale,
      totalUnknown: b.totalUnknown,
      totalPartnerHead: b.totalPartnerHead,
      staffSessions: b.staffSessions.size,
      staffCount: b.staffCount,
      target: {
        count: leaf.targetCount,
        uniquePeople: leaf.targetUniquePeople,
        totalPeople: leaf.targetTotalPeople,
      },
    };
  });

  const rows = leafInputs.map(leafRowToStatRow);

  // 화면이 대분류↔중분류↔소분류를 오갈 때 재요청 없이 즉시 바뀌도록 단계별로 미리 접어 둔다.
  // 레코드를 다시 읽지 않고 이미 만든 집합만 합치는 것이라 비용은 무시할 만하다.
  const maxDepth = leaves.reduce(
    (m, l) => Math.max(m, l.path.split('/').filter(Boolean).length),
    1,
  );
  const groupsByDepth = buildCategoryGroupsByDepth(leafInputs, maxDepth);

  return { rows, groupsByDepth, maxDepth };
}

export async function getStatisticsByAge(
  organizationId: string,
  role: Role,
  uid: string,
  teamId: string | null,
  from: Date,
  to: Date,
  categoryIdsParam?: string | string[],
  categoryIdParam?: string,
) {
  const fiscalYear = from.getUTCFullYear();
  const scope = await scopeCategoriesForRole(organizationId, role, uid, fiscalYear, teamId);

  const ids = resolveCategoryIdsParam(categoryIdsParam, categoryIdParam);
  const leaves = await resolveLeafCategories(organizationId, fiscalYear, ids, scope);
  if (leaves.length === 0) {
    return { rows: [] };
  }
  const leafIds = leaves.map((l) => l.id);

  const recordWhere = {
    organizationId,
    categoryId: { in: leafIds },
    recordType: { in: ['INDIVIDUAL' as const, 'ATTENDANCE' as const] },
    date: { gte: from, lte: to },
  };
  await assertStatsScope(recordWhere);

  const records = await prisma.performanceRecord.findMany({
    where: recordWhere,
    select: {
      categoryId: true,
      clientId: true,
      isPaid: true,
      client: {
        select: {
          id: true,
          profile: { select: { gender: true, birthDate: true } },
        },
      },
    },
  });

  type Row = {
    uniquePaidMale: Set<string>;
    uniquePaidFemale: Set<string>;
    uniqueFreeMale: Set<string>;
    uniqueFreeFemale: Set<string>;
    /** 칸을 가리지 않은 전체. 유료·무료 양쪽에 나온 사람을 두 번 세지 않으려면 필요하다. */
    allClients: Set<string>;
    totalPaidMale: number;
    totalPaidFemale: number;
    totalFreeMale: number;
    totalFreeFemale: number;
  };
  const emptyRow = (): Row => ({
    uniquePaidMale: new Set(),
    uniquePaidFemale: new Set(),
    uniqueFreeMale: new Set(),
    uniqueFreeFemale: new Set(),
    allClients: new Set(),
    totalPaidMale: 0,
    totalPaidFemale: 0,
    totalFreeMale: 0,
    totalFreeFemale: 0,
  });
  const buckets = new Map<string, Row>();

  const refDate = to;
  for (const rec of records) {
    if (!rec.clientId) continue;
    const gender = rec.client?.profile?.gender ?? null;
    const band = ageBandLabel(rec.client?.profile?.birthDate ?? null, refDate);
    const key = `${rec.categoryId}#${band}`;
    if (!buckets.has(key)) {
      buckets.set(key, emptyRow());
    }
    const row = buckets.get(key)!;
    row.allClients.add(rec.clientId);
    const paid = rec.isPaid === true;
    if (paid && gender === 'male') { row.uniquePaidMale.add(rec.clientId); row.totalPaidMale += 1; }
    else if (paid && gender === 'female') { row.uniquePaidFemale.add(rec.clientId); row.totalPaidFemale += 1; }
    else if (!paid && gender === 'male') { row.uniqueFreeMale.add(rec.clientId); row.totalFreeMale += 1; }
    else if (!paid && gender === 'female') { row.uniqueFreeFemale.add(rec.clientId); row.totalFreeFemale += 1; }
  }

  // 사업 분류별과 같은 이유로 실인원을 수로 바꾸지 않고 집합 그대로 넘긴다.
  const leafInputs: AgeLeafRowInput[] = [];
  for (const leaf of leaves) {
    for (const band of AGE_BAND_ORDER) {
      const row = buckets.get(`${leaf.id}#${band}`) || emptyRow();
      leafInputs.push({
        categoryId: leaf.id,
        name: leaf.name,
        path: leaf.path,
        ageBand: band,
        clientIdsPaidMale: row.uniquePaidMale,
        clientIdsPaidFemale: row.uniquePaidFemale,
        clientIdsFreeMale: row.uniqueFreeMale,
        clientIdsFreeFemale: row.uniqueFreeFemale,
        clientIdsAll: row.allClients,
        totalPaidMale: row.totalPaidMale,
        totalPaidFemale: row.totalPaidFemale,
        totalFreeMale: row.totalFreeMale,
        totalFreeFemale: row.totalFreeFemale,
      });
    }
  }

  const rows = leafInputs.map(ageLeafRowToStatRow);
  const maxDepth = leaves.reduce(
    (m, l) => Math.max(m, l.path.split('/').filter(Boolean).length),
    1,
  );
  const groupsByDepth = buildAgeGroupsByDepth(leafInputs, maxDepth);

  return { rows, groupsByDepth, maxDepth };
}

export async function getPerformanceOverview(
  organizationId: string,
  role: Role,
  uid: string,
  teamId: string | null,
  from: Date,
  to: Date,
  categoryIdsParam?: string | string[],
  categoryIdParam?: string,
) {
  const fiscalYear = from.getUTCFullYear();
  const scope = await scopeCategoriesForRole(organizationId, role, uid, fiscalYear, teamId);

  const ids = resolveCategoryIdsParam(categoryIdsParam, categoryIdParam);
  const leaves = await resolveLeafCategories(organizationId, fiscalYear, ids, scope);
  if (leaves.length === 0) {
    return {
      uniqueClients: 0, individualTotal: 0, aggregateTotal: 0,
      breakdown: { paidMale: 0, paidFemale: 0, paidUnknown: 0, freeMale: 0, freeFemale: 0, freeUnknown: 0 },
      age: [], income: [], byCategory: [], extra: [],
    };
  }
  const leafIds = leaves.map((l) => l.id);
  const leafMeta = new Map(leaves.map((l) => [l.id, { name: l.name, path: l.path }]));

  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { clientExtraFieldsDef: true },
  });
  const analyzeFields = loadAnalyzeFields(org?.clientExtraFieldsDef);

  const recordWhere = {
    organizationId,
    categoryId: { in: leafIds },
    date: { gte: from, lte: to },
  };
  await assertStatsScope(recordWhere);

  const records = await prisma.performanceRecord.findMany({
    where: recordWhere,
    select: {
      categoryId: true,
      recordType: true,
      clientId: true,
      partnerId: true,
      headCount: true,
      isPaid: true,
      freeMaleCount: true,
      freeFemaleCount: true,
      paidMaleCount: true,
      paidFemaleCount: true,
      client: {
        select: {
          id: true,
          profile: {
            select: {
              gender: true,
              birthDate: true,
              incomeBracket: { select: { name: true } },
              extraValues: analyzeFields.length > 0,
            },
          },
        },
      },
    },
  });

  const refDate = to;

  const uniqueClients = new Set<string>();
  let individualTotal = 0;
  let aggregateTotal = 0;

  const breakdown = { paidMale: 0, paidFemale: 0, paidUnknown: 0, freeMale: 0, freeFemale: 0, freeUnknown: 0 };

  type GBucket = { male: number; female: number; unknown: number };
  const ageMap = new Map<string, GBucket>();
  AGE_BAND_ORDER.forEach((b) => ageMap.set(b, { male: 0, female: 0, unknown: 0 }));
  const incomeMap = new Map<string, GBucket>();
  const extraMaps = initExtraMaps(analyzeFields);
  const catMap = new Map<string, { name: string; path: string; total: number; unique: Set<string> }>();
  leafIds.forEach((id) => {
    const m = leafMeta.get(id)!;
    catMap.set(id, { name: m.name, path: m.path, total: 0, unique: new Set() });
  });

  for (const rec of records) {
    const cat = catMap.get(rec.categoryId);
    if (!cat) continue;

    switch (rec.recordType) {
      case 'INDIVIDUAL':
      case 'ATTENDANCE': {
        individualTotal += 1;
        cat.total += 1;
        if (rec.clientId) {
          uniqueClients.add(rec.clientId);
          cat.unique.add(rec.clientId);
        }
        const gender = rec.client?.profile?.gender ?? null;
        const paid = rec.isPaid === true;
        const gKey: keyof GBucket = gender === 'male' ? 'male' : gender === 'female' ? 'female' : 'unknown';

        if (paid && gender === 'male') breakdown.paidMale += 1;
        else if (paid && gender === 'female') breakdown.paidFemale += 1;
        else if (paid) breakdown.paidUnknown += 1;
        else if (gender === 'male') breakdown.freeMale += 1;
        else if (gender === 'female') breakdown.freeFemale += 1;
        else breakdown.freeUnknown += 1;

        const band = ageBandLabel(rec.client?.profile?.birthDate ?? null, refDate);
        const ageB = ageMap.get(band) ?? { male: 0, female: 0, unknown: 0 };
        ageB[gKey] += 1;
        ageMap.set(band, ageB);

        const incomeName = rec.client?.profile?.incomeBracket?.name ?? '미지정';
        const incB = incomeMap.get(incomeName) ?? { male: 0, female: 0, unknown: 0 };
        incB[gKey] += 1;
        incomeMap.set(incomeName, incB);

        if (analyzeFields.length > 0) {
          accumulateExtra(analyzeFields, extraMaps, rec.client?.profile?.extraValues, gKey);
        }
        break;
      }
      case 'AGGREGATE': {
        const sum = (rec.paidMaleCount ?? 0) + (rec.paidFemaleCount ?? 0) + (rec.freeMaleCount ?? 0) + (rec.freeFemaleCount ?? 0);
        aggregateTotal += sum;
        cat.total += sum;
        break;
      }
      case 'PARTNER': {
        const head = rec.headCount ?? 0;
        aggregateTotal += head;
        cat.total += head;
        // 단체는 참여자 개인을 식별하지 않지만, 단체 자체가 하나의 참여 주체다.
        // 그래서 실인원 1로 센다(같은 단체가 여러 번 와도 1). 사업 분류별 통계 탭은
        // 진작 이 규칙이었는데(statisticsGrouping의 uniqueTotal) 현황판만 0으로 셌다.
        // 이용자 id와 섞이지 않도록 접두사를 붙인다.
        if (rec.partnerId) {
          const key = `partner:${rec.partnerId}`;
          uniqueClients.add(key);
          cat.unique.add(key);
        }
        break;
      }
    }
  }

  const age = AGE_BAND_ORDER
    .map((band) => {
      const b = ageMap.get(band)!;
      return { band, male: b.male, female: b.female, unknown: b.unknown, total: b.male + b.female + b.unknown };
    })
    .filter((b) => b.total > 0);

  const income = Array.from(incomeMap.entries())
    .map(([name, b]) => ({ name, male: b.male, female: b.female, unknown: b.unknown, total: b.male + b.female + b.unknown }))
    .filter((b) => b.total > 0)
    .sort((a, b) => b.total - a.total);

  const byCategory = Array.from(catMap.values())
    .map((c) => ({ name: c.name, path: c.path, total: c.total, unique: c.unique.size }))
    .filter((c) => c.total > 0 || c.unique > 0)
    .sort((a, b) => b.total - a.total);

  return {
    uniqueClients: uniqueClients.size,
    individualTotal,
    aggregateTotal,
    breakdown,
    age,
    income,
    byCategory,
    extra: buildExtraResponse(analyzeFields, extraMaps),
  };
}
