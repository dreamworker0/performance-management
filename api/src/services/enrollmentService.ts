import { prisma } from '../lib/prisma.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { maskProfilePhones } from '../lib/mask.js';

/**
 * 사업별 등록 명단(ProgramEnrollment) 도메인 서비스.
 *
 * 라우트(routes/enrollments.ts)는 게이트·파싱·호출·응답만 하고 DB 접근은 여기 모인다.
 * 3차 라운드 W4에서 옮겼고 쿼리·판정은 무변경이다.
 *
 * 403·404·400은 { status, message } 로 throw한다 — 옮기기 전에도 assertCategoryAccess 가
 * 같은 형태로 던지고 라우트가 isHttpError 로 되돌렸다. 응답은 그대로다.
 *
 * organizationId 는 모든 쿼리의 첫 조건이다(절대 규칙 1).
 */

export async function assertCategoryAccess(
  r: AuthenticatedRequest,
  categoryId: string,
): Promise<void> {
  if (!r.organizationId) {
    throw { status: 403, message: '기관 정보가 없습니다.' };
  }
  const category = await prisma.category.findFirst({
    where: { id: categoryId, organizationId: r.organizationId },
  });
  if (!category || category.organizationId !== r.organizationId) {
    throw { status: 404, message: '사업을 찾을 수 없습니다.' };
  }
  if (!category.isLeaf) {
    throw { status: 400, message: '명단은 사업 단위(leaf)에만 등록할 수 있습니다.' };
  }
  // instructor/teamLeader는 담당(개인·강사·팀) 또는 미지정 사업만 접근 가능.
  if (r.role === 'instructor' || r.role === 'teamLeader') {
    const assignedUserIds = category.assignedUserIds ?? [];
    const assignedTeamIds = category.assignedTeamIds ?? [];
    const instructorUserIds = category.instructorUserIds ?? [];
    const isPersonal = assignedUserIds.includes(r.uid);
    const isInstructor = instructorUserIds.includes(r.uid);
    const isTeam = !!r.teamId && assignedTeamIds.includes(r.teamId);
    const isUnassigned =
      assignedUserIds.length === 0 && assignedTeamIds.length === 0 && instructorUserIds.length === 0;
    if (!isPersonal && !isInstructor && !isTeam && !isUnassigned) {
      throw { status: 403, message: '담당 사업이 아닙니다.' };
    }
  }
}

export async function listEnrollments(
  organizationId: string,
  r: AuthenticatedRequest,
  categoryId: string,
) {
  await assertCategoryAccess(r, categoryId);

  const rows = await prisma.programEnrollment.findMany({
    where: { categoryId, organizationId },
    include: {
      client: {
        select: {
          id: true,
          clientNumber: true,
          name: true,
          status: true,
          profile: { select: { gender: true, birthDate: true, phone: true } },
        },
      },
      registeredBy: { select: { id: true, name: true } },
    },
    orderBy: { client: { name: 'asc' } },
  });
  // 명단은 사업 참여자 전원의 연락처가 한꺼번에 나가는 응답이다 — 관리자가 아니면 가린다(lib/mask.ts).
  const clients = maskProfilePhones(rows.map((row) => row.client), r.role);
  return rows.map((row, i) => ({ ...row, client: clients[i]! }));
}

export async function bulkCreateEnrollments(
  organizationId: string,
  r: AuthenticatedRequest,
  data: {
    categoryId: string;
    clientIds: string[];
    defaultIsPaid?: boolean | null;
    note?: string | null;
  },
) {
  await assertCategoryAccess(r, data.categoryId);

  // 같은 기관의 이용자인지 검증
  const validClients = await prisma.client.findMany({
    where: { id: { in: data.clientIds }, organizationId },
    select: { id: true },
  });
  const validIds = new Set(validClients.map((c) => c.id));
  const filtered = data.clientIds.filter((id) => validIds.has(id));

  // skipDuplicates: 이미 등록된 이용자는 무시
  const result = await prisma.programEnrollment.createMany({
    data: filtered.map((clientId) => ({
      organizationId,
      categoryId: data.categoryId,
      clientId,
      defaultIsPaid: data.defaultIsPaid ?? null,
      note: data.note ?? null,
      registeredById: r.uid,
    })),
    skipDuplicates: true,
  });

  return { added: result.count, requested: data.clientIds.length };
}

export async function deleteEnrollment(
  organizationId: string,
  r: AuthenticatedRequest,
  id: string,
) {
  const existing = await prisma.programEnrollment.findFirst({
    where: { id, organizationId },
  });
  if (!existing || existing.organizationId !== organizationId) {
    throw { status: 404, message: '명단을 찾을 수 없습니다.' };
  }

  // instructor/teamLeader는 담당 사업의 명단만 제거 가능 (단건 id 우회 방지)
  if (r.role === 'instructor' || r.role === 'teamLeader') {
    await assertCategoryAccess(r, existing.categoryId);
  }

  await prisma.programEnrollment.delete({ where: { id, organizationId } });
}
