/**
 * 테스트 전용 — getStatisticsByAge·getPerformanceOverview 의 2026-09-25 이전 구현
 * (기간 내 실적을 행 단위로 전부 읽어 JS로 집계).
 *
 * groupBy 로 옮긴 새 구현이 같은 값을 내는지 statisticsEquivalence.integration.test.ts 가
 * 무작위 픽스처로 나란히 비교한다. **운영 코드에서 import 하지 않는다.**
 * 본문은 옛 구현을 한 글자도 바꾸지 않고 옮겼다(import 경로·함수 이름만 다르다).
 */
import { prisma } from '../../../lib/prisma.js';
import { scopeCategoriesForRole } from '../../../middleware/auth.js';
import type { Role } from '../../../middleware/auth.js';
import { assertStatsScope } from '../../../lib/statsGuard.js';
import {
  buildAgeGroupsByDepth,
  ageLeafRowToStatRow,
  type AgeLeafRowInput,
} from '../../../services/statisticsGrouping.js';
import {
  resolveCategoryIdsParam,
  ageBandLabel,
  loadAnalyzeFields,
  initExtraMaps,
  accumulateExtra,
  buildExtraResponse,
  AGE_BAND_ORDER,
} from '../../../services/statisticsHelpers.js';
import { resolveLeafCategories } from '../../../services/statisticsPerformanceService.js';

export async function getStatisticsByAgeLegacy(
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
    uniqueUnsetMale: Set<string>;
    uniqueUnsetFemale: Set<string>;
    /** 칸을 가리지 않은 전체. 유료·무료 양쪽에 나온 사람을 두 번 세지 않으려면 필요하다. */
    allClients: Set<string>;
    totalPaidMale: number;
    totalPaidFemale: number;
    totalFreeMale: number;
    totalFreeFemale: number;
    totalUnsetMale: number;
    totalUnsetFemale: number;
  };
  const emptyRow = (): Row => ({
    uniquePaidMale: new Set(),
    uniquePaidFemale: new Set(),
    uniqueFreeMale: new Set(),
    uniqueFreeFemale: new Set(),
    uniqueUnsetMale: new Set(),
    uniqueUnsetFemale: new Set(),
    allClients: new Set(),
    totalPaidMale: 0,
    totalPaidFemale: 0,
    totalFreeMale: 0,
    totalFreeFemale: 0,
    totalUnsetMale: 0,
    totalUnsetFemale: 0,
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
    const free = rec.isPaid === false; // 미지정을 무료와 나눈다(2026-12-25 규칙 변경 — 새 구현과 함께 고쳤다)
    if (paid && gender === 'male') { row.uniquePaidMale.add(rec.clientId); row.totalPaidMale += 1; }
    else if (paid && gender === 'female') { row.uniquePaidFemale.add(rec.clientId); row.totalPaidFemale += 1; }
    else if (free && gender === 'male') { row.uniqueFreeMale.add(rec.clientId); row.totalFreeMale += 1; }
    else if (free && gender === 'female') { row.uniqueFreeFemale.add(rec.clientId); row.totalFreeFemale += 1; }
    else if (gender === 'male') { row.uniqueUnsetMale.add(rec.clientId); row.totalUnsetMale += 1; }
    else if (gender === 'female') { row.uniqueUnsetFemale.add(rec.clientId); row.totalUnsetFemale += 1; }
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
        clientIdsUnsetMale: row.uniqueUnsetMale,
        clientIdsUnsetFemale: row.uniqueUnsetFemale,
        clientIdsAll: row.allClients,
        totalPaidMale: row.totalPaidMale,
        totalPaidFemale: row.totalPaidFemale,
        totalFreeMale: row.totalFreeMale,
        totalFreeFemale: row.totalFreeFemale,
        totalUnsetMale: row.totalUnsetMale,
        totalUnsetFemale: row.totalUnsetFemale,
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

export async function getPerformanceOverviewLegacy(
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
      breakdown: { paidMale: 0, paidFemale: 0, paidUnknown: 0, freeMale: 0, freeFemale: 0, freeUnknown: 0, unsetMale: 0, unsetFemale: 0, unsetUnknown: 0 },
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

  const breakdown = { paidMale: 0, paidFemale: 0, paidUnknown: 0, freeMale: 0, freeFemale: 0, freeUnknown: 0, unsetMale: 0, unsetFemale: 0, unsetUnknown: 0 };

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
        const free = rec.isPaid === false; // 미지정을 무료와 나눈다(2026-12-25 규칙 변경 — 새 구현과 함께 고쳤다)
        const gKey: keyof GBucket = gender === 'male' ? 'male' : gender === 'female' ? 'female' : 'unknown';

        if (paid && gender === 'male') breakdown.paidMale += 1;
        else if (paid && gender === 'female') breakdown.paidFemale += 1;
        else if (paid) breakdown.paidUnknown += 1;
        else if (free && gender === 'male') breakdown.freeMale += 1;
        else if (free && gender === 'female') breakdown.freeFemale += 1;
        else if (free) breakdown.freeUnknown += 1;
        else if (gender === 'male') breakdown.unsetMale += 1;
        else if (gender === 'female') breakdown.unsetFemale += 1;
        else breakdown.unsetUnknown += 1;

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
