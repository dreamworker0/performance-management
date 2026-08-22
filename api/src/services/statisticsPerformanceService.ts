import { prisma } from '../lib/prisma.js';
import { scopeCategoriesForRole } from '../middleware/auth.js';
import type { Role } from '../middleware/auth.js';
import { assertStatsScope } from '../lib/statsGuard.js';
import {
  parseCategoryIds,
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

  const ids = parseCategoryIds(categoryIdsParam) || (categoryIdParam ? [categoryIdParam] : []);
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

  const records = await prisma.performanceRecord.findMany({
    where: recordWhere,
    select: {
      categoryId: true,
      recordType: true,
      date: true,
      session: true,
      clientId: true,
      partnerId: true,
      headCount: true,
      isPaid: true,
      freeMaleCount: true,
      freeFemaleCount: true,
      paidMaleCount: true,
      paidFemaleCount: true,
      client: {
        select: { id: true, profile: { select: { gender: true } } },
      },
    },
  });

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

  for (const rec of records) {
    const b = buckets.get(rec.categoryId);
    if (!b) continue;
    const sessKey = `${rec.date.toISOString().slice(0, 10)}#${rec.session}`;

    switch (rec.recordType) {
      case 'INDIVIDUAL':
      case 'ATTENDANCE': {
        b.sessions.add(sessKey);
        if (rec.clientId) {
          b.uniqueClients.add(rec.clientId);
          const gender = rec.client?.profile?.gender ?? null;
          const paid = rec.isPaid === true;
          const isMale = gender === 'male';
          const isFemale = gender === 'female';
          if (paid && isMale) { b.uniquePaidMale.add(rec.clientId); b.totalPaidMale += 1; }
          else if (paid && isFemale) { b.uniquePaidFemale.add(rec.clientId); b.totalPaidFemale += 1; }
          else if (!paid && isMale) { b.uniqueFreeMale.add(rec.clientId); b.totalFreeMale += 1; }
          else if (!paid && isFemale) { b.uniqueFreeFemale.add(rec.clientId); b.totalFreeFemale += 1; }
          else { b.uniqueUnknown.add(rec.clientId); b.totalUnknown += 1; }
        }
        break;
      }
      case 'AGGREGATE': {
        b.sessions.add(sessKey);
        b.totalPaidMale += rec.paidMaleCount ?? 0;
        b.totalPaidFemale += rec.paidFemaleCount ?? 0;
        b.totalFreeMale += rec.freeMaleCount ?? 0;
        b.totalFreeFemale += rec.freeFemaleCount ?? 0;
        break;
      }
      case 'PARTNER': {
        b.sessions.add(sessKey);
        if (rec.partnerId) b.uniquePartners.add(rec.partnerId);
        b.totalPartnerHead += rec.headCount ?? 0;
        break;
      }
      case 'STAFF': {
        b.staffSessions.add(sessKey);
        b.staffCount += 1;
        break;
      }
    }
  }

  const rows = leaves.map((leaf) => {
    const b = buckets.get(leaf.id)!;
    const uniqueTotal = b.uniqueClients.size + b.uniquePartners.size;
    const totalAll = b.totalPaidMale + b.totalPaidFemale + b.totalFreeMale + b.totalFreeFemale + b.totalUnknown + b.totalPartnerHead;
    return {
      categoryId: leaf.id,
      name: leaf.name,
      path: leaf.path,
      sessions: b.sessions.size,
      uniquePaidMale: b.uniquePaidMale.size,
      uniquePaidFemale: b.uniquePaidFemale.size,
      uniqueFreeMale: b.uniqueFreeMale.size,
      uniqueFreeFemale: b.uniqueFreeFemale.size,
      uniqueUnknown: b.uniqueUnknown.size,
      uniqueClientTotal: b.uniqueClients.size,
      totalPaidMale: b.totalPaidMale,
      totalPaidFemale: b.totalPaidFemale,
      totalFreeMale: b.totalFreeMale,
      totalFreeFemale: b.totalFreeFemale,
      totalUnknown: b.totalUnknown,
      partnerCount: b.uniquePartners.size,
      partnerHead: b.totalPartnerHead,
      staffSessions: b.staffSessions.size,
      staffCount: b.staffCount,
      uniqueTotal,
      totalAll,
      target: {
        count: leaf.targetCount,
        uniquePeople: leaf.targetUniquePeople,
        totalPeople: leaf.targetTotalPeople,
      },
    };
  });

  return { rows };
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

  const ids = parseCategoryIds(categoryIdsParam) || (categoryIdParam ? [categoryIdParam] : []);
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
    const paid = rec.isPaid === true;
    if (paid && gender === 'male') { row.uniquePaidMale.add(rec.clientId); row.totalPaidMale += 1; }
    else if (paid && gender === 'female') { row.uniquePaidFemale.add(rec.clientId); row.totalPaidFemale += 1; }
    else if (!paid && gender === 'male') { row.uniqueFreeMale.add(rec.clientId); row.totalFreeMale += 1; }
    else if (!paid && gender === 'female') { row.uniqueFreeFemale.add(rec.clientId); row.totalFreeFemale += 1; }
  }

  const rows = [];
  for (const leaf of leaves) {
    for (const band of AGE_BAND_ORDER) {
      const key = `${leaf.id}#${band}`;
      const row = buckets.get(key) || emptyRow();
      const uniqueTotal = row.uniquePaidMale.size + row.uniquePaidFemale.size + row.uniqueFreeMale.size + row.uniqueFreeFemale.size;
      const total = row.totalPaidMale + row.totalPaidFemale + row.totalFreeMale + row.totalFreeFemale;

      rows.push({
        categoryId: leaf.id,
        name: leaf.name,
        path: leaf.path,
        ageBand: band,
        uniquePaidMale: row.uniquePaidMale.size,
        uniquePaidFemale: row.uniquePaidFemale.size,
        uniqueFreeMale: row.uniqueFreeMale.size,
        uniqueFreeFemale: row.uniqueFreeFemale.size,
        uniqueTotal,
        totalPaidMale: row.totalPaidMale,
        totalPaidFemale: row.totalPaidFemale,
        totalFreeMale: row.totalFreeMale,
        totalFreeFemale: row.totalFreeFemale,
        total,
      });
    }
  }

  return { rows };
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

  const ids = parseCategoryIds(categoryIdsParam) || (categoryIdParam ? [categoryIdParam] : []);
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
