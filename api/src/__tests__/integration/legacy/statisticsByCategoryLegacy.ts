/**
 * 테스트 전용 — getStatisticsByCategory 의 2026-09-25 이전 구현(기간 내 실적을 전부 읽어 JS로 집계).
 *
 * groupBy 로 옮긴 새 구현(services/statisticsPerformanceService.ts)이 같은 값을 내는지
 * statisticsEquivalence.integration.test.ts 가 무작위 픽스처로 나란히 비교한다.
 * **운영 코드에서 import 하지 않는다.** 새 구현이 충분히 검증되면 이 파일과 비교 테스트를 함께 지운다.
 * 본문은 옛 구현을 한 글자도 바꾸지 않고 옮겼다(import 경로·함수 이름만 다르다).
 */
import { prisma } from '../../../lib/prisma.js';
import { scopeCategoriesForRole } from '../../../middleware/auth.js';
import type { Role } from '../../../middleware/auth.js';
import { assertStatsScope } from '../../../lib/statsGuard.js';
import {
  buildCategoryGroupsByDepth,
  leafRowToStatRow,
  type CategoryLeafRowInput,
} from '../../../services/statisticsGrouping.js';
import { resolveCategoryIdsParam } from '../../../services/statisticsHelpers.js';
import { resolveLeafCategories } from '../../../services/statisticsPerformanceService.js';

export async function getStatisticsByCategoryLegacy(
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
          const free = rec.isPaid === false; // 미지정을 무료와 나눈다(2026-12-25 규칙 변경 — 새 구현과 함께 고쳤다)
          const isMale = gender === 'male';
          const isFemale = gender === 'female';
          if (paid && isMale) { b.uniquePaidMale.add(rec.clientId); b.totalPaidMale += 1; }
          else if (paid && isFemale) { b.uniquePaidFemale.add(rec.clientId); b.totalPaidFemale += 1; }
          else if (free && isMale) { b.uniqueFreeMale.add(rec.clientId); b.totalFreeMale += 1; }
          else if (free && isFemale) { b.uniqueFreeFemale.add(rec.clientId); b.totalFreeFemale += 1; }
          else if (isMale) { b.uniqueUnsetMale.add(rec.clientId); b.totalUnsetMale += 1; }
          else if (isFemale) { b.uniqueUnsetFemale.add(rec.clientId); b.totalUnsetFemale += 1; }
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
