import { prisma } from '../lib/prisma.js';
import { AuditAction } from '@prisma/client';
import type { Prisma } from '@prisma/client';
import { getRequestClientIp, getRequestPeerIp } from '../middleware/requestContext.js';

/**
 * 고위험 행위 감사 로그.
 *
 * 2026-09-05 2차 감사에서 감사 로그가 아예 없다는 것이 드러났다. 실적 일괄 삭제·
 * 이용자 PII 내보내기·권한 변경처럼 되돌리기 어렵거나 개인정보가 밖으로 나가는
 * 행위가 "누가 언제"로 남지 않아, 사고가 나도 경위를 재구성할 수 없었다.
 *
 * ── 설계 원칙 ────────────────────────────────────────────────────
 * 1. **기록 실패가 본 작업을 막지 않는다.** 감사 로그를 남기지 못했다고 실적 삭제가
 *    실패하면 사용자는 영문을 모른 채 막힌다. 실패는 삼키고 에러 로그만 남긴다.
 *    (그래서 이 함수는 절대 throw 하지 않는다.)
 * 2. **본 작업이 성공한 뒤에 기록한다.** 트랜잭션 안에 넣지 않는다 — 롤백되면
 *    "시도했다"는 사실까지 사라지는데, 시도 자체가 감사 대상인 경우가 있다.
 *    다만 지금은 성공만 기록한다(범위를 좁게 시작한다).
 * 3. **PII 원문을 metadata 에 넣지 않는다.** 감사 로그가 새 유출 경로가 되면 안 된다.
 *    "어떤 필드를 내보냈나"는 남기되 "무엇이 들어 있었나"는 남기지 않는다.
 * 4. append-only 로 다룬다 — 수정·삭제 함수를 만들지 않는다.
 */
export interface AuditEntry {
  /** 슈퍼관리자 행위(기관 승인·거절)는 특정 기관에 속하지 않아 null 이다. */
  organizationId: string | null;
  action: AuditAction;
  actorUid: string;
  actorName?: string | null;
  actorEmail?: string | null;
  /** 대상 종류 — 'PerformanceRecord' · 'Client' · 'User' · 'Organization' */
  targetType?: string | null;
  /** 단건 대상의 id. 일괄 작업이면 생략하고 targetCount 를 쓴다. */
  targetId?: string | null;
  /** 일괄 작업에서 실제로 처리된 건수. */
  targetCount?: number | null;
  /** 행위별 부가 정보. **PII 원문 금지** — 필드 이름·건수·바뀐 권한 정도만. */
  metadata?: Prisma.InputJsonValue | null;
  /** 접속 IP. 생략하면 지금 요청의 IP를 쓴다(middleware/requestContext). */
  ipAddress?: string | null;
}

/**
 * 감사 기록을 남긴다. **실패해도 throw 하지 않는다.**
 *
 * 호출부는 `await` 해도 되고 안 해도 된다 — 어느 쪽이든 본 작업의 성공/실패에
 * 영향을 주지 않는다. 다만 요청이 끝난 뒤 프로세스가 내려가는 환경(Cloud Run)에서는
 * `await` 하는 편이 유실이 적다.
 */
export async function recordAudit(entry: AuditEntry): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        organizationId: entry.organizationId,
        action: entry.action,
        actorUid: entry.actorUid,
        actorName: entry.actorName ?? null,
        actorEmail: entry.actorEmail ?? null,
        targetType: entry.targetType ?? null,
        targetId: entry.targetId ?? null,
        targetCount: entry.targetCount ?? null,
        metadata: entry.metadata ?? undefined,
        ipAddress: entry.ipAddress ?? getRequestClientIp(),
        peerIp: getRequestPeerIp(),
      },
    });
  } catch (err) {
    // 본 작업을 막지 않는다 — 원칙 1.
    console.error('[audit] 감사 기록 실패', {
      action: entry.action,
      actorUid: entry.actorUid,
      organizationId: entry.organizationId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export interface AuditLogListQuery {
  action?: AuditAction;
  /** YYYY-MM-DD */
  from?: string;
  /** YYYY-MM-DD — 그 날을 포함한다 */
  to?: string;
  limit: number;
  offset: number;
}

/**
 * 기관 감사 로그 목록(routes/auditLogs.ts). 조회만 한다 — 원칙 4.
 * 기관 격리: 모든 조회에 organizationId 를 건다(절대 규칙 1).
 */
export async function listAuditLogs(organizationId: string, q: AuditLogListQuery) {
  const { action, from, to, limit, offset } = q;

  const where = {
    organizationId,
    ...(action ? { action: action as never } : {}),
    ...(from || to
      ? {
          createdAt: {
            ...(from ? { gte: new Date(`${from}T00:00:00.000Z`) } : {}),
            // to 는 그 날을 포함한다 — 사용자는 날짜를 고르지 시각을 고르지 않는다.
            ...(to ? { lte: new Date(`${to}T23:59:59.999Z`) } : {}),
          },
        }
      : {}),
  };

  const [rows, total] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: limit,
      skip: offset,
    }),
    prisma.auditLog.count({ where }),
  ]);

  // 행위자 이름은 기록 당시 값이 없을 수 있다(초기 호출부는 uid 만 남겼다).
  // 지금 직원 명부에 있으면 이름을 붙여 준다 — 없으면 uid 그대로 보여준다.
  const uids = Array.from(new Set(rows.map((row) => row.actorUid)));
  const users = uids.length
    ? await prisma.user.findMany({
        where: { id: { in: uids }, organizationId },
        select: { id: true, name: true, email: true },
      })
    : [];
  const userById = new Map(users.map((u) => [u.id, u]));

  return {
    total,
    rows: rows.map((row) => ({
      id: row.id,
      action: row.action,
      actorUid: row.actorUid,
      actorName: row.actorName ?? userById.get(row.actorUid)?.name ?? null,
      actorEmail: row.actorEmail ?? userById.get(row.actorUid)?.email ?? null,
      targetType: row.targetType,
      targetId: row.targetId,
      targetCount: row.targetCount,
      metadata: row.metadata,
      ipAddress: row.ipAddress,
      createdAt: row.createdAt,
    })),
  };
}

export { AuditAction };
