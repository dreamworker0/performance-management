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

  let employeeActivity: Array<{ id: string; name: string; role: string; count: number }> = [];
  if (role !== 'instructor') {
    const grouped = await prisma.performanceRecord.groupBy({
      by: ['createdById'],
      where: { organizationId, categoryId: { in: leafIds }, date: { gte: from, lte: to } },
      _count: { _all: true },
    });
    const countById = new Map(grouped.map((g) => [g.createdById, g._count._all]));
    const employees = await prisma.user.findMany({
      where: {
        organizationId,
        status: 'active',
        role: { in: ['teamLeader', 'employee', 'instructor', 'nutritionist'] },
        ...(role === 'teamLeader' ? { teamId } : {}),
      },
      select: { id: true, name: true, role: true },
    });
    employeeActivity = employees
      .map((e) => ({ id: e.id, name: e.name, role: e.role, count: countById.get(e.id) ?? 0 }))
      .sort((a, b) => a.count - b.count || a.name.localeCompare(b.name));
  }

  return { recentRecords, uninputCategories, employeeActivity };
}
