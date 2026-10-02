import { prisma } from '../lib/prisma.js';
import { scopeCategoriesForRole } from '../middleware/auth.js';
import type { Role } from '../middleware/auth.js';

export async function getActivityMonitor(
  organizationId: string,
  role: Role,
  uid: string,
  teamId: string | null,
  from: Date,
  to: Date,
) {
  const fiscalYear = from.getUTCFullYear();
  const scope = await scopeCategoriesForRole(organizationId, role, uid, fiscalYear, teamId);

  const leaves = await prisma.category.findMany({
    where: { organizationId, fiscalYear, isLeaf: true, isActive: true, ...scope },
    select: { id: true, name: true, path: true, assignedUserIds: true, instructorUserIds: true },
    orderBy: { path: 'asc' },
  });
  const leafIds = leaves.map((l) => l.id);

  if (leafIds.length === 0) {
    return { recentRecords: [], uninputCategories: [], employeeActivity: [] };
  }

  const withRecords = await prisma.performanceRecord.groupBy({
    by: ['categoryId'],
    where: { organizationId, categoryId: { in: leafIds }, date: { gte: from, lte: to } },
  });
  const activeCatIds = new Set(withRecords.map((g) => g.categoryId));

  const uninputLeaves = leaves.filter((l) => !activeCatIds.has(l.id));
  const assigneeIds = Array.from(
    new Set(uninputLeaves.flatMap((l) => [...l.assignedUserIds, ...l.instructorUserIds])),
  );
  const assigneeUsers = assigneeIds.length
    ? await prisma.user.findMany({
        where: { id: { in: assigneeIds }, organizationId },
        select: { id: true, name: true },
      })
    : [];
  const nameById = new Map(assigneeUsers.map((u) => [u.id, u.name]));
  const uninputCategories = uninputLeaves.map((l) => ({
    id: l.id,
    name: l.name,
    path: l.path,
    assignees: Array.from(new Set([...l.assignedUserIds, ...l.instructorUserIds]))
      .map((uid) => nameById.get(uid))
      .filter((n): n is string => Boolean(n)),
  }));

  const recent = await prisma.performanceRecord.findMany({
    where: { organizationId, categoryId: { in: leafIds }, date: { gte: from, lte: to } },
    orderBy: { createdAt: 'desc' },
    take: 10,
    select: {
      id: true,
      date: true,
      recordType: true,
      createdAt: true,
      category: { select: { name: true, path: true } },
      createdBy: { select: { name: true } },
    },
  });
  const recentRecords = recent.map((rec) => ({
    id: rec.id,
    date: rec.date.toISOString().slice(0, 10),
    recordType: rec.recordType,
    categoryName: rec.category.name,
    categoryPath: rec.category.path,
    createdByName: rec.createdBy.name,
    createdAt: rec.createdAt.toISOString(),
  }));

  /**
   * 직원별 입력 현황 — 세 가지만 본다.
   *   ① 그 달에 몇 건 넣었나 (count)
   *   ② 담당 사업 중 아직 안 넣은 것이 몇 개인가 (uninputCount / assignedCount)
   *   ③ 마지막으로 넣은 것이 언제인가 (lastInputAt)
   *
   * ②가 있어야 "0건"이 설명된다 — 담당 사업이 없어서 0건인 사람과, 담당이 다섯인데
   * 하나도 안 넣은 사람은 같은 0건이지만 전혀 다른 상황이다.
   * ③은 기간에 묶지 않는다. 이번 달 0건인 사람에게 정작 필요한 정보가
   * "그럼 마지막이 언제였나"이고, 기간으로 자르면 그 답이 늘 빈칸이 된다.
   */
  let employeeActivity: Array<{
    id: string;
    name: string;
    role: string;
    count: number;
    assignedCount: number;
    uninputCount: number;
    lastInputAt: string | null;
  }> = [];
  if (role !== 'instructor') {
    const [grouped, lastInputs] = await Promise.all([
      prisma.performanceRecord.groupBy({
        by: ['createdById'],
        where: { organizationId, categoryId: { in: leafIds }, date: { gte: from, lte: to } },
        _count: { _all: true },
      }),
      // 기간 밖까지 본다. leafIds가 그 회계연도 사업으로 이미 한정돼 있어 범위는 닫혀 있다.
      prisma.performanceRecord.groupBy({
        by: ['createdById'],
        where: { organizationId, categoryId: { in: leafIds } },
        _max: { createdAt: true },
      }),
    ]);
    const countById = new Map(grouped.map((g) => [g.createdById, g._count._all]));
    const lastById = new Map(lastInputs.map((g) => [g.createdById, g._max.createdAt]));

    // 담당(권한)과 강사(수업 진행자) 중 하나라도 걸리면 그 사람의 사업으로 센다.
    const assignedById = new Map<string, number>();
    const uninputById = new Map<string, number>();
    const tally = (map: Map<string, number>, ids: string[]) => {
      for (const id of new Set(ids)) map.set(id, (map.get(id) ?? 0) + 1);
    };
    for (const l of leaves) tally(assignedById, [...l.assignedUserIds, ...l.instructorUserIds]);
    for (const l of uninputLeaves) tally(uninputById, [...l.assignedUserIds, ...l.instructorUserIds]);

    const employees = await prisma.user.findMany({
      where: {
        organizationId,
        status: 'active',
        // 관리자도 실적을 넣는다 — 빼면 직원이 모두 관리자인 기관에서 표가 통째로 빈다.
        role: { in: ['admin', 'teamLeader', 'employee', 'instructor', 'nutritionist'] },
        ...(role === 'teamLeader' ? { teamId } : {}),
      },
      select: { id: true, name: true, role: true },
    });
    employeeActivity = employees
      .map((e) => ({
        id: e.id,
        name: e.name,
        role: e.role,
        count: countById.get(e.id) ?? 0,
        assignedCount: assignedById.get(e.id) ?? 0,
        uninputCount: uninputById.get(e.id) ?? 0,
        lastInputAt: lastById.get(e.id)?.toISOString() ?? null,
      }))
      // 손이 가야 하는 사람이 위로 — 미입력 담당이 많은 순, 그다음 입력이 적은 순.
      .sort((a, b) =>
        b.uninputCount - a.uninputCount
        || a.count - b.count
        || a.name.localeCompare(b.name, 'ko'));
  }

  return { recentRecords, uninputCategories, employeeActivity };
}
