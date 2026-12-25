import { recordPerformanceChange, diffPerformanceFields } from './performanceChangeLogService.js';
import { prisma } from '../lib/prisma.js';
import { canEditRecord, scopeCategoriesForRole, checkCategoryAccess, isCategoryScopedRole } from '../middleware/auth.js';
import type { Role } from '../middleware/auth.js';
import { fiscalYearOf } from '../lib/fiscalYear.js';
import { assertBulkRowLimit } from '../lib/bulkLimits.js';
import { resolveLeafCategories } from './statisticsPerformanceService.js';
import {
  bulkCreateAggregate,
  bulkCreateIndividual,
  bulkCreatePartner,
  type BulkContext,
} from './performanceBulkService.js';
import {
  assertSameOrgReferences,
  assertValidCategory,
  buildScopedCategoryFilter,
  buildSearchFilter,
  toDateStr,
} from './performanceRecordHelpers.js';

// 헬퍼·일괄 수정/삭제는 별도 파일로 나눴다(2026-10-14). 라우터는 계속 이 파일에서 import한다.
export { assertValidCategory };
export {
  bulkDeletePerformanceRecords,
  bulkUpdatePerformanceRecords,
  type BulkDeleteResult,
  type BulkUpdatePatch,
  type BulkUpdateResult,
} from './performanceRecordBulkEditService.js';

/** 유료/무료를 고칠 수 있는 유형. 일괄 수정(usesIsPaid)과 같은 기준이라, 걸러 낸 실적은 모두 그 자리에서 고칠 수 있다. */
const PAID_RECORD_TYPES = ['INDIVIDUAL', 'ATTENDANCE', 'PARTNER'];

/** 유료/무료 미지정 조건. 구분이 없는 유형을 함께 고르면 아무것도 걸리지 않는다. */
function unsetPaidFilter(recordType?: string) {
  const types = recordType ? PAID_RECORD_TYPES.filter((t) => t === recordType) : PAID_RECORD_TYPES;
  return { isPaid: null, recordType: { in: types } };
}

export async function getPerformanceRecordsList(
  organizationId: string,
  role: Role,
  uid: string,
  teamId: string | null,
  query: { categoryId?: string; clientId?: string; recordType?: string; from?: string; to?: string; mode?: string; limit?: string; offset?: string; search?: string; mine?: string; paid?: string },
  /** 내보내기 전용 — 목록 화면은 기본값(최신순·1000건)을 쓴다. */
  opts: { leafIds?: string[]; sort?: 'asc' | 'desc'; maxTake?: number } = {},
) {
  const { categoryId, clientId, recordType, from, to, mode, limit, offset, search, mine, paid } = query;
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
      ...(paid === 'unset' && unsetPaidFilter(recordType)),
      // 한 이용자만 보는 화면(통계의 이용자별 서비스 현황)이 그 사람 것만 내보낼 때 쓴다.
      ...(clientId && { clientId }),
      // "내 실적" 화면 — 기관 전체 1000건을 받아 화면에서 고르면 예전 내 실적이 상한 밖으로 밀린다.
      // 역할 범위(scopedCategoryFilter)는 그대로 두고 그 안에서 더 좁히기만 한다.
      ...(mine === '1' && { createdById: uid }),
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
      freeUnknownCount: true,
      paidUnknownCount: true,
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
  query: { categoryId?: string; clientId?: string; from?: string; to?: string; search?: string; paid?: string },
) {
  const scope = await scopeCategoriesForRole(organizationId, role, uid, undefined, teamId);
  const scopedCategoryFilter = buildScopedCategoryFilter(scope, query.categoryId);

  const where = {
    organizationId,
    ...scopedCategoryFilter,
    ...(query.clientId && { clientId: query.clientId }),
    ...(query.paid === 'unset' && unsetPaidFilter()),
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
  freeUnknownCount?: number | null;
  paidUnknownCount?: number | null;
  extraValues?: Record<string, string | number | null> | null;
  isPaid?: boolean | null;
  note?: string | null;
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
        freeUnknownCount: body.freeUnknownCount ?? null,
        paidUnknownCount: body.paidUnknownCount ?? null,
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

function hasKeys(v: unknown): boolean {
  return typeof v === 'object' && v !== null && Object.keys(v).length > 0;
}

/**
 * 같은 사업·날짜·회차에 이미 실적이 있는 이용자와, 그 사람에게 비어 있는 다음 회차.
 *
 * 건수만 돌려주면 화면이 "중복 2건 제외"라고만 적어 누가 빠졌는지 알 수 없었다(2026-12-25 의견 C-1).
 * 개별 실적도 함께 본다 — 유니크 제약(perf_individual_unique)이 개별·출석을 같이 묶는다.
 */
async function findAttendanceDuplicates(
  organizationId: string,
  body: { categoryId: string; date: string; session: number },
  clientIds: string[],
): Promise<Array<{ clientId: string; nextSession: number }>> {
  if (clientIds.length === 0) return [];
  const existing = await prisma.performanceRecord.findMany({
    where: {
      organizationId,
      categoryId: body.categoryId,
      date: new Date(body.date),
      clientId: { in: clientIds },
      recordType: { in: ['INDIVIDUAL', 'ATTENDANCE'] },
    },
    select: { clientId: true, session: true },
  });
  const sessions = new Map<string, number[]>();
  for (const r of existing) {
    if (r.clientId) sessions.set(r.clientId, [...(sessions.get(r.clientId) ?? []), r.session]);
  }
  return [...sessions]
    .filter(([, used]) => used.includes(body.session))
    .map(([clientId, used]) => ({ clientId, nextSession: Math.max(...used) + 1 }));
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
    // 직원교육 시간·구분. 비었으면 넣지 않는다(DB 기본값 null).
    extraValues: hasKeys(e.extraValues) ? (e.extraValues as never) : undefined,
    createdById: uid,
  }));

  // 넣기 전에 본다 — 넣은 뒤에는 원래 있던 것과 방금 넣은 것을 가릴 수 없다.
  const duplicates = body.recordType === 'ATTENDANCE'
    ? await findAttendanceDuplicates(organizationId, body, validEntries.map((e) => e.clientId as string))
    : [];

  const result = await prisma.performanceRecord.createMany({
    data: records,
    skipDuplicates: true,
  });

  return {
    added: result.count,
    requested: body.entries.length,
    skipped: body.entries.length - validEntries.length,
    ...(duplicates.length > 0 && { duplicates }),
  };
}

export async function updatePerformanceRecord(
  organizationId: string,
  role: Role,
  uid: string,
  teamId: string | null,
  id: string,
  data: Partial<PerformanceRecordInput>
) {
  const existing = await prisma.performanceRecord.findFirst({ where: { id, organizationId } });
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
      where: { id, organizationId },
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
  const existing = await prisma.performanceRecord.findFirst({ where: { id, organizationId } });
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
  await prisma.performanceRecord.update({ where: { id, organizationId }, data: { deletedAt: new Date() } });

  await recordPerformanceChange({
    organizationId,
    action: 'DELETE',
    source: 'single',
    actorUid: uid,
    record: existing,
  });
}


export { bulkCreateAggregate, bulkCreateIndividual, bulkCreatePartner };
export type { BulkContext };
