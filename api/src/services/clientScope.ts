import { prisma } from '../lib/prisma.js';
import { scopeCategoriesForRole } from '../middleware/auth.js';
import type { Role } from '../middleware/auth.js';

// 팀장/강사 이용자 스코프 헬퍼 ─────────────────────────────────
// "담당(팀) 사업에 실적 또는 명단으로 연결된 이용자"만 보이도록 좁힌다.
// 실적·명단은 leaf 사업에만 연결되므로 scopeCategoriesForRole가 돌려주는
// id 집합(leaf+조상)을 그대로 categoryId 필터로 써도 조상은 매칭되지 않아 정확하다.
// admin/superAdmin 등 전체 허용 역할은 null을 반환한다(필터 미적용).

export async function teamScopedCategoryIds(organizationId: string, role: Role, uid: string, teamId: string | null): Promise<string[] | null> {
  const scope = await scopeCategoriesForRole(organizationId, role, uid, undefined, teamId);
  if (!scope.id) return null;
  return (scope.id as { in: string[] }).in;
}

export async function teamScopedClientIds(organizationId: string, role: Role, uid: string, teamId: string | null): Promise<string[] | null> {
  const catIds = await teamScopedCategoryIds(organizationId, role, uid, teamId);
  if (catIds === null) return null;
  if (catIds.length === 0) return [];
  const [recs, enrolls] = await Promise.all([
    prisma.performanceRecord.findMany({
      where: { organizationId, categoryId: { in: catIds }, clientId: { not: null } },
      select: { clientId: true },
      distinct: ['clientId'],
    }),
    prisma.programEnrollment.findMany({
      where: { organizationId, categoryId: { in: catIds } },
      select: { clientId: true },
      distinct: ['clientId'],
    }),
  ]);
  const ids = new Set<string>();
  for (const x of recs) if (x.clientId) ids.add(x.clientId);
  for (const x of enrolls) ids.add(x.clientId);
  return Array.from(ids);
}

export async function isClientInTeamScope(organizationId: string, role: Role, uid: string, teamId: string | null, clientId: string): Promise<boolean> {
  const catIds = await teamScopedCategoryIds(organizationId, role, uid, teamId);
  if (catIds === null) return true;
  if (catIds.length === 0) return false;
  const [rec, enr] = await Promise.all([
    prisma.performanceRecord.findFirst({
      where: { organizationId, clientId, categoryId: { in: catIds } },
      select: { id: true },
    }),
    prisma.programEnrollment.findFirst({
      where: { organizationId, clientId, categoryId: { in: catIds } },
      select: { id: true },
    }),
  ]);
  return !!rec || !!enr;
}
