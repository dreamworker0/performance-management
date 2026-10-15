/**
 * 직원 사전 등록 — 가입 전 직원의 이름·이메일·팀을 적어 두면 가입할 때 이름·팀을 승계한다.
 *
 * 정본: PG pre_registered_employees (2026-10-14, Firestore 종결 A2 —
 * docs/plans/2026-09-12-firestore-exit-plan.md §2-4).
 *
 * 과도기(PG 우선 + Firestore 폴백·정리)는 rules 차단과 함께 걷어냈다. Firestore 는 더 읽지도
 * 쓰지도 않는다 — 남은 문서는 마지막 백필 뒤 정리 대상이다.
 */
import { prisma } from '../lib/prisma.js';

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

export async function deletePreRegistered(organizationId: string, id: string) {
  const { count } = await prisma.preRegisteredEmployee.deleteMany({ where: { id, organizationId } });
  if (count === 0) throw httpError(404, '사전 등록 정보를 찾을 수 없습니다.');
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

/**
 * 가입 시 사전 등록 찾기. 같은 기관·같은 이메일은 한 건뿐이다(@@unique).
 * 승계한 행 삭제는 호출부가 사용자 생성과 같은 트랜잭션에서 한다.
 */
export async function findPreRegisteredForJoin(
  organizationId: string,
  email: string,
): Promise<{ name: string; teamId: string | null } | null> {
  return prisma.preRegisteredEmployee.findFirst({
    where: { organizationId, email: normalizeEmail(email) },
    select: { name: true, teamId: true },
  });
}
