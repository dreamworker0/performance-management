import { prisma } from '../lib/prisma.js';
import { canEditRecord, scopeCategoriesForRole, checkCategoryAccess, isCategoryScopedRole } from '../middleware/auth.js';
import type { Role } from '../middleware/auth.js';
import { fiscalYearOf } from '../lib/fiscalYear.js';
import { assertBulkRowLimit } from '../lib/bulkLimits.js';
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

function buildScopedCategoryFilter(scope: Record<string, unknown>, categoryId?: string): Record<string, unknown> {
  const filters: Record<string, unknown>[] = [];
  if (scope.id) {
    filters.push({ categoryId: scope.id as { in: string[] } });
  }
  if (categoryId) {
    filters.push({ categoryId });
  }
  if (filters.length === 0) return {};
  if (filters.length === 1) return filters[0]!;
  return { AND: filters };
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
  const category = await prisma.category.findUnique({ where: { id: categoryId } });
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
  query: { categoryId?: string; recordType?: string; from?: string; to?: string; mode?: string; limit?: string; offset?: string }
) {
  const { categoryId, recordType, from, to, mode, limit, offset } = query;

  const scope = await scopeCategoriesForRole(organizationId, role, uid, undefined, teamId);
  const scopedCategoryFilter = buildScopedCategoryFilter(scope, categoryId);

  const takeVal = limit ? Math.min(Number(limit), 1000) : 1000;
  const skipVal = offset ? Number(offset) : undefined;

  const queryOptions: Record<string, unknown> = {
    where: {
      organizationId,
      ...scopedCategoryFilter,
      ...(recordType && { recordType: recordType as never }),
      ...(from && to && { date: { gte: new Date(from), lte: new Date(to) } }),
    },
    orderBy: [{ date: 'desc' }, { session: 'asc' }],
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

  try {
    return await prisma.performanceRecord.update({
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

export { bulkCreateAggregate, bulkCreateIndividual, bulkCreatePartner };
export type { BulkContext };
