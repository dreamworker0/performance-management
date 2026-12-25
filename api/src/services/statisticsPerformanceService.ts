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
      _sum: {
        paidMaleCount: true, paidFemaleCount: true, paidUnknownCount: true,
        freeMaleCount: true, freeFemaleCount: true, freeUnknownCount: true,
      },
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
    uniqueUnsetMale: Set<string>;
    uniqueUnsetFemale: Set<string>;
    uniqueUnknown: Set<string>;
    totalPaidMale: number;
    totalPaidFemale: number;
    totalFreeMale: number;
    totalFreeFemale: number;
    totalUnsetMale: number;
    totalUnsetFemale: number;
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
    uniqueUnsetMale: new Set(),
    uniqueUnsetFemale: new Set(),
    uniqueUnknown: new Set(),
    totalPaidMale: 0,
    totalPaidFemale: 0,
    totalFreeMale: 0,
    totalFreeFemale: 0,
    totalUnsetMale: 0,
    totalUnsetFemale: 0,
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
    // 정하지 않은 것(null)을 무료로 세지 않는다 — 무료로 확정된 인원과 구분되지 않는다.
    const paid = row.isPaid === true;
    const free = row.isPaid === false;
    const isMale = gender === 'male';
    const isFemale = gender === 'female';
    if (paid && isMale) { b.uniquePaidMale.add(row.clientId); b.totalPaidMale += n; }
    else if (paid && isFemale) { b.uniquePaidFemale.add(row.clientId); b.totalPaidFemale += n; }
    else if (free && isMale) { b.uniqueFreeMale.add(row.clientId); b.totalFreeMale += n; }
    else if (free && isFemale) { b.uniqueFreeFemale.add(row.clientId); b.totalFreeFemale += n; }
    else if (isMale) { b.uniqueUnsetMale.add(row.clientId); b.totalUnsetMale += n; }
    else if (isFemale) { b.uniqueUnsetFemale.add(row.clientId); b.totalUnsetFemale += n; }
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
    // 표의 '미상' 칸은 유료·무료를 가르지 않는다 — 이용자 실적의 성별 미상과 같은 칸이다.
    b.totalUnknown += (row._sum.freeUnknownCount ?? 0) + (row._sum.paidUnknownCount ?? 0);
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
      clientIdsUnsetMale: b.uniqueUnsetMale,
      clientIdsUnsetFemale: b.uniqueUnsetFemale,
      clientIdsUnknown: b.uniqueUnknown,
      clientIdsAll: b.uniqueClients,
      partnerIds: b.uniquePartners,
      totalPaidMale: b.totalPaidMale,
      totalPaidFemale: b.totalPaidFemale,
      totalFreeMale: b.totalFreeMale,
      totalFreeFemale: b.totalFreeFemale,
      totalUnsetMale: b.totalUnsetMale,
      totalUnsetFemale: b.totalUnsetFemale,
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

  // groupBy 로 (사업 × 이용자 × 유무료) 조합만 받는다 — 사업 분류별과 같은 방식(2026-09-25).
  // 성별·생년은 이용자 쪽에서 따로 읽는다. 관계 필터(some) 안은 soft delete 확장이 닿지 않아
  // deletedAt 을 직접 건다.
  const [personRows, clientProfiles] = await Promise.all([
    prisma.performanceRecord.groupBy({
      by: ['categoryId', 'clientId', 'isPaid'],
      where: { ...recordWhere, organizationId },
      _count: { _all: true },
    }),
    prisma.client.findMany({
      where: { organizationId, performanceRecords: { some: { ...recordWhere, deletedAt: null } } },
      select: { id: true, profile: { select: { gender: true, birthDate: true } } },
    }),
  ]);
  const profileOf = new Map(clientProfiles.map((c) => [c.id, c.profile]));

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
  for (const rec of personRows) {
    if (!rec.clientId) continue;
    const n = rec._count._all;
    const profile = profileOf.get(rec.clientId) ?? null;
    const gender = profile?.gender ?? null;
    const band = ageBandLabel(profile?.birthDate ?? null, refDate);
    const key = `${rec.categoryId}#${band}`;
    if (!buckets.has(key)) {
      buckets.set(key, emptyRow());
    }
    const row = buckets.get(key)!;
    row.allClients.add(rec.clientId);
    const paid = rec.isPaid === true;
    const free = rec.isPaid === false;
    if (paid && gender === 'male') { row.uniquePaidMale.add(rec.clientId); row.totalPaidMale += n; }
    else if (paid && gender === 'female') { row.uniquePaidFemale.add(rec.clientId); row.totalPaidFemale += n; }
    else if (free && gender === 'male') { row.uniqueFreeMale.add(rec.clientId); row.totalFreeMale += n; }
    else if (free && gender === 'female') { row.uniqueFreeFemale.add(rec.clientId); row.totalFreeFemale += n; }
    else if (gender === 'male') { row.uniqueUnsetMale.add(rec.clientId); row.totalUnsetMale += n; }
    else if (gender === 'female') { row.uniqueUnsetFemale.add(rec.clientId); row.totalUnsetFemale += n; }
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

/**
 * 그래프 통계의 "사업별 연인원·실인원" 표 — 분류 단계(1이 맨 위)마다 **이름으로** 묶은 행.
 *
 * 화면이 경로 앞부분으로 묶다 보니, 부서가 다른 같은 이름의 기능('지역조직')이 부서 수만큼
 * 따로 나왔다. 기관 전체 기준으로 같은 이름끼리 합친다. 경로가 그 단계보다 얕은 세부사업은
 * 자기 이름으로 둔다(가장 깊은 단계 = 세부사업 이름).
 *
 * 실인원은 행끼리 더하면 두 곳에 온 사람이 두 번 세진다 — 이용자·단체 id의 합집합으로 센다.
 * 그래서 화면이 아니라 서버에서 만든다(id 집합은 응답에 없다).
 */
function buildOverviewByDepth(
  cats: Iterable<{ name: string; path: string; total: number; unique: Set<string> }>,
): Record<number, Array<{ name: string; total: number; unique: number }>> {
  const list = [...cats].filter((c) => c.total > 0 || c.unique.size > 0);
  const maxDepth = list.reduce((m, c) => Math.max(m, c.path.split('/').filter(Boolean).length), 1);
  const out: Record<number, Array<{ name: string; total: number; unique: number }>> = {};
  for (let depth = 1; depth <= maxDepth; depth++) {
    const groups = new Map<string, { total: number; unique: Set<string> }>();
    for (const c of list) {
      const parts = c.path.split('/').filter(Boolean);
      const name = parts.length > 0 ? parts[Math.min(depth, parts.length) - 1]! : c.name;
      const g = groups.get(name) ?? { total: 0, unique: new Set<string>() };
      g.total += c.total;
      for (const id of c.unique) g.unique.add(id);
      groups.set(name, g);
    }
    out[depth] = [...groups.entries()]
      .map(([name, g]) => ({ name, total: g.total, unique: g.unique.size }))
      .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'ko'));
  }
  return out;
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
      breakdown: { paidMale: 0, paidFemale: 0, paidUnknown: 0, freeMale: 0, freeFemale: 0, freeUnknown: 0, unsetMale: 0, unsetFemale: 0, unsetUnknown: 0 },
      age: [], income: [], byCategory: [], byDepth: {}, extra: [],
      paidSplit: { paid: 0, free: 0, unset: 0, unsetRecords: 0 },
      unique: {
        persons: 0,
        breakdown: { paidMale: 0, paidFemale: 0, paidUnknown: 0, freeMale: 0, freeFemale: 0, freeUnknown: 0, unsetMale: 0, unsetFemale: 0, unsetUnknown: 0 },
        age: [], income: [], extra: [],
      },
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

  // groupBy 로 묶어서 받는다 — 사업 분류별과 같은 방식(2026-09-25). 착지 대시보드가
  // 이번 달·지난달로 두 번 부르는 경로라 호출 빈도가 가장 높다.
  // 분포(성별·나이·소득·추가필드)는 전부 연인원(행) 가중이므로 조합별 행 수(n)로 곱한다.
  const PERSON_TYPES: RecordType[] = ['INDIVIDUAL', 'ATTENDANCE'];
  const [personRows, clientProfiles, aggregateRows, partnerRows] = await Promise.all([
    prisma.performanceRecord.groupBy({
      by: ['categoryId', 'clientId', 'isPaid'],
      where: { ...recordWhere, organizationId, recordType: { in: PERSON_TYPES } },
      _count: { _all: true },
    }),
    // ⚠️ 관계 필터(some) 안은 soft delete 확장이 닿지 않으므로 deletedAt 을 직접 건다.
    prisma.client.findMany({
      where: {
        organizationId,
        performanceRecords: { some: { ...recordWhere, recordType: { in: PERSON_TYPES }, deletedAt: null } },
      },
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
    }),
    prisma.performanceRecord.groupBy({
      by: ['categoryId'],
      where: { ...recordWhere, organizationId, recordType: 'AGGREGATE' },
      _sum: {
        paidMaleCount: true, paidFemaleCount: true, paidUnknownCount: true,
        freeMaleCount: true, freeFemaleCount: true, freeUnknownCount: true,
      },
    }),
    prisma.performanceRecord.groupBy({
      by: ['categoryId', 'partnerId', 'isPaid'],
      where: { ...recordWhere, organizationId, recordType: 'PARTNER' },
      _count: { _all: true },
      _sum: { headCount: true },
    }),
  ]);
  const profileOf = new Map(clientProfiles.map((c) => [c.id, c.profile]));

  const refDate = to;

  const uniqueClients = new Set<string>();
  let individualTotal = 0;
  let aggregateTotal = 0;

  const breakdown = { paidMale: 0, paidFemale: 0, paidUnknown: 0, freeMale: 0, freeFemale: 0, freeUnknown: 0, unsetMale: 0, unsetFemale: 0, unsetUnknown: 0 };

  /**
   * 유료·무료·미지정 연인원. 셋의 합은 individualTotal + aggregateTotal 과 같다.
   * breakdown 은 미지정을 무료에 넣어 세지만(통계 탭의 기존 규칙), 현황판은 고칠 것이
   * 남았는지 알아야 하므로 따로 센다. unsetRecords 는 사람이 아니라 실적 건수 —
   * 실적 목록의 "유료/무료 미지정만 보기"에 나오는 줄 수와 맞춘다.
   */
  const paidSplit = { paid: 0, free: 0, unset: 0, unsetRecords: 0 };
  const addPaidSplit = (isPaid: boolean | null, people: number, records: number) => {
    if (isPaid === true) paidSplit.paid += people;
    else if (isPaid === false) paidSplit.free += people;
    else {
      paidSplit.unset += people;
      paidSplit.unsetRecords += records;
    }
  };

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

  // 실인원 기준 분포용 — 이용자마다 유료·무료·미지정으로 한 번이라도 왔는지.
  const personPay = new Map<string, { paid: boolean; free: boolean; unset: boolean }>();

  for (const rec of personRows) {
    const cat = catMap.get(rec.categoryId);
    if (!cat) continue;
    const n = rec._count._all;
    individualTotal += n;
    cat.total += n;
    addPaidSplit(rec.isPaid, n, n);
    const paid = rec.isPaid === true;
    const free = rec.isPaid === false;
    if (rec.clientId) {
      uniqueClients.add(rec.clientId);
      cat.unique.add(rec.clientId);
      const pay = personPay.get(rec.clientId) ?? { paid: false, free: false, unset: false };
      if (paid) pay.paid = true; else if (free) pay.free = true; else pay.unset = true;
      personPay.set(rec.clientId, pay);
    }
    const profile = rec.clientId ? profileOf.get(rec.clientId) ?? null : null;
    const gender = profile?.gender ?? null;
    const gKey: keyof GBucket = gender === 'male' ? 'male' : gender === 'female' ? 'female' : 'unknown';

    if (paid && gender === 'male') breakdown.paidMale += n;
    else if (paid && gender === 'female') breakdown.paidFemale += n;
    else if (paid) breakdown.paidUnknown += n;
    else if (free && gender === 'male') breakdown.freeMale += n;
    else if (free && gender === 'female') breakdown.freeFemale += n;
    else if (free) breakdown.freeUnknown += n;
    else if (gender === 'male') breakdown.unsetMale += n;
    else if (gender === 'female') breakdown.unsetFemale += n;
    else breakdown.unsetUnknown += n;

    const band = ageBandLabel(profile?.birthDate ?? null, refDate);
    const ageB = ageMap.get(band) ?? { male: 0, female: 0, unknown: 0 };
    ageB[gKey] += n;
    ageMap.set(band, ageB);

    const incomeName = profile?.incomeBracket?.name ?? '미지정';
    const incB = incomeMap.get(incomeName) ?? { male: 0, female: 0, unknown: 0 };
    incB[gKey] += n;
    incomeMap.set(incomeName, incB);

    if (analyzeFields.length > 0) {
      accumulateExtra(analyzeFields, extraMaps, profile?.extraValues, gKey, n);
    }
  }
  for (const rec of aggregateRows) {
    const cat = catMap.get(rec.categoryId);
    if (!cat) continue;
    const paidSum = (rec._sum.paidMaleCount ?? 0) + (rec._sum.paidFemaleCount ?? 0) + (rec._sum.paidUnknownCount ?? 0);
    const freeSum = (rec._sum.freeMaleCount ?? 0) + (rec._sum.freeFemaleCount ?? 0) + (rec._sum.freeUnknownCount ?? 0);
    const sum = paidSum + freeSum;
    paidSplit.paid += paidSum;
    paidSplit.free += freeSum;
    aggregateTotal += sum;
    cat.total += sum;
  }
  for (const rec of partnerRows) {
    const cat = catMap.get(rec.categoryId);
    if (!cat) continue;
    const head = rec._sum.headCount ?? 0;
    aggregateTotal += head;
    cat.total += head;
    addPaidSplit(rec.isPaid, head, rec._count._all);
    // 단체는 참여자 개인을 식별하지 않지만, 단체 자체가 하나의 참여 주체다.
    // 그래서 실인원 1로 센다(같은 단체가 여러 번 와도 1). 사업 분류별 통계 탭은
    // 진작 이 규칙이었는데(statisticsGrouping의 uniqueTotal) 현황판만 0으로 셌다.
    // 이용자 id와 섞이지 않도록 접두사를 붙인다.
    if (rec.partnerId) {
      const key = `partner:${rec.partnerId}`;
      uniqueClients.add(key);
      cat.unique.add(key);
    }
  }

  const toAgeList = (m: Map<string, GBucket>) => AGE_BAND_ORDER
    .map((band) => {
      const b = m.get(band)!;
      return { band, male: b.male, female: b.female, unknown: b.unknown, total: b.male + b.female + b.unknown };
    })
    .filter((b) => b.total > 0);
  const toIncomeList = (m: Map<string, GBucket>) => Array.from(m.entries())
    .map(([name, b]) => ({ name, male: b.male, female: b.female, unknown: b.unknown, total: b.male + b.female + b.unknown }))
    .filter((b) => b.total > 0)
    // 동률은 이름순으로 고정한다 — 예전에는 DB 가 준 행 순서에 따라 동률끼리 순서가 흔들렸다.
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));

  const age = toAgeList(ageMap);
  const income = toIncomeList(incomeMap);

  /**
   * 실인원 기준 분포 — 위 분포는 전부 연인원(행) 가중이라, 사람마다 한 번씩 다시 센다.
   * 단체는 성별·나이·소득이 없으므로 들어가지 않는다(그래서 persons ≤ uniqueClients).
   * 유료와 무료(또는 미지정)를 모두 이용한 사람은 breakdown 의 해당 칸마다 1씩 들어간다 — 표 탭의
   * 유/무료 실인원과 같은 규칙이다. 성별·나이·소득·추가 필드는 사람당 한 번이다.
   */
  const uBreakdown = { paidMale: 0, paidFemale: 0, paidUnknown: 0, freeMale: 0, freeFemale: 0, freeUnknown: 0, unsetMale: 0, unsetFemale: 0, unsetUnknown: 0 };
  const uAgeMap = new Map<string, GBucket>();
  AGE_BAND_ORDER.forEach((b) => uAgeMap.set(b, { male: 0, female: 0, unknown: 0 }));
  const uIncomeMap = new Map<string, GBucket>();
  const uExtraMaps = initExtraMaps(analyzeFields);
  for (const [clientId, pay] of personPay) {
    const profile = profileOf.get(clientId) ?? null;
    const gender = profile?.gender ?? null;
    const gKey: keyof GBucket = gender === 'male' ? 'male' : gender === 'female' ? 'female' : 'unknown';
    const suffix = gKey === 'male' ? 'Male' : gKey === 'female' ? 'Female' : 'Unknown';
    if (pay.paid) uBreakdown[`paid${suffix}`] += 1;
    if (pay.free) uBreakdown[`free${suffix}`] += 1;
    if (pay.unset) uBreakdown[`unset${suffix}`] += 1;

    const band = ageBandLabel(profile?.birthDate ?? null, refDate);
    const ageB = uAgeMap.get(band) ?? { male: 0, female: 0, unknown: 0 };
    ageB[gKey] += 1;
    uAgeMap.set(band, ageB);

    const incomeName = profile?.incomeBracket?.name ?? '미지정';
    const incB = uIncomeMap.get(incomeName) ?? { male: 0, female: 0, unknown: 0 };
    incB[gKey] += 1;
    uIncomeMap.set(incomeName, incB);

    if (analyzeFields.length > 0) {
      accumulateExtra(analyzeFields, uExtraMaps, profile?.extraValues, gKey);
    }
  }
  const unique = {
    persons: personPay.size,
    breakdown: uBreakdown,
    age: toAgeList(uAgeMap),
    income: toIncomeList(uIncomeMap),
    extra: buildExtraResponse(analyzeFields, uExtraMaps),
  };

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
    byDepth: buildOverviewByDepth(catMap.values()),
    extra: buildExtraResponse(analyzeFields, extraMaps),
    paidSplit,
    unique,
  };
}
