/**
 * 실적 서비스 공용 헬퍼 — 담당 사업 스코프·검색 조건·사업·참조 엔티티 검증·날짜 문자열.
 *
 * performanceRecordService.ts(단건·목록)와 performanceRecordBulkEditService.ts(일괄 수정·삭제)가
 * 함께 쓴다. 둘 중 어느 쪽도 import하지 않는다 — 순환을 만들지 않기 위해서다.
 */
import { prisma } from '../lib/prisma.js';
import { isCategoryScopedRole } from '../middleware/auth.js';
import type { Role } from '../middleware/auth.js';
import { fiscalYearOf } from '../lib/fiscalYear.js';
import { compactSearchTerm, findSpacelessNameMatches } from '../lib/spacelessSearch.js';

export type CategoryAccessFields = {
  assignedUserIds?: string[];
  assignedTeamIds?: string[];
  instructorUserIds?: string[];
};

export function canAccessScopedCategory(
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

export function buildScopedCategoryFilter(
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
export async function buildSearchFilter(organizationId: string, search?: string): Promise<Record<string, unknown>> {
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

/** Prisma의 Date(@db.Date) 값을 'YYYY-MM-DD' 문자열로 되돌린다. */
export function toDateStr(value: unknown): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

/**
 * 실적이 참조하는 엔티티(이용자·단체·직원)가 요청 기관 소속인지 검증한다.
 *
 * PerformanceRecord의 clientId/partnerId/participantUserId FK는 organizationId로 스코프되지 않아
 * 타 기관 ID도 DB 제약을 통과한다. 검증 없이 저장하면 이후 조회/CSV에서 타 기관 이용자 PII가
 * 복호화되어 노출될 수 있으므로, 저장 전 반드시 같은 기관 소속임을 확인한다. (organizationId 격리)
 */
export async function assertSameOrgReferences(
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
