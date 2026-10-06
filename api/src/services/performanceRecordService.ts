import { recordPerformanceChange, diffPerformanceFields } from './performanceChangeLogService.js';
import { prisma } from '../lib/prisma.js';
import { canEditRecord, scopeCategoriesForRole, checkCategoryAccess, isCategoryScopedRole } from '../middleware/auth.js';
import type { Role } from '../middleware/auth.js';
import { fiscalYearOf } from '../lib/fiscalYear.js';
import { compactSearchTerm, findSpacelessNameMatches } from '../lib/spacelessSearch.js';
import { assertBulkRowLimit } from '../lib/bulkLimits.js';
import { resolveLeafCategories } from './statisticsPerformanceService.js';
import {
  bulkCreateAggregate,
  bulkCreateIndividual,
  bulkCreatePartner,
  type BulkContext,
} from './performanceBulkService.js';

type CategoryAccessFields = {
  assignedUserIds?: string[];
  assignedTeamIds?: string[];
  instructorUserIds?: string[];
};

function canAccessScopedCategory(
  category: CategoryAccessFields,
  role: Role,
  uid: string,
  teamId: string | null,
): boolean {
  if (!isCategoryScopedRole(role)) return true;

  const assignedUserIds = category.assignedUserIds ?? [];
  const assignedTeamIds = category.assignedTeamIds ?? [];
  const instructorUserIds = category.instructorUserIds ?? [];

  const isPersonalAssignee = assignedUserIds.includes(uid);
  const isInstructor = instructorUserIds.includes(uid);
  const isTeamAssignee = teamId ? assignedTeamIds.includes(teamId) : false;
  const isUnassigned =
    assignedUserIds.length === 0 &&
    assignedTeamIds.length === 0 &&
    instructorUserIds.length === 0;

  return isPersonalAssignee || isInstructor || isTeamAssignee || isUnassigned;
}

function buildScopedCategoryFilter(
  scope: Record<string, unknown>,
  categoryId?: string,
  leafIds?: string[],
): Record<string, unknown> {
  const filters: Record<string, unknown>[] = [];
  if (scope.id) {
    filters.push({ categoryId: scope.id as { in: string[] } });
  }
  if (categoryId) {
    filters.push({ categoryId });
  }
  if (leafIds) {
    filters.push({ categoryId: { in: leafIds } });
  }
  if (filters.length === 0) return {};
  if (filters.length === 1) return filters[0]!;
  return { AND: filters };
}

/**
 * 목록 검색어를 DB 조건으로 바꾼다.
 *
 * 목록은 1000건에서 잘린다. 화면이 받아 온 배열 안에서만 검색하면 그 상한 밖에 있는
 * 실적은 아예 찾을 수 없다 — 같은 사람 실적 2건 중 1건만 나오는 일이 실제로 있었다.
 * 이름(이용자·단체·직원)·사업명·메모를 DB에서 찾는다.
 *
 * 이름은 띄어쓰기와 상관없이 찾는다("1인가구커뮤니티" ↔ "1인가구 커뮤니티") —
 * 공백을 지운 이름으로 id를 먼저 찾는다(lib/spacelessSearch.ts). 메모는 자유 문장이라
 * 같은 방식으로 실적 id를 모으면 상한이 없어서, 검색어 그대로와 공백을 지운 검색어
 * 둘 중 하나를 포함하면 걸리게 한다.
 */
async function buildSearchFilter(organizationId: string, search?: string): Promise<Record<string, unknown>> {
  const q = search?.trim();
  const compact = compactSearchTerm(q);
  if (!q || !compact) return {};
  const m = await findSpacelessNameMatches(organizationId, compact);
  const noteLikes = Array.from(new Set([q, compact])).map((v) => ({
    note: { contains: v, mode: 'insensitive' as const },
  }));
  return {
    OR: [
      ...(m.clientIds.length ? [{ clientId: { in: m.clientIds } }] : []),
      ...(m.partnerIds.length ? [{ partnerId: { in: m.partnerIds } }] : []),
      ...(m.userIds.length ? [{ participantUserId: { in: m.userIds } }] : []),
      ...(m.categoryIds.length ? [{ categoryId: { in: m.categoryIds } }] : []),
      ...noteLikes,
    ],
  };
}

export async function assertValidCategory(
  organizationId: string,
  role: Role,
  uid: string,
  teamId: string | null,
  categoryId: string,
  recordType: string,
  dateStr?: string,
) {
  void recordType;
  const category = await prisma.category.findFirst({ where: { id: categoryId, organizationId } });
  if (!category || category.organizationId !== organizationId) {
    throw Object.assign(new Error('사업을 찾을 수 없습니다.'), { status: 404 });
  }
  if (!category.isLeaf) {
    throw Object.assign(new Error('실적은 사업 단위(leaf)에만 입력할 수 있습니다.'), { status: 400 });
  }
  if (!canAccessScopedCategory(category, role, uid, teamId)) {
    throw Object.assign(new Error('담당 사업이 아닙니다.'), { status: 403 });
  }
  if (dateStr) {
    const fy = fiscalYearOf(new Date(dateStr + 'T00:00:00Z'));
    if (category.fiscalYear !== fy) {
      throw Object.assign(
        new Error(`이 사업은 ${category.fiscalYear}년도 트리에 속해 있어 ${fy}년도 일자(${dateStr})로는 입력할 수 없습니다.`),
        { status: 400 }
      );
    }
  }
  return category;
}

export async function getPerformanceRecordsList(
  organizationId: string,
  role: Role,
  uid: string,
  teamId: string | null,
  query: { categoryId?: string; clientId?: string; recordType?: string; from?: string; to?: string; mode?: string; limit?: string; offset?: string; search?: string },
  /** 내보내기 전용 — 목록 화면은 기본값(최신순·1000건)을 쓴다. */
  opts: { leafIds?: string[]; sort?: 'asc' | 'desc'; maxTake?: number } = {},
) {
  const { categoryId, clientId, recordType, from, to, mode, limit, offset, search } = query;
  const maxTake = opts.maxTake ?? 1000;

  const scope = await scopeCategoriesForRole(organizationId, role, uid, undefined, teamId);
  const scopedCategoryFilter = buildScopedCategoryFilter(scope, categoryId, opts.leafIds);

  const takeVal = limit ? Math.min(Number(limit), maxTake) : maxTake;
  const skipVal = offset ? Number(offset) : undefined;

  const queryOptions: Record<string, unknown> = {
    where: {
      organizationId,
      ...scopedCategoryFilter,
      ...(recordType && { recordType: recordType as never }),
      // 한 이용자만 보는 화면(통계의 이용자별 서비스 현황)이 그 사람 것만 내보낼 때 쓴다.
      ...(clientId && { clientId }),
      ...(from && to && { date: { gte: new Date(from), lte: new Date(to) } }),
      ...(await buildSearchFilter(organizationId, search)),
    },
    orderBy: [{ date: opts.sort ?? 'desc' }, { session: 'asc' }],
    take: takeVal,
    skip: skipVal,
  };

  if (mode === 'light') {
    queryOptions.select = {
      id: true,
      categoryId: true,
      date: true,
      session: true,
      recordType: true,
      clientId: true,
      participantUserId: true,
      partnerId: true,
      headCount: true,
      freeMaleCount: true,
      freeFemaleCount: true,
      paidMaleCount: true,
      paidFemaleCount: true,
      isPaid: true,
      note: true,
      client: {
        select: {
          id: true,
          clientNumber: true,
          name: true,
        },
      },
      category: {
        select: {
          id: true,
          name: true,
        },
      },
    };
  } else {
    queryOptions.include = {
      client: {
        select: {
          id: true,
          clientNumber: true,
          name: true,
          profile: { select: { gender: true, birthDate: true } },
        },
      },
      partner: { select: { id: true, name: true } },
      participant: { select: { id: true, name: true } },
      category: { select: { id: true, name: true, path: true } },
      createdBy: { select: { id: true, name: true } },
    };
  }

  return await prisma.performanceRecord.findMany(queryOptions as never);
}

/** 내보내기 한 번에 담는 상한. 목록 화면(1000건)과 달리 한 해치를 통째로 받을 수 있게 둔다. */
export const EXPORT_MAX_ROWS = 50_000;

/**
 * 실적 엑셀 내보내기용 조회.
 *
 * 목록 화면과 세 가지가 다르다.
 *   ① 오래된 날짜부터 — 1월부터 월 순서대로 본다
 *   ② 1000건 상한 없이 EXPORT_MAX_ROWS까지 — 최신 1000건에서 잘려 앞쪽 달이 빠졌다
 *   ③ categoryIds(분류 id 여럿)를 받아 그 아래 세부사업으로 좁힌다 — 통계에서 고른 부서
 */
export async function getPerformanceRecordsForExport(
  organizationId: string,
  role: Role,
  uid: string,
  teamId: string | null,
  query: { from: string; to: string; clientId?: string; categoryId?: string; recordType?: string; categoryIds?: string[] },
) {
  const { categoryIds, ...rest } = query;
  let leafIds: string[] | undefined;
  if (categoryIds && categoryIds.length > 0) {
    // 분류 id는 하위 세부사업으로 펼친다. 담당 범위는 목록 조회가 따로 건다.
    const leaves = await resolveLeafCategories(organizationId, fiscalYearOf(new Date(`${query.from}T00:00:00Z`)), categoryIds, {});
    leafIds = leaves.map((l) => l.id);
  }
  return getPerformanceRecordsList(organizationId, role, uid, teamId, rest, {
    leafIds,
    sort: 'asc',
    maxTake: EXPORT_MAX_ROWS,
  });
}

const RECORD_TYPE_KEYS = ['INDIVIDUAL', 'ATTENDANCE', 'AGGREGATE', 'PARTNER', 'STAFF'] as const;

/**
 * 유형별 건수. 목록과 **같은 조건**으로 세되 상한을 두지 않는다.
 *
 * 화면의 유형 탭 뱃지가 받아 온 배열을 세고 있었다. 목록이 1000건에서 잘리므로
 * '전체'에서는 1000이 찍히고, 유형 탭을 누르면 그 유형만 다시 받아 와 같은 뱃지가
 * 250으로 바뀌었다 — 어느 쪽도 실제 건수가 아니었다.
 */
export async function getPerformanceRecordCounts(
  organizationId: string,
  role: Role,
  uid: string,
  teamId: string | null,
  query: { categoryId?: string; clientId?: string; from?: string; to?: string; search?: string },
) {
  const scope = await scopeCategoriesForRole(organizationId, role, uid, undefined, teamId);
  const scopedCategoryFilter = buildScopedCategoryFilter(scope, query.categoryId);

  const where = {
    organizationId,
    ...scopedCategoryFilter,
    ...(query.clientId && { clientId: query.clientId }),
    ...(query.from && query.to && { date: { gte: new Date(query.from), lte: new Date(query.to) } }),
    ...(await buildSearchFilter(organizationId, query.search)),
  };

  const rows = (await prisma.performanceRecord.groupBy({
    by: ['recordType'],
    where: where as never,
    _count: { _all: true },
  })) as unknown as Array<{ recordType: string; _count: { _all: number } }>;

  const byType: Record<string, number> = Object.fromEntries(RECORD_TYPE_KEYS.map((k) => [k, 0]));
  let total = 0;
  for (const row of rows) {
    const n = row._count._all;
    byType[row.recordType] = n;
    total += n;
  }
  return { total, byType };
}

export interface PerformanceRecordInput {
  categoryId: string;
  date: string;
  session: number;
  recordType: "INDIVIDUAL" | "ATTENDANCE" | "AGGREGATE" | "PARTNER" | "STAFF";
  clientId?: string | null;
  participantUserId?: string | null;
  partnerId?: string | null;
  headCount?: number | null;
  freeMaleCount?: number | null;
  freeFemaleCount?: number | null;
  paidMaleCount?: number | null;
  paidFemaleCount?: number | null;
  extraValues?: Record<string, string | number | null> | null;
  isPaid?: boolean | null;
  note?: string | null;
}

/**
 * 실적이 참조하는 엔티티(이용자·단체·직원)가 요청 기관 소속인지 검증한다.
 *
 * PerformanceRecord의 clientId/partnerId/participantUserId FK는 organizationId로 스코프되지 않아
 * 타 기관 ID도 DB 제약을 통과한다. 검증 없이 저장하면 이후 조회/CSV에서 타 기관 이용자 PII가
 * 복호화되어 노출될 수 있으므로, 저장 전 반드시 같은 기관 소속임을 확인한다. (organizationId 격리)
 */
async function assertSameOrgReferences(
  organizationId: string,
  refs: { clientId?: string | null; partnerId?: string | null; participantUserId?: string | null },
): Promise<void> {
  if (refs.clientId) {
    const client = await prisma.client.findFirst({
      where: { id: refs.clientId, organizationId },
      select: { id: true },
    });
    if (!client) throw Object.assign(new Error('이용자를 찾을 수 없습니다.'), { status: 404 });
  }
  if (refs.partnerId) {
    const partner = await prisma.partnerOrganization.findFirst({
      where: { id: refs.partnerId, organizationId },
      select: { id: true },
    });
    if (!partner) throw Object.assign(new Error('단체를 찾을 수 없습니다.'), { status: 404 });
  }
  if (refs.participantUserId) {
    const user = await prisma.user.findFirst({
      where: { id: refs.participantUserId, organizationId },
      select: { id: true },
    });
    if (!user) throw Object.assign(new Error('직원을 찾을 수 없습니다.'), { status: 404 });
  }
}

export async function createPerformanceRecordSingle(
  organizationId: string,
  role: Role,
  uid: string,
  teamId: string | null,
  body: PerformanceRecordInput
) {
  const recordType = body.recordType;
  if (!recordType) {
    throw Object.assign(new Error('recordType이 필요합니다.'), { status: 400 });
  }

  await assertValidCategory(organizationId, role, uid, teamId, body.categoryId, recordType, body.date);

  if (recordType === 'ATTENDANCE') {
    const enrolled = await prisma.programEnrollment.findUnique({
      where: { categoryId_clientId: { categoryId: body.categoryId, clientId: body.clientId! } },
    });
    if (!enrolled) {
      throw Object.assign(new Error('명단에 등록되지 않은 이용자입니다.'), { status: 400 });
    }
  }

  // 참조 엔티티(이용자·단체·직원)가 요청 기관 소속인지 검증 (organizationId 격리)
  await assertSameOrgReferences(organizationId, {
    clientId: body.clientId,
    partnerId: body.partnerId,
    participantUserId: body.participantUserId,
  });

  try {
    return await prisma.performanceRecord.create({
      data: {
        organizationId,
        categoryId: body.categoryId!,
        date: new Date(body.date!),
        session: body.session!,
        recordType: body.recordType! as "INDIVIDUAL" | "ATTENDANCE" | "AGGREGATE" | "PARTNER" | "STAFF",
        clientId: body.clientId ?? null,
        participantUserId: body.participantUserId ?? null,
        partnerId: body.partnerId ?? null,
        headCount: body.headCount ?? null,
        freeMaleCount: body.freeMaleCount ?? null,
        freeFemaleCount: body.freeFemaleCount ?? null,
        paidMaleCount: body.paidMaleCount ?? null,
        paidFemaleCount: body.paidFemaleCount ?? null,
        extraValues: (body.extraValues as never) ?? null,
        isPaid: body.isPaid ?? null,
        note: body.note ?? null,
        createdById: uid,
      },
    });
  } catch (err: unknown) {
    const error = err as { code?: string };
    if (error && typeof error === 'object' && error.code === 'P2002') {
      const map: Record<string, string> = {
        INDIVIDUAL: '같은 이용자가 이미 등록되어 있습니다.',
        ATTENDANCE: '같은 이용자가 이미 등록되어 있습니다.',
        PARTNER: '같은 단체가 이미 등록되어 있습니다.',
        STAFF: '같은 직원이 이미 등록되어 있습니다.',
      };
      throw Object.assign(new Error(map[recordType] ?? '중복된 실적입니다.'), { status: 409 });
    }
    throw err;
  }
}

export async function createBulkAttendance(
  organizationId: string,
  role: Role,
  uid: string,
  teamId: string | null,
  body: { categoryId: string; recordType: string; date: string; session: number; entries: Record<string, unknown>[] }
) {
  assertBulkRowLimit(body.entries.length, '출석');
  await assertValidCategory(organizationId, role, uid, teamId, body.categoryId, body.recordType, body.date);

  let validEntries = body.entries;
  if (body.recordType === 'ATTENDANCE') {
    const enrolled = await prisma.programEnrollment.findMany({
      where: { categoryId: body.categoryId },
      select: { clientId: true },
    });
    const enrolledSet = new Set(enrolled.map((e) => e.clientId));
    validEntries = body.entries.filter((e) => e.clientId && enrolledSet.has(e.clientId as string));
  } else if (body.recordType === 'STAFF') {
    // 참여 직원이 요청 기관 소속인지 일괄 검증 — 타 기관 직원 ID는 스킵 (organizationId 격리)
    const ids = body.entries
      .map((e) => e.participantUserId)
      .filter((id): id is string => typeof id === 'string');
    const validUsers = await prisma.user.findMany({
      where: { id: { in: ids }, organizationId },
      select: { id: true },
    });
    const validSet = new Set(validUsers.map((u) => u.id));
    validEntries = body.entries.filter(
      (e) => typeof e.participantUserId === 'string' && validSet.has(e.participantUserId),
    );
  }

  const records = validEntries.map((e) => ({
    organizationId,
    categoryId: body.categoryId,
    date: new Date(body.date),
    session: body.session,
    recordType: body.recordType as "ATTENDANCE" | "STAFF",
    clientId: body.recordType === 'ATTENDANCE' ? (e.clientId as string)! : null,
    participantUserId: body.recordType === 'STAFF' ? (e.participantUserId as string)! : null,
    isPaid: (e.isPaid as boolean | null) ?? null,
    note: (e.note as string | null | undefined) || null,
    createdById: uid,
  }));

  const result = await prisma.performanceRecord.createMany({
    data: records,
    skipDuplicates: true,
  });

  return {
    added: result.count,
    requested: body.entries.length,
    skipped: body.entries.length - validEntries.length,
  };
}

/** Prisma의 Date(@db.Date) 값을 'YYYY-MM-DD' 문자열로 되돌린다. */
function toDateStr(value: unknown): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

export async function updatePerformanceRecord(
  organizationId: string,
  role: Role,
  uid: string,
  teamId: string | null,
  id: string,
  data: Partial<PerformanceRecordInput>
) {
  const existing = await prisma.performanceRecord.findFirst({ where: { id } });
  if (!existing || existing.organizationId !== organizationId) {
    throw Object.assign(new Error('실적을 찾을 수 없습니다.'), { status: 404 });
  }

  if (isCategoryScopedRole(role)) {
    try {
      await checkCategoryAccess(existing.categoryId, organizationId, role, uid, teamId);
    } catch {
      throw Object.assign(new Error('담당 사업의 실적만 수정할 수 있습니다.'), { status: 403 });
    }
  }

  const rMock = { role, uid, teamId };
  if (!canEditRecord(existing, rMock as unknown as Parameters<typeof canEditRecord>[1])) {
    throw Object.assign(new Error('본인이 작성한 실적만 수정할 수 있습니다.'), { status: 403 });
  }

  // 날짜·사업을 바꾸는 수정은 등록과 같은 검증을 다시 통과해야 한다.
  // (사업 단위(leaf) 여부 · 담당 범위 · 회계연도 일치 — 안 보면 다른 연도 트리로 옮겨진다)
  if (data.categoryId !== undefined || data.date !== undefined) {
    const nextCategoryId = data.categoryId ?? existing.categoryId;
    const nextDate = data.date ?? toDateStr(existing.date);

    await assertValidCategory(
      organizationId,
      role,
      uid,
      teamId,
      nextCategoryId,
      existing.recordType,
      nextDate,
    );

    // 출석 실적을 다른 사업으로 옮기면 그 사업 명단에 있는 이용자여야 한다.
    if (
      existing.recordType === 'ATTENDANCE' &&
      nextCategoryId !== existing.categoryId &&
      existing.clientId
    ) {
      const enrolled = await prisma.programEnrollment.findUnique({
        where: { categoryId_clientId: { categoryId: nextCategoryId, clientId: existing.clientId } },
      });
      if (!enrolled) {
        throw Object.assign(new Error('명단에 등록되지 않은 이용자입니다.'), { status: 400 });
      }
    }
  }

  const { date, ...rest } = data;
  const updateData: Record<string, unknown> = { ...rest };
  if (date) updateData.date = new Date(date);

  let updated;
  try {
    updated = await prisma.performanceRecord.update({
      where: { id },
      data: updateData as never,
      include: {
        client: {
          select: {
            id: true,
            clientNumber: true,
            name: true,
            profile: { select: { gender: true, birthDate: true } },
          },
        },
        partner: { select: { id: true, name: true } },
        participant: { select: { id: true, name: true } },
        category: { select: { id: true, name: true, path: true } },
        createdBy: { select: { id: true, name: true } },
      },
    } as never);
  } catch (err: unknown) {
    const error = err as { code?: string };
    // 날짜·회차·사업을 옮기면 (대상, 사업, 날짜, 회차) 유니크 인덱스에 부딪힐 수 있다.
    if (error && typeof error === 'object' && error.code === 'P2002') {
      throw Object.assign(
        new Error('같은 사업·날짜·회차에 이미 등록된 실적이 있습니다.'),
        { status: 409 },
      );
    }
    throw err;
  }

  // 수정 이력 — 무엇이 무엇으로 바뀌었는지. 스냅샷은 수정 전 모습이다(어떤 실적을 고쳤나).
  const changes = diffPerformanceFields(existing as unknown as Record<string, unknown>, data as Record<string, unknown>);
  if (Object.keys(changes).length > 0) {
    await recordPerformanceChange({
      organizationId,
      action: 'UPDATE',
      source: 'single',
      actorUid: uid,
      record: existing,
      changes,
    });
  }

  return updated;
}

export async function deletePerformanceRecord(
  organizationId: string,
  role: Role,
  uid: string,
  teamId: string | null,
  id: string
) {
  const existing = await prisma.performanceRecord.findFirst({ where: { id } });
  if (!existing || existing.organizationId !== organizationId) {
    throw Object.assign(new Error('실적을 찾을 수 없습니다.'), { status: 404 });
  }

  if (isCategoryScopedRole(role)) {
    try {
      await checkCategoryAccess(existing.categoryId, organizationId, role, uid, teamId);
    } catch {
      throw Object.assign(new Error('담당 사업의 실적만 삭제할 수 있습니다.'), { status: 403 });
    }
  }

  const rMock = { role, uid, teamId };
  if (!canEditRecord(existing, rMock as unknown as Parameters<typeof canEditRecord>[1])) {
    throw Object.assign(new Error('본인이 작성한 실적만 삭제할 수 있습니다.'), { status: 403 });
  }

  // 하드 삭제 대신 soft delete — 감사·복구 목적. 확장이 모든 조회에서 자동 제외한다.
  await prisma.performanceRecord.update({ where: { id }, data: { deletedAt: new Date() } });

  await recordPerformanceChange({
    organizationId,
    action: 'DELETE',
    source: 'single',
    actorUid: uid,
    record: existing,
  });
}

export interface BulkDeleteResult {
  /** 실제로 삭제(soft delete)된 건수 */
  deleted: number;
  /** 요청에 담긴 건수(중복 id 제거 후) */
  requested: number;
  /** 삭제하지 못한 건 — 화면에서 "N건은 권한이 없어 건너뛰었습니다"로 알려준다 */
  skipped: Array<{ id: string; reason: string }>;
}

/**
 * 여러 실적을 한 번에 삭제한다.
 *
 * 단건 삭제와 같은 권한 규칙을 건마다 적용하되, 한 건이라도 막히면 전체를 되돌리는 대신
 * 되는 것만 지우고 못 지운 건을 이유와 함께 돌려준다. 실수 입력을 되돌리는 화면이라
 * "379건 중 한 건 때문에 아무것도 안 지워짐"이 더 나쁜 결과다.
 */
export async function bulkDeletePerformanceRecords(
  organizationId: string,
  role: Role,
  uid: string,
  teamId: string | null,
  ids: string[],
): Promise<BulkDeleteResult> {
  const uniqueIds = [...new Set(ids)];

  const records = await prisma.performanceRecord.findMany({
    where: { id: { in: uniqueIds }, organizationId },
    select: { id: true, categoryId: true, createdById: true },
  });

  const skipped: Array<{ id: string; reason: string }> = [];
  const foundIds = new Set(records.map((r) => r.id));
  for (const id of uniqueIds) {
    // 타 기관 실적·이미 삭제된 실적은 여기서 걸러진다(soft delete 확장이 조회에서 제외).
    if (!foundIds.has(id)) skipped.push({ id, reason: '실적을 찾을 수 없습니다.' });
  }

  // 담당 사업 판정은 사업 단위로 한 번만 한다 — 실적 수만큼 조회하면 N+1이 된다.
  const categoryIds = [...new Set(records.map((r) => r.categoryId))];
  const allowedCategoryIds = new Set<string>();
  if (isCategoryScopedRole(role) && categoryIds.length > 0) {
    const categories = await prisma.category.findMany({
      where: { id: { in: categoryIds }, organizationId },
      select: {
        id: true,
        assignedUserIds: true,
        assignedTeamIds: true,
        instructorUserIds: true,
      },
    });
    for (const c of categories) {
      if (canAccessScopedCategory(c, role, uid, teamId)) allowedCategoryIds.add(c.id);
    }
  } else {
    for (const id of categoryIds) allowedCategoryIds.add(id);
  }

  const rMock = { role, uid, teamId };
  const deletableIds: string[] = [];
  for (const rec of records) {
    if (!allowedCategoryIds.has(rec.categoryId)) {
      skipped.push({ id: rec.id, reason: '담당 사업의 실적만 삭제할 수 있습니다.' });
      continue;
    }
    if (!canEditRecord(rec, rMock as unknown as Parameters<typeof canEditRecord>[1])) {
      skipped.push({ id: rec.id, reason: '본인이 작성한 실적만 삭제할 수 있습니다.' });
      continue;
    }
    deletableIds.push(rec.id);
  }

  let deleted = 0;
  if (deletableIds.length > 0) {
    // 단건 삭제와 같은 soft delete. organizationId를 다시 걸어 타 기관 유출 경로를 남기지 않는다.
    const result = await prisma.performanceRecord.updateMany({
      where: { id: { in: deletableIds }, organizationId, deletedAt: null },
      data: { deletedAt: new Date() },
    });
    deleted = result.count;
  }

  return { deleted, requested: uniqueIds.length, skipped };
}

export interface BulkUpdatePatch {
  /** YYYY-MM-DD */
  date?: string;
  session?: number;
  isPaid?: boolean | null;
  note?: string | null;
}

export interface BulkUpdateResult {
  /** 실제로 값이 바뀐 건수 */
  updated: number;
  /** 요청에 담긴 건수(중복 id 제거 후) */
  requested: number;
  /** 바꾸지 못한 건 — 화면에서 "N건은 ~해서 건너뛰었습니다"로 알려준다 */
  skipped: Array<{ id: string; reason: string }>;
}

type BulkUpdateRow = {
  id: string;
  categoryId: string;
  createdById: string;
  recordType: string;
  date: Date | string;
  session: number;
  clientId: string | null;
  partnerId: string | null;
  participantUserId: string | null;
};

/** 유료/무료를 쓰는 유형. 집계·직원 실적에는 없는 개념이다. */
function usesIsPaid(recordType: string): boolean {
  return recordType === 'INDIVIDUAL' || recordType === 'ATTENDANCE' || recordType === 'PARTNER';
}

/**
 * 부분 UNIQUE 인덱스가 보는 "대상" 키. null이면 중복 검사 대상이 아니다.
 *
 * 인덱스는 유형별로 세 개다(20260822000000_perf_unique_exclude_soft_deleted).
 * INDIVIDUAL·ATTENDANCE는 **하나의** 인덱스를 공유하므로 접두사도 같아야 한다.
 * AGGREGATE는 대상이 없어 인덱스가 없다 — 같은 사업·날짜·회차에 여러 건이 정상이다.
 */
function uniqueSubjectOf(
  rec: Pick<BulkUpdateRow, 'recordType' | 'clientId' | 'partnerId' | 'participantUserId'>,
): string | null {
  if (rec.recordType === 'INDIVIDUAL' || rec.recordType === 'ATTENDANCE') {
    return rec.clientId ? `C:${rec.clientId}` : null;
  }
  if (rec.recordType === 'PARTNER') return rec.partnerId ? `P:${rec.partnerId}` : null;
  if (rec.recordType === 'STAFF') return rec.participantUserId ? `S:${rec.participantUserId}` : null;
  return null;
}

function uniqueKeyOf(subject: string, categoryId: string, date: string, session: number): string {
  return `${subject}|${categoryId}|${date}|${session}`;
}

/**
 * 여러 실적의 날짜·회차·유료무료·메모를 한 번에 고친다.
 *
 * 출석부 일괄 등록으로 50명을 넣은 뒤 회차나 날짜를 잘못 골랐다는 것을 알면, 단건 수정만
 * 있는 화면에서는 50번을 눌러야 했다(2026-09-11 현장 제보). 되돌리는 비용이 입력 비용보다
 * 훨씬 큰 상태였다.
 *
 * 권한은 건마다 단건 수정과 같은 규칙을 적용하되, 한 건이라도 막히면 전체를 되돌리는 대신
 * 되는 것만 고치고 못 고친 건을 이유와 함께 돌려준다(일괄 삭제와 같은 판단).
 *
 * 대상(이용자·단체·직원)·유형·사업은 바꾸지 않는다 — 그건 다른 실적이므로 단건 수정이나
 * 삭제 후 재등록 쪽이 이력이 정확하다.
 */
export async function bulkUpdatePerformanceRecords(
  organizationId: string,
  role: Role,
  uid: string,
  teamId: string | null,
  ids: string[],
  patch: BulkUpdatePatch,
): Promise<BulkUpdateResult> {
  const uniqueIds = [...new Set(ids)];

  const records = (await prisma.performanceRecord.findMany({
    where: { id: { in: uniqueIds }, organizationId },
    select: {
      id: true,
      categoryId: true,
      createdById: true,
      recordType: true,
      date: true,
      session: true,
      clientId: true,
      partnerId: true,
      participantUserId: true,
    },
  })) as unknown as BulkUpdateRow[];

  const skipped: Array<{ id: string; reason: string }> = [];
  const foundIds = new Set(records.map((r) => r.id));
  for (const id of uniqueIds) {
    // 타 기관 실적·이미 삭제된 실적은 여기서 걸러진다(soft delete 확장이 조회에서 제외).
    if (!foundIds.has(id)) skipped.push({ id, reason: '실적을 찾을 수 없습니다.' });
  }

  // 담당 사업 판정과 회계연도 확인은 사업 단위로 한 번만 한다 — 실적 수만큼 조회하면 N+1이 된다.
  // 날짜를 옮길 때는 관리자도 사업의 회계연도를 봐야 하므로 그때도 조회한다.
  const categoryIds = [...new Set(records.map((r) => r.categoryId))];
  const needCategories =
    categoryIds.length > 0 && (isCategoryScopedRole(role) || patch.date !== undefined);
  const categories = needCategories
    ? await prisma.category.findMany({
        where: { id: { in: categoryIds }, organizationId },
        select: {
          id: true,
          fiscalYear: true,
          assignedUserIds: true,
          assignedTeamIds: true,
          instructorUserIds: true,
        },
      })
    : [];

  const allowedCategoryIds = new Set<string>();
  if (isCategoryScopedRole(role) && categoryIds.length > 0) {
    for (const c of categories) {
      if (canAccessScopedCategory(c, role, uid, teamId)) allowedCategoryIds.add(c.id);
    }
  } else {
    for (const id of categoryIds) allowedCategoryIds.add(id);
  }

  // 날짜를 바꾸는 수정은 등록과 같은 회계연도 규칙을 다시 통과해야 한다 —
  // 안 보면 2026년도 사업에 2025년도 일자가 들어간다.
  const targetFiscalYear = patch.date ? fiscalYearOf(new Date(patch.date + 'T00:00:00Z')) : null;
  const fiscalYearById = new Map(categories.map((c) => [c.id, c.fiscalYear]));

  const rMock = { role, uid, teamId };
  const candidates: BulkUpdateRow[] = [];
  for (const rec of records) {
    if (!allowedCategoryIds.has(rec.categoryId)) {
      skipped.push({ id: rec.id, reason: '담당 사업의 실적만 수정할 수 있습니다.' });
      continue;
    }
    if (!canEditRecord(rec, rMock as unknown as Parameters<typeof canEditRecord>[1])) {
      skipped.push({ id: rec.id, reason: '본인이 작성한 실적만 수정할 수 있습니다.' });
      continue;
    }
    if (targetFiscalYear !== null) {
      const fy = fiscalYearById.get(rec.categoryId);
      if (fy !== undefined && fy !== targetFiscalYear) {
        skipped.push({
          id: rec.id,
          reason: `이 사업은 ${fy}년도 트리에 속해 ${patch.date}로 옮길 수 없습니다.`,
        });
        continue;
      }
    }
    candidates.push(rec);
  }

  // 날짜·회차가 바뀌면 (대상, 사업, 날짜, 회차) 유니크 인덱스에 부딪힐 수 있다.
  // 미리 걸러 내지 않으면 updateMany 한 방이 P2002로 전부 실패한다 —
  // "50건 중 30건이 이미 2회차에 있어서 아무것도 안 바뀜"이 가장 나쁜 결과다.
  let updatable = candidates;
  if ((patch.date !== undefined || patch.session !== undefined) && candidates.length > 0) {
    const targetDateOf = (rec: BulkUpdateRow) => patch.date ?? toDateStr(rec.date);
    const targetSessionOf = (rec: BulkUpdateRow) => patch.session ?? rec.session;

    // (사업, 날짜, 회차) 조합의 상위집합을 한 번에 읽고 정확한 일치는 메모리에서 본다.
    // 조합마다 OR를 쌓으면 최대 1,000항 쿼리가 된다.
    const existing = (await prisma.performanceRecord.findMany({
      where: {
        organizationId,
        categoryId: { in: [...new Set(candidates.map((r) => r.categoryId))] },
        date: { in: [...new Set(candidates.map(targetDateOf))].map((d) => new Date(d)) },
        session: { in: [...new Set(candidates.map(targetSessionOf))] },
      },
      select: {
        id: true,
        categoryId: true,
        date: true,
        session: true,
        recordType: true,
        clientId: true,
        partnerId: true,
        participantUserId: true,
      },
    })) as unknown as BulkUpdateRow[];

    const movingIds = new Set(candidates.map((r) => r.id));
    const occupied = new Set<string>();
    for (const e of existing) {
      // 같이 옮겨 가는 행은 자리를 비운다. 권한 등으로 건너뛴 행은 제자리에 남으므로 자리를 차지한다.
      if (movingIds.has(e.id)) continue;
      const subject = uniqueSubjectOf(e);
      if (subject) occupied.add(uniqueKeyOf(subject, e.categoryId, toDateStr(e.date), e.session));
    }

    // 이미 목표 자리에 있는 행을 먼저 확정한다 — 그 자리를 노리는 다른 행이 밀려야 맞다.
    // (1회차 한 건과 2회차 한 건을 같이 골라 둘 다 2회차로 바꾸면 1회차 쪽이 밀린다)
    const stayingIds = new Set(
      candidates
        .filter((r) => targetDateOf(r) === toDateStr(r.date) && targetSessionOf(r) === r.session)
        .map((r) => r.id),
    );
    const ordered = [
      ...candidates.filter((r) => stayingIds.has(r.id)),
      ...candidates.filter((r) => !stayingIds.has(r.id)),
    ];

    const taken = new Set<string>();
    updatable = [];
    for (const rec of ordered) {
      const subject = uniqueSubjectOf(rec);
      if (!subject) {
        // 집계 실적 — 유니크 제약이 없다.
        updatable.push(rec);
        continue;
      }
      const key = uniqueKeyOf(subject, rec.categoryId, targetDateOf(rec), targetSessionOf(rec));
      if (occupied.has(key)) {
        skipped.push({ id: rec.id, reason: '같은 사업·날짜·회차에 이미 등록된 실적이 있습니다.' });
        continue;
      }
      if (taken.has(key)) {
        skipped.push({ id: rec.id, reason: '선택한 실적끼리 같은 사업·날짜·회차가 됩니다.' });
        continue;
      }
      taken.add(key);
      updatable.push(rec);
    }
  }

  const baseData: Record<string, unknown> = {};
  if (patch.date !== undefined) baseData.date = new Date(patch.date);
  if (patch.session !== undefined) baseData.session = patch.session;
  if (patch.note !== undefined) baseData.note = patch.note;

  // 유료/무료는 개별·출석·단체 실적에만 쓴다. 섞여 있으면 두 번 나눠 쓴다 —
  // 집계·직원 실적에 isPaid를 박으면 화면에 안 보이는 값이 DB에만 남는다.
  const groups: Array<{ ids: string[]; data: Record<string, unknown> }> = [];
  if (patch.isPaid !== undefined) {
    const paidIds = updatable.filter((r) => usesIsPaid(r.recordType)).map((r) => r.id);
    const otherIds = updatable.filter((r) => !usesIsPaid(r.recordType)).map((r) => r.id);
    if (paidIds.length > 0) groups.push({ ids: paidIds, data: { ...baseData, isPaid: patch.isPaid } });
    if (otherIds.length > 0) {
      if (Object.keys(baseData).length > 0) {
        groups.push({ ids: otherIds, data: baseData });
      } else {
        // 유료/무료만 바꾸라고 했는데 그 개념이 없는 유형이다 — 조용히 빼지 말고 사유를 돌려준다.
        for (const id of otherIds) skipped.push({ id, reason: '유료/무료를 쓰지 않는 유형입니다.' });
      }
    }
  } else if (updatable.length > 0) {
    groups.push({ ids: updatable.map((r) => r.id), data: baseData });
  }

  let updated = 0;
  try {
    for (const g of groups) {
      // organizationId를 다시 걸어 타 기관 데이터를 고치는 경로를 남기지 않는다.
      const result = await prisma.performanceRecord.updateMany({
        where: { id: { in: g.ids }, organizationId, deletedAt: null },
        data: g.data as never,
      });
      updated += result.count;
    }
  } catch (err: unknown) {
    const error = err as { code?: string };
    // 미리 걸렀는데도 부딪혔다면 그 사이에 같은 자리에 실적이 생긴 것이다.
    if (error && typeof error === 'object' && error.code === 'P2002') {
      throw Object.assign(
        new Error('같은 사업·날짜·회차에 이미 등록된 실적이 있습니다. 다시 조회한 뒤 시도해주세요.'),
        { status: 409 },
      );
    }
    throw err;
  }

  return { updated, requested: uniqueIds.length, skipped };
}

export { bulkCreateAggregate, bulkCreateIndividual, bulkCreatePartner };
export type { BulkContext };
