import { prisma } from '../lib/prisma.js';
import { scopeCategoriesForRole } from '../middleware/auth.js';
import type { Role } from '../middleware/auth.js';
import {
  parseCategoryIds,
  ageBandLabel,
  loadAnalyzeFields,
  initExtraMaps,
  accumulateExtra,
  buildExtraResponse,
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
    for (const categoryId of categoryIds) {
      const node = await prisma.category.findFirst({
        where: { id: categoryId, organizationId },
        select: { id: true, path: true, isLeaf: true, fiscalYear: true },
      });
      if (!node) continue;
      if (node.isLeaf) {
        const leaf = await prisma.category.findFirst({
          where: { id: node.id, organizationId, ...scope },
          select: { id: true, path: true, name: true, targetCount: true, targetUniquePeople: true, targetTotalPeople: true },
        });
        if (leaf) resultMap.set(leaf.id, leaf);
      } else {
        const children = await prisma.category.findMany({
          where: {
            organizationId,
            fiscalYear: node.fiscalYear,
            isLeaf: true,
            path: { startsWith: node.path + '/' },
            ...scope,
          },
          select: { id: true, path: true, name: true, targetCount: true, targetUniquePeople: true, targetTotalPeople: true },
          orderBy: { path: 'asc' },
        });
        for (const c of children) resultMap.set(c.id, c);
      }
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

  const records = await prisma.performanceRecord.findMany({
    where: {
      organizationId,
      categoryId: { in: leafIds },
      date: { gte: from, lte: to },
    },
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

export async function getStatisticsByClient(
  organizationId: string,
  clientId: string,
  from: Date,
  to: Date,
) {
  const client = await prisma.client.findFirst({
    where: { id: clientId, organizationId },
    select: {
      id: true,
      clientNumber: true,
      name: true,
      status: true,
      profile: {
        select: {
          gender: true,
          birthDate: true,
          phone: true,
          address: true,
          adminDistrict: { select: { id: true, name: true } },
          incomeBracket: { select: { id: true, name: true } },
        },
      },
    },
  });
  if (!client) {
    throw Object.assign(new Error('이용자를 찾을 수 없습니다.'), { status: 404 });
  }

  const records = await prisma.performanceRecord.findMany({
    where: {
      organizationId,
      clientId: client.id,
      recordType: { in: ['INDIVIDUAL', 'ATTENDANCE'] },
      date: { gte: from, lte: to },
    },
    select: {
      date: true,
      session: true,
      categoryId: true,
      category: { select: { id: true, name: true, path: true } },
    },
    orderBy: [{ date: 'asc' }, { session: 'asc' }],
  });

  const byCategoryMap = new Map<string, { categoryId: string; name: string; path: string; sessions: number }>();
  for (const rec of records) {
    const cat = rec.category;
    if (!cat) continue;
    const existing = byCategoryMap.get(rec.categoryId);
    if (existing) existing.sessions += 1;
    else byCategoryMap.set(rec.categoryId, { categoryId: cat.id, name: cat.name, path: cat.path, sessions: 1 });
  }
  const byCategory = Array.from(byCategoryMap.values()).sort((a, b) => b.sessions - a.sessions);

  const timeline = records.map((rec) => ({
    date: rec.date.toISOString().slice(0, 10),
    session: rec.session,
    categoryId: rec.categoryId,
    categoryName: rec.category?.name ?? '',
    categoryPath: rec.category?.path ?? '',
  }));

  return {
    client: {
      id: client.id,
      clientNumber: client.clientNumber,
      name: client.name,
      status: client.status,
      profile: client.profile
        ? {
            gender: client.profile.gender,
            birthDate: client.profile.birthDate ? client.profile.birthDate.toISOString().slice(0, 10) : null,
            phone: client.profile.phone,
            address: client.profile.address,
            adminDistrict: client.profile.adminDistrict,
            incomeBracket: client.profile.incomeBracket,
          }
        : null,
    },
    byCategory,
    timeline,
  };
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

  const records = await prisma.performanceRecord.findMany({
    where: {
      organizationId,
      categoryId: { in: leafIds },
      recordType: { in: ['INDIVIDUAL', 'ATTENDANCE'] },
      date: { gte: from, lte: to },
    },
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
  const BAND_ORDER = ['0대', '10대', '20대', '30대', '40대', '50대', '60대', '70대', '80대', '90대 이상', '미상'];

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
    for (const band of BAND_ORDER) {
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

  const records = await prisma.performanceRecord.findMany({
    where: {
      organizationId,
      categoryId: { in: leafIds },
      date: { gte: from, lte: to },
    },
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

  const BAND_ORDER = ['0대', '10대', '20대', '30대', '40대', '50대', '60대', '70대', '80대', '90대 이상', '미상'];
  const refDate = to;

  const uniqueClients = new Set<string>();
  let individualTotal = 0;
  let aggregateTotal = 0;

  const breakdown = { paidMale: 0, paidFemale: 0, paidUnknown: 0, freeMale: 0, freeFemale: 0, freeUnknown: 0 };

  type GBucket = { male: number; female: number; unknown: number };
  const ageMap = new Map<string, GBucket>();
  BAND_ORDER.forEach((b) => ageMap.set(b, { male: 0, female: 0, unknown: 0 }));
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

  const age = BAND_ORDER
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

export async function getMembersDemographics(organizationId: string) {
  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { clientExtraFieldsDef: true },
  });
  const analyzeFields = loadAnalyzeFields(org?.clientExtraFieldsDef);

  const clients = await prisma.client.findMany({
    where: { organizationId },
    select: {
      id: true,
      profile: {
        select: {
          gender: true,
          birthDate: true,
          incomeBracket: { select: { name: true } },
          adminDistrict: { select: { name: true } },
          extraValues: analyzeFields.length > 0,
        },
      },
    },
  });

  const BAND_ORDER = ['0대', '10대', '20대', '30대', '40대', '50대', '60대', '70대', '80대', '90대 이상', '미상'];
  const refDate = new Date();

  type GBucket = { male: number; female: number; unknown: number };
  const mkG = (): GBucket => ({ male: 0, female: 0, unknown: 0 });

  const gender = { male: 0, female: 0, unknown: 0 };
  const ageMap = new Map<string, GBucket>();
  BAND_ORDER.forEach((b) => ageMap.set(b, mkG()));
  const incomeMap = new Map<string, GBucket>();
  const districtMap = new Map<string, number>();
  const extraMaps = initExtraMaps(analyzeFields);

  for (const c of clients) {
    const g = c.profile?.gender ?? null;
    const gKey: keyof GBucket = g === 'male' ? 'male' : g === 'female' ? 'female' : 'unknown';
    gender[gKey] += 1;

    const band = ageBandLabel(c.profile?.birthDate ?? null, refDate);
    ageMap.get(band)![gKey] += 1;

    const incomeName = c.profile?.incomeBracket?.name ?? '미지정';
    const incB = incomeMap.get(incomeName) ?? mkG();
    incB[gKey] += 1;
    incomeMap.set(incomeName, incB);

    const districtName = c.profile?.adminDistrict?.name ?? '미지정';
    districtMap.set(districtName, (districtMap.get(districtName) ?? 0) + 1);

    if (analyzeFields.length > 0) {
      accumulateExtra(analyzeFields, extraMaps, c.profile?.extraValues, gKey);
    }
  }

  const age = BAND_ORDER
    .map((band) => {
      const b = ageMap.get(band)!;
      return { band, male: b.male, female: b.female, unknown: b.unknown, total: b.male + b.female + b.unknown };
    })
    .filter((b) => b.total > 0);

  const income = Array.from(incomeMap.entries())
    .map(([name, b]) => ({ name, male: b.male, female: b.female, unknown: b.unknown, total: b.male + b.female + b.unknown }))
    .filter((b) => b.total > 0)
    .sort((a, b) => b.total - a.total);

  const district = Array.from(districtMap.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);

  return {
    total: clients.length,
    gender,
    age,
    income,
    district,
    extra: buildExtraResponse(analyzeFields, extraMaps),
  };
}

export async function getActivityMonitor(
  organizationId: string,
  role: Role,
  uid: string,
  teamId: string | null,
  from: Date,
  to: Date,
) {
  const fiscalYear = from.getUTCFullYear();
  const scope = await scopeCategoriesForRole(organizationId, role, uid, fiscalYear, teamId);

  const leaves = await prisma.category.findMany({
    where: { organizationId, fiscalYear, isLeaf: true, isActive: true, ...scope },
    select: { id: true, name: true, path: true, assignedUserIds: true, instructorUserIds: true },
    orderBy: { path: 'asc' },
  });
  const leafIds = leaves.map((l) => l.id);

  if (leafIds.length === 0) {
    return { recentRecords: [], uninputCategories: [], employeeActivity: [] };
  }

  const withRecords = await prisma.performanceRecord.groupBy({
    by: ['categoryId'],
    where: { organizationId, categoryId: { in: leafIds }, date: { gte: from, lte: to } },
  });
  const activeCatIds = new Set(withRecords.map((g) => g.categoryId));

  const uninputLeaves = leaves.filter((l) => !activeCatIds.has(l.id));
  const assigneeIds = Array.from(
    new Set(uninputLeaves.flatMap((l) => [...l.assignedUserIds, ...l.instructorUserIds])),
  );
  const assigneeUsers = assigneeIds.length
    ? await prisma.user.findMany({
        where: { id: { in: assigneeIds }, organizationId },
        select: { id: true, name: true },
      })
    : [];
  const nameById = new Map(assigneeUsers.map((u) => [u.id, u.name]));
  const uninputCategories = uninputLeaves.map((l) => ({
    id: l.id,
    name: l.name,
    path: l.path,
    assignees: Array.from(new Set([...l.assignedUserIds, ...l.instructorUserIds]))
      .map((uid) => nameById.get(uid))
      .filter((n): n is string => Boolean(n)),
  }));

  const recent = await prisma.performanceRecord.findMany({
    where: { organizationId, categoryId: { in: leafIds }, date: { gte: from, lte: to } },
    orderBy: { createdAt: 'desc' },
    take: 10,
    select: {
      id: true,
      date: true,
      recordType: true,
      createdAt: true,
      category: { select: { name: true, path: true } },
      createdBy: { select: { name: true } },
    },
  });
  const recentRecords = recent.map((rec) => ({
    id: rec.id,
    date: rec.date.toISOString().slice(0, 10),
    recordType: rec.recordType,
    categoryName: rec.category.name,
    categoryPath: rec.category.path,
    createdByName: rec.createdBy.name,
    createdAt: rec.createdAt.toISOString(),
  }));

  let employeeActivity: Array<{ id: string; name: string; role: string; count: number }> = [];
  if (role !== 'instructor') {
    const grouped = await prisma.performanceRecord.groupBy({
      by: ['createdById'],
      where: { organizationId, categoryId: { in: leafIds }, date: { gte: from, lte: to } },
      _count: { _all: true },
    });
    const countById = new Map(grouped.map((g) => [g.createdById, g._count._all]));
    const employees = await prisma.user.findMany({
      where: {
        organizationId,
        status: 'active',
        role: { in: ['teamLeader', 'employee', 'instructor', 'nutritionist'] },
        ...(role === 'teamLeader' ? { teamId } : {}),
      },
      select: { id: true, name: true, role: true },
    });
    employeeActivity = employees
      .map((e) => ({ id: e.id, name: e.name, role: e.role, count: countById.get(e.id) ?? 0 }))
      .sort((a, b) => a.count - b.count || a.name.localeCompare(b.name));
  }

  return { recentRecords, uninputCategories, employeeActivity };
}
