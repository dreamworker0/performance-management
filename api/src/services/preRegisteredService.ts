/**
 * 직원 사전 등록 — 가입 전 직원의 이름·이메일·팀을 적어 두면 가입할 때 이름·팀을 승계한다.
 *
 * 정본: PG pre_registered_employees (2026-10-14, Firestore 종결 A2 —
 * docs/plans/2026-09-12-firestore-exit-plan.md §2-4).
 *
 * ── 과도기 (이 변경 ~ Firestore rules 차단 PR) ──────────────────────────────
 * Firestore organizations/{orgId}/preRegistered/* 가 아직 살아 있다.
 *   - 옛 프론트(PWA 캐시)가 그곳에 쓸 수 있다 → 가입 매칭은 PG 다음 Firestore 를 본다.
 *   - 백필(api/scripts/migrate-pre-registered.ts)을 다시 돌려도 지운 사람이 되살아나지
 *     않도록, PG 에서 지울 때(삭제·가입 승계) 같은 이메일의 Firestore 문서도 지운다.
 * 과도기 코드는 [LEGACY] 표시를 달았다 — rules 차단 PR 에서 걷어낸다.
 */
import { prisma } from '../lib/prisma.js';
import type { Logger } from '../lib/logger.js';
import { logger as rootLogger } from '../lib/logger.js';

/** 목록 상한. 한 기관이 가입 전 직원을 이만큼 쌓아 둘 일은 없다. */
const LIST_LIMIT = 1000;

function httpError(status: number, message: string): Error & { status: number } {
  return Object.assign(new Error(message), { status });
}

/** 가입 매칭이 소문자로 찾으므로 저장도 소문자·trim 으로만 한다. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

const PUBLIC_SELECT = { id: true, name: true, email: true, teamId: true, createdAt: true } as const;

export async function listPreRegistered(organizationId: string) {
  return prisma.preRegisteredEmployee.findMany({
    where: { organizationId },
    select: PUBLIC_SELECT,
    orderBy: { createdAt: 'desc' },
    take: LIST_LIMIT,
  });
}

export async function createPreRegistered(
  organizationId: string,
  input: { name: string; email: string; teamId?: string | null },
) {
  const teamId = input.teamId || null;
  if (teamId) {
    // 복합 FK 가 DB 에서도 막지만, 400 으로 이유를 돌려주려고 먼저 본다.
    const team = await prisma.team.findFirst({ where: { id: teamId, organizationId }, select: { id: true } });
    if (!team) throw httpError(400, '팀을 찾을 수 없습니다.');
  }
  try {
    return await prisma.preRegisteredEmployee.create({
      data: { organizationId, name: input.name.trim(), email: normalizeEmail(input.email), teamId },
      select: PUBLIC_SELECT,
    });
  } catch (err) {
    if ((err as { code?: string })?.code === 'P2002') {
      throw httpError(409, '이미 사전 등록된 이메일입니다.');
    }
    throw err;
  }
}

export async function deletePreRegistered(organizationId: string, id: string, log: Logger = rootLogger) {
  const row = await prisma.preRegisteredEmployee.findFirst({
    where: { id, organizationId },
    select: { email: true },
  });
  if (!row) throw httpError(404, '사전 등록 정보를 찾을 수 없습니다.');
  await prisma.preRegisteredEmployee.deleteMany({ where: { id, organizationId } });
  await deleteLegacyByEmail(organizationId, row.email, log);
}

/**
 * 직원 CSV 일괄 등록(routes/imports.ts). 같은 (기관, 이메일)이 이미 있거나 CSV 안에서 겹치면
 * 건너뛴다 — 예전(Firestore)에는 막는 것이 없어 같은 사람이 여러 번 쌓였다.
 * teamId 는 호출부가 이 기관의 팀만 넘긴다(이름으로 찾거나 그 자리에서 만든다).
 */
export async function createPreRegisteredBatch(
  organizationId: string,
  rows: Array<{ name: string; email: string; teamId: string | null }>,
): Promise<{ inserted: number; skippedDuplicates: number }> {
  if (rows.length === 0) return { inserted: 0, skippedDuplicates: 0 };
  const res = await prisma.preRegisteredEmployee.createMany({
    data: rows.map((r) => ({
      organizationId,
      name: r.name.trim(),
      email: normalizeEmail(r.email),
      teamId: r.teamId,
    })),
    skipDuplicates: true,
  });
  return { inserted: res.count, skippedDuplicates: rows.length - res.count };
}

/** 가입 매칭 결과. inPg=false 면 [LEGACY] Firestore 에서 찾은 것이다. */
export interface PreRegisteredMatch {
  name: string;
  teamId: string | null;
  inPg: boolean;
  /** [LEGACY] Firestore 에서 찾았을 때 그 이메일의 문서 id 전부 — 승계 후 지운다. */
  legacyDocIds: string[];
}

/**
 * 가입 시 사전 등록 찾기 — PG 가 먼저, 없으면 [LEGACY] Firestore.
 * 같은 기관·같은 이메일은 PG 에서 한 건뿐이다(@@unique). Firestore 는 중복이 있을 수 있어
 * 첫 문서를 쓰고(예전과 같다) 나머지도 승계 뒤 함께 지운다.
 */
export async function findPreRegisteredForJoin(
  organizationId: string,
  email: string,
): Promise<PreRegisteredMatch | null> {
  const normalized = normalizeEmail(email);
  const row = await prisma.preRegisteredEmployee.findFirst({
    where: { organizationId, email: normalized },
    select: { name: true, teamId: true },
  });
  if (row) return { name: row.name, teamId: row.teamId, inPg: true, legacyDocIds: [] };

  // [LEGACY] 백필 전이거나 옛 프론트가 Firestore 에만 쓴 문서.
  const col = await legacyCollection(organizationId);
  const snap = await col.where('email', '==', normalized).get();
  if (snap.empty) return null;
  const data = (snap.docs[0]!.data() ?? {}) as Record<string, unknown>;
  return {
    name: typeof data.name === 'string' ? data.name : '',
    teamId: typeof data.teamId === 'string' && data.teamId ? data.teamId : null,
    inPg: false,
    legacyDocIds: snap.docs.map((d) => d.id),
  };
}

/**
 * 가입 승계 뒤 [LEGACY] Firestore 정리 (best-effort — 실패해도 가입은 성공이다).
 * PG 에서 찾았으면 같은 이메일 문서를 찾아 지우고, Firestore 에서 찾았으면 그 문서들을 지운다.
 * PG 행 삭제는 호출부가 사용자 생성과 같은 트랜잭션에서 한다.
 */
export async function cleanupLegacyAfterJoin(
  organizationId: string,
  email: string,
  match: PreRegisteredMatch,
  log: Logger = rootLogger,
): Promise<void> {
  if (match.inPg) {
    await deleteLegacyByEmail(organizationId, normalizeEmail(email), log);
    return;
  }
  try {
    const col = await legacyCollection(organizationId);
    await Promise.all(match.legacyDocIds.map((id) => col.doc(id).delete()));
  } catch (err) {
    log.warn({ err }, '가입 — 사전 등록 문서 삭제 실패');
  }
}

// ── [LEGACY] Firestore 과도기 ────────────────────────────────────────────

async function legacyCollection(organizationId: string) {
  const { getFirestore } = await import('firebase-admin/firestore');
  return getFirestore().collection('organizations').doc(organizationId).collection('preRegistered');
}

async function deleteLegacyByEmail(organizationId: string, email: string, log: Logger): Promise<void> {
  try {
    const col = await legacyCollection(organizationId);
    const snap = await col.where('email', '==', email).get();
    await Promise.all(snap.docs.map((d) => col.doc(d.id).delete()));
  } catch (err) {
    log.warn({ err }, '사전 등록 — Firestore 과도기 문서 삭제 실패');
  }
}
