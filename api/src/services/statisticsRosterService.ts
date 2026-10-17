/**
 * 사업별 참여자 명단.
 *
 * 사업 분류별 실적은 "몇 명"까지만 알려준다. 구청 보고나 사업 평가에는 **누가**
 * 참여했는지가 필요하고, 그걸 뽑으려고 실적 엑셀을 통째로 내려받아 손으로 추리고 있었다.
 *
 * 고른 사업(상위 노드면 그 아래 세부사업 전부)에서 기간 안에 실적이 있는 이용자를
 * 한 줄씩, 참여 횟수와 첫·마지막 참여일을 붙여 돌려준다.
 *
 * 이름이 남는 실적이 명단이 된다 — 개별(INDIVIDUAL)과 출석부(ATTENDANCE)다.
 * 단체(PARTNER)는 실인원에서 1곳을 1로 세므로, 단체마다 한 줄씩 따로 돌려준다(partnerRows).
 * 실인원과 명단 수가 맞지 않는다는 현장 의견(2026-10).
 * 집계·직원 실적은 사람이 특정되지 않으므로 명단에 들어갈 수 없고, 대신 몇 건이
 * 빠졌는지를 함께 돌려준다. 그 수를 숨기면 "명단 인원 < 실적 인원"이 설명되지 않는다.
 */
import { prisma } from '../lib/prisma.js';
import { scopeCategoriesForRole, type Role } from '../middleware/auth.js';
import { canSeeFullContact, maskPhone } from '../lib/mask.js';
import { assertStatsScope, MAX_STATS_RECORDS } from '../lib/statsGuard.js';
import { resolveLeafCategories } from './statisticsPerformanceService.js';
import { joinPartnerTypeNames } from '../lib/partnerTypes.js';

export interface CategoryRosterRow {
  clientId: string;
  clientNumber: string | null;
  name: string;
  gender: string | null;
  birthDate: string | null;
  /**
   * 연락처. 저장은 암호문이고 읽을 때 Prisma 확장이 풀어 준다(.agent/rules/pii-encryption.md).
   * 명단으로 참여자에게 연락하는 쓰임 때문에 넣었다 — 나가는 경로에 사유·감사 기록이 붙는다.
   */
  phone: string | null;
  /** 기간 마지막 날 기준 나이. 나이대별 실적과 같은 기준(refDate = to)이다. */
  age: number | null;
  /** 참여 건수 — 이 사람이 연인원에 보탠 수. */
  visits: number;
  firstDate: string;
  lastDate: string;
  /** 참여한 세부사업 이름들. 상위 사업을 골랐을 때 어디에 나왔는지 보인다. */
  categoryNames: string[];
}

/** 단체 한 곳 — 실인원 1, 연인원은 적힌 참여 인원의 합. */
export interface CategoryRosterPartnerRow {
  partnerId: string;
  name: string;
  partnerType: string | null;
  /** 참여 건수 */
  visits: number;
  /** 참여 인원 합 — 연인원에 보탠 수 */
  headCount: number;
  firstDate: string;
  lastDate: string;
  categoryNames: string[];
}

export interface CategoryRosterResult {
  rows: CategoryRosterRow[];
  /** 참여 단체 — 단체마다 한 줄, 이름순. */
  partnerRows: CategoryRosterPartnerRow[];
  /** 단체 실인원(1곳=1). */
  uniquePartners: number;
  /** 단체 연인원 — 참여 인원의 합. */
  partnerHeadCount: number;
  /** 실인원 — 같은 사람이 여러 번 와도 1이다. */
  uniqueClients: number;
  /** 연인원 — 이름이 남는 실적의 건수 합. */
  totalVisits: number;
  /** 사람이 특정되지 않아 명단에 못 들어간 실적(집계·직원) 건수. */
  unnamedRecords: number;
}

function ageAt(birthDate: Date | null, refDate: Date): number | null {
  if (!birthDate) return null;
  let age = refDate.getUTCFullYear() - birthDate.getUTCFullYear();
  const m = refDate.getUTCMonth() - birthDate.getUTCMonth();
  if (m < 0 || (m === 0 && refDate.getUTCDate() < birthDate.getUTCDate())) age--;
  return age < 0 ? null : age;
}

export async function getCategoryRoster(
  organizationId: string,
  role: Role,
  uid: string,
  teamId: string | null,
  categoryIds: string[],
  from: Date,
  to: Date,
): Promise<CategoryRosterResult> {
  const fiscalYear = from.getUTCFullYear();
  const scope = await scopeCategoriesForRole(organizationId, role, uid, fiscalYear, teamId);
  const leaves = await resolveLeafCategories(organizationId, fiscalYear, categoryIds, scope);
  if (leaves.length === 0) {
    return { rows: [], partnerRows: [], uniquePartners: 0, partnerHeadCount: 0, uniqueClients: 0, totalVisits: 0, unnamedRecords: 0 };
  }

  const leafIds = leaves.map((l) => l.id);
  const baseWhere = {
    organizationId,
    categoryId: { in: leafIds },
    date: { gte: from, lte: to },
  };
  await assertStatsScope(baseWhere);

  // 두 where 를 펼쳐 쓰는 이유: organizationId 격리는 정적 검사(orgIsolation.test.ts)가
  // 지키는데, 스프레드로 조립하면 그 검사가 조건을 따라갈 수 없다. 규칙을 기계가
  // 확인할 수 있게 조건마다 organizationId 를 그대로 적는다.
  const namedWhere = {
    organizationId,
    categoryId: { in: leafIds },
    date: { gte: from, lte: to },
    recordType: { in: ['INDIVIDUAL', 'ATTENDANCE'] },
    clientId: { not: null },
  };
  const partnerWhere = {
    organizationId,
    categoryId: { in: leafIds },
    date: { gte: from, lte: to },
    recordType: 'PARTNER',
    partnerId: { not: null },
  };
  const unnamedWhere = {
    organizationId,
    categoryId: { in: leafIds },
    date: { gte: from, lte: to },
    recordType: { in: ['AGGREGATE', 'STAFF'] },
  };

  const [records, partnerRecords, unnamed] = await Promise.all([
    prisma.performanceRecord.findMany({
      where: namedWhere as never,
      select: {
        date: true,
        clientId: true,
        categoryId: true,
        client: {
          select: {
            id: true,
            clientNumber: true,
            name: true,
            profile: { select: { gender: true, birthDate: true, phone: true } },
          },
        },
      },
      orderBy: { date: 'asc' },
      take: MAX_STATS_RECORDS,
    }),
    prisma.performanceRecord.findMany({
      where: partnerWhere as never,
      select: {
        date: true,
        categoryId: true,
        headCount: true,
        partner: { select: { id: true, name: true, types: { select: { partnerType: { select: { name: true } } } } } },
      },
      orderBy: { date: 'asc' },
      take: MAX_STATS_RECORDS,
    }),
    prisma.performanceRecord.count({ where: unnamedWhere as never }),
  ]);

  const leafNames = new Map(leaves.map((l) => [l.id, l.name]));
  const refDate = to;

  type Acc = Omit<CategoryRosterRow, 'categoryNames'> & { categories: Set<string> };
  const byClient = new Map<string, Acc>();

  for (const rec of records) {
    const c = rec.client;
    if (!c) continue;
    const day = rec.date.toISOString().slice(0, 10);
    const found = byClient.get(c.id);
    if (found) {
      found.visits += 1;
      // 날짜 오름차순으로 받으므로 마지막에 본 날이 가장 늦다.
      found.lastDate = day;
      found.categories.add(leafNames.get(rec.categoryId) ?? '');
      continue;
    }
    byClient.set(c.id, {
      clientId: c.id,
      clientNumber: c.clientNumber,
      name: c.name,
      gender: c.profile?.gender ?? null,
      birthDate: c.profile?.birthDate ? c.profile.birthDate.toISOString().slice(0, 10) : null,
      // 사업 참여자 명단은 여러 명의 연락처가 한꺼번에 나간다 — 관리자가 아니면 가린다(lib/mask.ts).
      phone: canSeeFullContact(role) ? c.profile?.phone ?? null : maskPhone(c.profile?.phone ?? null),
      age: ageAt(c.profile?.birthDate ?? null, refDate),
      visits: 1,
      firstDate: day,
      lastDate: day,
      categories: new Set([leafNames.get(rec.categoryId) ?? '']),
    });
  }

  const rows: CategoryRosterRow[] = Array.from(byClient.values())
    .map(({ categories, ...rest }) => ({
      ...rest,
      categoryNames: Array.from(categories).filter(Boolean).sort((a, b) => a.localeCompare(b, 'ko')),
    }))
    // 명단이므로 가나다순. 참여 횟수 정렬은 화면에서 바꿔 본다.
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'));

  // 단체 — 단체마다 한 줄. 날짜 오름차순으로 받으므로 마지막에 본 날이 가장 늦다.
  type PartnerAcc = Omit<CategoryRosterPartnerRow, 'categoryNames'> & { categories: Set<string> };
  const byPartner = new Map<string, PartnerAcc>();
  for (const rec of partnerRecords) {
    const p = rec.partner;
    if (!p) continue;
    const day = rec.date.toISOString().slice(0, 10);
    const head = rec.headCount ?? 0;
    const found = byPartner.get(p.id);
    if (found) {
      found.visits += 1;
      found.headCount += head;
      found.lastDate = day;
      found.categories.add(leafNames.get(rec.categoryId) ?? '');
      continue;
    }
    byPartner.set(p.id, {
      partnerId: p.id,
      name: p.name,
      // 유형이 여러 개면 한 칸에 "상가(공항동) · 후원처"로 적는다(화면·엑셀이 문자열 한 칸을 쓴다).
      partnerType: joinPartnerTypeNames(p.types),
      visits: 1,
      headCount: head,
      firstDate: day,
      lastDate: day,
      categories: new Set([leafNames.get(rec.categoryId) ?? '']),
    });
  }
  const partnerRows: CategoryRosterPartnerRow[] = Array.from(byPartner.values())
    .map(({ categories, ...rest }) => ({
      ...rest,
      categoryNames: Array.from(categories).filter(Boolean).sort((a, b) => a.localeCompare(b, 'ko')),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'));

  return {
    rows,
    partnerRows,
    uniquePartners: partnerRows.length,
    partnerHeadCount: partnerRows.reduce((sum, p) => sum + p.headCount, 0),
    uniqueClients: rows.length,
    totalVisits: rows.reduce((sum, r) => sum + r.visits, 0),
    unnamedRecords: unnamed,
  };
}
