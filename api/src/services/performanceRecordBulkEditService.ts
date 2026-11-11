/**
 * 실적 일괄 수정·삭제 — 선택한 여러 건을 건마다 단건과 같은 권한 규칙으로 처리한다.
 *
 * performanceRecordService.ts에서 분리했다(2026-10-14). 외부에는 그 파일이 re-export하므로
 * 라우터의 import 경로는 그대로다.
 */
import { prisma } from '../lib/prisma.js';
import { canEditRecord, isCategoryScopedRole } from '../middleware/auth.js';
import type { Role } from '../middleware/auth.js';
import { fiscalYearOf } from '../lib/fiscalYear.js';
import { BULK_TX_OPTIONS } from '../lib/bulkLimits.js';
import { canAccessScopedCategory, toDateStr } from './performanceRecordHelpers.js';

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
    // organizationId를 다시 걸어 타 기관 데이터를 고치는 경로를 남기지 않는다.
    const applyGroup = (client: Pick<typeof prisma, 'performanceRecord'>, g: (typeof groups)[number]) =>
      client.performanceRecord.updateMany({
        where: { id: { in: g.ids }, organizationId, deletedAt: null },
        data: g.data as never,
      });
    if (groups.length <= 1) {
      // 한 문장은 이미 원자적이다 — 트랜잭션 왕복을 아낀다.
      if (groups[0]) updated = (await applyGroup(prisma, groups[0])).count;
    } else {
      // 묶음이 둘 이상이면(유료/무료 + 다른 항목) 따로 커밋할 때 뒤 묶음 실패가 앞 묶음만
      // 바뀐 상태를 남긴다. 한 트랜잭션에서 전부 되거나 전부 안 되게 한다.
      updated = await prisma.$transaction(async (tx) => {
        let count = 0;
        for (const g of groups) count += (await applyGroup(tx, g)).count;
        return count;
      }, BULK_TX_OPTIONS);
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
