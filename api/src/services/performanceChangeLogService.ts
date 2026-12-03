import { prisma } from '../lib/prisma.js';
import type { PerformanceChangeAction, Prisma, RecordType } from '@prisma/client';
import { getRequestClientIp, getRequestPeerIp } from '../middleware/requestContext.js';

/**
 * 실적 변경 이력 — 입력·수정·삭제를 "누가 언제 무엇을"로 남긴다.
 *
 * 2026-10-05 이전에는 실적을 고치거나 지워도 흔적이 없었다. PerformanceRecord 에는
 * createdById·deletedAt 뿐이라 "이 실적 누가 지웠지?"에 답할 수 없었다.
 *
 * 감사 로그(auditLogService)와 원칙은 같고 범위만 다르다.
 * 1. **기록 실패가 본 작업을 막지 않는다.** 이 함수는 절대 throw 하지 않는다.
 * 2. **본 작업이 성공한 뒤에 기록한다.**
 * 3. **PII 원문을 넣지 않는다.** 이용자는 id 로만 남기고, 메모(note)는 자유 입력이라
 *    바뀌었다는 사실만 남긴다.
 * 4. append-only — 수정 함수를 만들지 않는다. 삭제는 보관 기간이 지난 행의 파기
 *    (purgeExpiredPerformanceChanges) 하나뿐이다.
 *
 * 요청 1건 = 행 1개. 일괄 작업은 recordCount 로 건수만 남긴다.
 *
 * ── 보관 기간: 3년 ───────────────────────────────────────────────
 * 안전성 확보조치 기준 제8조의 접속기록 최소 보관(민감정보 처리 시 2년)에 여유를 두고,
 * 회계연도 단위 실적 점검(전년도 확인)을 넉넉히 덮는다. 고위험 행위 감사 로그
 * (audit_logs)는 양이 적어 기한 없이 보관한다 — 이 기간은 실적 변경 이력에만 적용된다.
 * 처리방침 제7조와 맞춰야 한다(src/components/auth/PrivacyPage.tsx).
 */

export const PERFORMANCE_CHANGE_RETENTION_YEARS = 3;

export type PerformanceChangeSource =
  | 'single'
  | 'bulk-attendance'
  | 'bulk-aggregate'
  | 'bulk-individual'
  | 'bulk-partner'
  | 'bulk-update'
  | 'bulk-delete'
  | 'category-delete'
  | 'category-move';

/** 단건 실적의 당시 모습. 화면에서 "어떤 실적이었나"를 보여주는 데 쓴다. */
export interface PerformanceSnapshot {
  id: string;
  recordType?: RecordType | string | null;
  categoryId?: string | null;
  date?: Date | string | null;
  clientId?: string | null;
  partnerId?: string | null;
  participantUserId?: string | null;
}

export interface PerformanceChangeEntry {
  organizationId: string;
  action: PerformanceChangeAction;
  source: PerformanceChangeSource;
  actorUid: string;
  /** 단건이면 넘긴다. 일괄이면 생략하고 recordCount 를 쓴다. */
  record?: PerformanceSnapshot | null;
  recordCount?: number;
  /** 일괄 등록처럼 사업 하나에 몰린 경우엔 사업만 남긴다. */
  categoryId?: string | null;
  changes?: Prisma.InputJsonValue | null;
  /**
   * 0건이어도 남긴다. 사업 삭제가 쓴다 — 정리한 실적이 없어도 "사업이 언제 누구에 의해
   * 없어졌나"는 남아야 한다.
   */
  keepWhenEmpty?: boolean;
}

/** 값을 남기지 않는 필드 — 자유 입력이라 개인정보가 섞일 수 있다. */
const VALUE_HIDDEN_FIELDS = new Set(['note']);

function toDateOnly(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const s = value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
  return new Date(`${s}T00:00:00.000Z`);
}

function comparable(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (value === undefined) return null;
  return value;
}

/**
 * 단건 수정의 바뀐 필드만 { 필드: { from, to } } 로 뽑는다.
 * 보낸 값이 원래 값과 같으면 바뀐 것으로 치지 않는다. 메모는 값 없이 { changed: true }.
 */
export function diffPerformanceFields(
  before: Record<string, unknown>,
  patch: Record<string, unknown>,
): Record<string, Prisma.InputJsonValue> {
  const out: Record<string, Prisma.InputJsonValue> = {};
  for (const [field, next] of Object.entries(patch)) {
    if (next === undefined) continue;
    const from = comparable(before[field]);
    const to = comparable(next);
    if (JSON.stringify(from) === JSON.stringify(to)) continue;
    out[field] = VALUE_HIDDEN_FIELDS.has(field)
      ? { changed: true }
      : ({ from, to } as Prisma.InputJsonValue);
  }
  return out;
}

/** 일괄 수정은 건마다 원래 값이 다르므로 바꾼 값만 남긴다. */
export function describeBulkPatch(patch: Record<string, unknown>): Record<string, Prisma.InputJsonValue> {
  const out: Record<string, Prisma.InputJsonValue> = {};
  for (const [field, to] of Object.entries(patch)) {
    if (to === undefined) continue;
    out[field] = VALUE_HIDDEN_FIELDS.has(field) ? { changed: true } : ({ to } as Prisma.InputJsonValue);
  }
  return out;
}

/**
 * 보관 기간(3년)이 지난 변경 이력을 기관 단위로 파기한다. 지운 행 수를 돌려준다.
 *
 * 야간 배치(functions/dailyNightlyBatch)는 Firestore 만 다루고 PostgreSQL 에 닿지 않는다.
 * 별도 스케줄러를 두는 대신, 그 기관의 실적이 바뀔 때 함께 정리한다(maybePurge).
 * 기록이 안 쌓이는 기관은 지울 것도 늘지 않으니 이 방식으로 충분하다.
 */
export async function purgeExpiredPerformanceChanges(organizationId: string, now: Date = new Date()): Promise<number> {
  const cutoff = new Date(now);
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - PERFORMANCE_CHANGE_RETENTION_YEARS);
  const result = await prisma.performanceChangeLog.deleteMany({
    where: { organizationId, createdAt: { lt: cutoff } },
  });
  return result.count;
}

// 기관별 마지막 정리 시각(인스턴스 메모리). 하루 한 번이면 충분하다 — 기한이 일 단위라
// 매 요청 지울 필요가 없다. 인스턴스가 여러 개면 각자 한 번씩 돌지만, 지울 행이 없으면
// 인덱스(organizationId, createdAt) 한 번 훑고 끝난다.
const PURGE_INTERVAL_MS = 24 * 60 * 60 * 1000;
const lastPurgedAt = new Map<string, number>();

/** 테스트 전용 — 인스턴스 메모리의 정리 시각을 비운다. */
export function resetPurgeThrottleForTest(): void {
  lastPurgedAt.clear();
}

async function maybePurge(organizationId: string): Promise<void> {
  const now = Date.now();
  const last = lastPurgedAt.get(organizationId);
  if (last !== undefined && now - last < PURGE_INTERVAL_MS) return;
  lastPurgedAt.set(organizationId, now);
  try {
    const removed = await purgeExpiredPerformanceChanges(organizationId, new Date(now));
    if (removed > 0) console.info('[perf-change] 보관 기간 경과 이력 파기', { organizationId, removed });
  } catch (err) {
    console.error('[perf-change] 보관 기간 경과 이력 파기 실패', {
      organizationId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

/**
 * 사업 삭제를 이력으로 남긴다. 사업을 지우면 그 사업의 **이미 삭제된** 실적이 DB에서
 * 영구히 정리된다(활성 실적이 있으면 사업 삭제 자체가 막힌다 — categoryService).
 * recordCount 는 영구 정리된 실적 수이고, 0이어도 남긴다.
 *
 * 사업 이름을 changes.categoryName 에 스냅숏으로 남긴다 — 사업이 지워진 뒤에는 명부에서
 * 이름을 찾을 수 없다. 사업 이름은 개인정보가 아니다.
 */
export async function recordCategoryDeletion(
  organizationId: string,
  actorUid: string,
  category: { id: string; name: string },
  purgedRecordCount: number,
): Promise<void> {
  await recordPerformanceChange({
    organizationId,
    action: 'DELETE',
    source: 'category-delete',
    actorUid,
    recordCount: purgedRecordCount,
    categoryId: category.id,
    changes: { categoryName: category.name },
    keepWhenEmpty: true,
  });
}

/**
 * 사업 분류 이동을 이력으로 남긴다(categoryMoveService). 실적은 사업에 붙은 채 함께 옮겨지므로
 * 행 하나에 함께 옮겨진 활성 실적 수와 옮기기 전·후 경로를 남긴다. 0건이어도 남긴다 —
 * 통계 숫자가 왜 바뀌었는지 거슬러 올라갈 때 "언제 누가 옮겼나"가 필요하다.
 * 경로는 사업 이름의 나열이라 개인정보가 아니다.
 */
export async function recordCategoryMove(
  organizationId: string,
  actorUid: string,
  categoryId: string,
  fromPath: string,
  toPath: string,
  recordCount: number,
): Promise<void> {
  await recordPerformanceChange({
    organizationId,
    action: 'UPDATE',
    source: 'category-move',
    actorUid,
    recordCount,
    categoryId,
    changes: { path: { from: fromPath, to: toPath } },
    keepWhenEmpty: true,
  });
}

/** 변경 이력을 남긴다. **실패해도 throw 하지 않는다.** */
export async function recordPerformanceChange(entry: PerformanceChangeEntry): Promise<void> {
  // 실제로 바뀐 것이 없으면 남기지 않는다(0건 일괄 작업·같은 값 수정).
  const count = entry.record ? 1 : (entry.recordCount ?? 0);
  if (count <= 0 && !entry.keepWhenEmpty) return;

  try {
    const rec = entry.record;
    await prisma.performanceChangeLog.create({
      data: {
        organizationId: entry.organizationId,
        action: entry.action,
        source: entry.source,
        actorUid: entry.actorUid,
        recordId: rec?.id ?? null,
        recordCount: count,
        recordType: (rec?.recordType as RecordType | null | undefined) ?? null,
        categoryId: rec?.categoryId ?? entry.categoryId ?? null,
        recordDate: toDateOnly(rec?.date),
        clientId: rec?.clientId ?? null,
        partnerId: rec?.partnerId ?? null,
        participantUserId: rec?.participantUserId ?? null,
        changes: entry.changes ?? undefined,
        // 접속지 정보 — 안전성 확보조치 기준 제8조. 요청 밖이면 null.
        ipAddress: getRequestClientIp(),
        // 위조 불가능한 직접 연결 주소 — ipAddress 가 위조됐는지 가려 준다(schema.prisma 주석)
        peerIp: getRequestPeerIp(),
      },
    });
  } catch (err) {
    console.error('[perf-change] 실적 변경 이력 기록 실패', {
      action: entry.action,
      source: entry.source,
      actorUid: entry.actorUid,
      organizationId: entry.organizationId,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  // 기록하는 김에 그 기관의 오래된 이력을 정리한다. 실패해도 삼킨다.
  await maybePurge(entry.organizationId);
}

export interface PerformanceChangeListQuery {
  action?: PerformanceChangeAction;
  /** YYYY-MM-DD */
  from?: string;
  /** YYYY-MM-DD — 그 날을 포함한다 */
  to?: string;
  limit: number;
  offset: number;
}

/**
 * 기관 실적 변경 이력 목록(routes/auditLogs.ts). 조회만 한다.
 * 기관 격리: 이력·이름 조회 전부에 organizationId 를 건다(절대 규칙 1).
 * 이름(행위자·사업·이용자·단체·직원)은 기록하지 않고 지금 명부에서 붙인다 —
 * 원본이 지워졌으면 null 로 내려가고 화면이 "삭제됨"으로 보여준다.
 */
export async function listPerformanceChanges(organizationId: string, q: PerformanceChangeListQuery) {
  const { action, from, to, limit, offset } = q;

  const where = {
    organizationId,
    ...(action ? { action } : {}),
    ...(from || to
      ? {
          createdAt: {
            ...(from ? { gte: new Date(`${from}T00:00:00.000Z`) } : {}),
            ...(to ? { lte: new Date(`${to}T23:59:59.999Z`) } : {}),
          },
        }
      : {}),
  };

  const [rows, total] = await Promise.all([
    prisma.performanceChangeLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: limit,
      skip: offset,
    }),
    prisma.performanceChangeLog.count({ where }),
  ]);

  const uniq = (values: Array<string | null>) =>
    Array.from(new Set(values.filter((v): v is string => !!v)));
  const userIds = uniq([...rows.map((r) => r.actorUid), ...rows.map((r) => r.participantUserId)]);
  const categoryIds = uniq(rows.map((r) => r.categoryId));
  const clientIds = uniq(rows.map((r) => r.clientId));
  const partnerIds = uniq(rows.map((r) => r.partnerId));

  const [users, categories, clients, partners] = await Promise.all([
    userIds.length
      ? prisma.user.findMany({ where: { id: { in: userIds }, organizationId }, select: { id: true, name: true, email: true } })
      : [],
    categoryIds.length
      ? prisma.category.findMany({ where: { id: { in: categoryIds }, organizationId }, select: { id: true, name: true } })
      : [],
    clientIds.length
      ? prisma.client.findMany({ where: { id: { in: clientIds }, organizationId }, select: { id: true, name: true } })
      : [],
    partnerIds.length
      ? prisma.partnerOrganization.findMany({ where: { id: { in: partnerIds }, organizationId }, select: { id: true, name: true } })
      : [],
  ]);
  const userById = new Map(users.map((u) => [u.id, u]));
  const categoryById = new Map(categories.map((c) => [c.id, c.name]));
  const clientById = new Map(clients.map((c) => [c.id, c.name]));
  const partnerById = new Map(partners.map((p) => [p.id, p.name]));

  return {
    total,
    rows: rows.map((row) => {
      // 사업 삭제 이력은 사업이 이미 없으므로 기록 당시 이름(스냅숏)을 쓴다.
      const isCategoryDelete = row.source === 'category-delete';
      const snapshotName =
        isCategoryDelete && row.changes && typeof row.changes === 'object' && !Array.isArray(row.changes)
          ? (row.changes as Record<string, unknown>).categoryName
          : undefined;
      return {
      id: row.id,
      action: row.action,
      source: row.source,
      actorUid: row.actorUid,
      actorName: userById.get(row.actorUid)?.name ?? null,
      actorEmail: userById.get(row.actorUid)?.email ?? null,
      recordId: row.recordId,
      recordCount: row.recordCount,
      recordType: row.recordType,
      recordDate: row.recordDate ? row.recordDate.toISOString().slice(0, 10) : null,
      categoryName:
        (row.categoryId ? categoryById.get(row.categoryId) : undefined) ??
        (typeof snapshotName === 'string' ? snapshotName : null),
      targetName: row.clientId
        ? (clientById.get(row.clientId) ?? null)
        : row.partnerId
          ? (partnerById.get(row.partnerId) ?? null)
          : row.participantUserId
            ? (userById.get(row.participantUserId)?.name ?? null)
            : null,
      hasTarget: !!(row.clientId || row.partnerId || row.participantUserId),
      changes: isCategoryDelete ? null : row.changes,
      ipAddress: row.ipAddress,
      createdAt: row.createdAt,
      };
    }),
  };
}
