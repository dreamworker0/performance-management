import { prisma } from '../lib/prisma.js';
import { checkCategoryAccess, scopeCategoriesForRole } from '../middleware/auth.js';
import type { Role } from '../middleware/auth.js';
import { computeProgress } from '../lib/computeProgress.js';

export async function getCategoryTree(
  organizationId: string,
  year: number,
  role: Role,
  uid: string,
  myScope: boolean
) {
  let scope: Record<string, unknown>;
  if (myScope) {
    scope = await scopeCategoriesForRole(organizationId, 'instructor', uid, year);
  } else {
    scope = await scopeCategoriesForRole(organizationId, role, uid, year);
  }

  return await prisma.category.findMany({
    where: { organizationId, fiscalYear: year, ...scope },
    orderBy: [{ level: 'asc' }, { path: 'asc' }],
  });
}

export async function getCategoryById(organizationId: string, id: string) {
  const category = await prisma.category.findFirst({ where: { id, organizationId } });
  if (!category) {
    throw Object.assign(new Error('카테고리를 찾을 수 없습니다.'), { status: 404 });
  }
  return category;
}

export async function getCategoryProgress(organizationId: string, id: string, role: Role, uid: string, yearQuery?: string) {
  const cat = await checkCategoryAccess(id, organizationId, role, uid);
  const year = parseInt(yearQuery ?? String(cat.fiscalYear), 10);
  if (!year || year < 2000 || year > 2100) {
    throw Object.assign(new Error('year 파라미터가 유효하지 않습니다.'), { status: 400 });
  }
  return await computeProgress(organizationId, id, year);
}

export async function createCategoryNode(
  organizationId: string,
  year: number,
  data: { parentId?: string | null; name: string }
) {
  let level = 1;
  let path = `/${data.name}`;
  let parent = null;
  
  const policy = await prisma.categoryYearPolicy.findUnique({
    where: { organizationId_fiscalYear: { organizationId, fiscalYear: year } },
  });
  const maxLevel = policy?.levelLabels.length ?? 4;

  if (data.parentId) {
    parent = await prisma.category.findFirst({ where: { id: data.parentId, organizationId } });
    if (!parent) {
      throw Object.assign(new Error('상위 항목을 찾을 수 없습니다.'), { status: 404 });
    }
    if (parent.fiscalYear !== year) {
      throw Object.assign(new Error('상위 항목과 회계연도가 일치하지 않습니다.'), { status: 400 });
    }
    if (parent.level >= maxLevel) {
      throw Object.assign(new Error(`${maxLevel}단계까지만 생성할 수 있습니다.`), { status: 400 });
    }
    level = parent.level + 1;
    path = `${parent.path}/${data.name}`;
  }

  // 새 노드는 항상 leaf로 시작 → 같은 부모 아래에서만 leaf 이름 중복 차단.
  // (부모·계층이 다르면 같은 이름 허용 — 서로 다른 사업의 "간식비"·"강사료" 등)
  const dupLeaf = await prisma.category.findFirst({
    where: {
      organizationId,
      fiscalYear: year,
      isLeaf: true,
      name: data.name,
      parentId: data.parentId ?? null,
    },
    select: { path: true },
  });
  if (dupLeaf) {
    throw Object.assign(new Error(`같은 상위 항목 아래에 같은 이름의 사업 단위가 이미 있습니다: ${dupLeaf.path}`), { status: 409 });
  }

  return await prisma.$transaction(async (tx) => {
    const node = await tx.category.create({
      data: {
        organizationId,
        fiscalYear: year,
        parentId: data.parentId ?? null,
        name: data.name,
        level,
        path,
        isLeaf: true,
      },
    });
    if (parent && parent.isLeaf) {
      await tx.category.updateMany({
        where: { id: parent.id, organizationId },
        data: { isLeaf: false }
      });
    }
    return node;
  });
}

export interface CategoryUpdateInput {
  name?: string;
  isActive?: boolean;
  targetCount?: number | null;
  targetUniquePeople?: number | null;
  targetTotalPeople?: number | null;
  isPaid?: boolean | null;
  assignedUserIds?: string[];
  assignedTeamIds?: string[];
  instructorUserIds?: string[];
  isMealService?: boolean;
}

export async function updateCategoryNode(
  organizationId: string,
  id: string,
  role: Role,
  uid: string,
  data: CategoryUpdateInput
) {
  const existing = await prisma.category.findFirst({ where: { id, organizationId } });
  if (!existing) {
    throw Object.assign(new Error('카테고리를 찾을 수 없습니다.'), { status: 404 });
  }

  // 팀장 가드: 자기 팀 사업(leaf)의 메타만 수정 가능
  if (role === 'teamLeader') {
    await checkCategoryAccess(id, organizationId, role, uid);
    if (!existing.isLeaf) {
      throw Object.assign(new Error('사업 단위(leaf)만 수정할 수 있습니다.'), { status: 403 });
    }
    if (data.name !== undefined || data.assignedTeamIds !== undefined) {
      throw Object.assign(new Error('이름 변경·팀 배정은 관리자만 할 수 있습니다.'), { status: 403 });
    }
  }

  const cleanData = { ...data };
  delete cleanData.name;

  if (data.name && data.name !== existing.name) {
    if (existing.isLeaf) {
      // 같은 상위 항목(parentId) 아래에서만 중복 차단.
      const dupLeaf = await prisma.category.findFirst({
        where: {
          organizationId,
          fiscalYear: existing.fiscalYear,
          isLeaf: true,
          name: data.name,
          parentId: existing.parentId,
          NOT: { id },
        },
        select: { path: true },
      });
      if (dupLeaf) {
        throw Object.assign(new Error(`같은 상위 항목 아래에 같은 이름의 사업 단위가 이미 있습니다: ${dupLeaf.path}`), { status: 409 });
      }
    }

    const oldPath = existing.path;
    const parentPath = oldPath.substring(0, oldPath.lastIndexOf('/'));
    const newPath = `${parentPath}/${data.name}`;

    return await prisma.$transaction(async (tx) => {
      await tx.category.updateMany({
        where: { id, organizationId },
        data: { name: data.name, path: newPath, ...cleanData },
      });
      // 후손 path 일괄 갱신 — 같은 회계연도 안에서만.
      // ⚠️ ${oldPath.length + 1}은 Prisma가 bigint로 바인딩하는데 Postgres엔
      // substring(varchar, bigint) 오버로드가 없어 42883 오류가 난다 → ::int 캐스트 필수.
      await tx.$executeRaw`
        UPDATE categories
        SET path = ${newPath} || SUBSTRING(path FROM ${oldPath.length + 1}::int)
        WHERE "organizationId" = ${organizationId}
          AND "fiscalYear" = ${existing.fiscalYear}
          AND path LIKE ${oldPath + '/%'}
      `;
      return await tx.category.findFirst({ where: { id, organizationId } });
    });
  } else {
    await prisma.category.updateMany({
      where: { id, organizationId },
      data: cleanData
    });
    return await prisma.category.findFirst({ where: { id, organizationId } });
  }
}

export async function deleteCategoryNode(organizationId: string, id: string) {
  const existing = await prisma.category.findFirst({ where: { id, organizationId } });
  if (!existing) {
    throw Object.assign(new Error('카테고리를 찾을 수 없습니다.'), { status: 404 });
  }

  const childCount = await prisma.category.count({ where: { parentId: id, organizationId } });
  if (childCount > 0) {
    throw Object.assign(new Error('하위 항목이 있어 삭제할 수 없습니다.'), { status: 409 });
  }

  await prisma.$transaction(async (tx) => {
    await tx.category.deleteMany({
      where: { id, organizationId }
    });
    if (existing.parentId) {
      const parentId: string = existing.parentId!;
      const siblings = await tx.category.count({ where: { parentId, organizationId } });
      if (siblings === 0) {
        await tx.category.updateMany({
          where: { id: parentId, organizationId },
          data: { isLeaf: true }
        });
      }
    }
  });
}

export async function getAttendanceMatrix(
  organizationId: string,
  id: string,
  role: Role,
  uid: string,
  year: number,
  month: number
) {
  if (!year || !month || month < 1 || month > 12) {
    throw Object.assign(new Error('year·month 파라미터가 필요합니다.'), { status: 400 });
  }

  const category = await checkCategoryAccess(id, organizationId, role, uid);
  if (!category.isLeaf) {
    throw Object.assign(new Error('매트릭스는 사업 단위(leaf)만 지원합니다.'), { status: 400 });
  }

  const from = new Date(Date.UTC(year, month - 1, 1));
  const to = new Date(Date.UTC(year, month, 0));
  const daysInMonth = to.getUTCDate();

  const enrollments = await prisma.programEnrollment.findMany({
    where: { categoryId: id, organizationId },
    include: {
      client: { select: { id: true, clientNumber: true, name: true } },
    },
    orderBy: { client: { name: 'asc' } },
  });

  const records = await prisma.performanceRecord.findMany({
    where: {
      categoryId: id,
      organizationId,
      recordType: { in: ['INDIVIDUAL', 'ATTENDANCE'] },
      date: { gte: from, lte: to },
    },
    select: { clientId: true, date: true },
  });

  const cellMap = new Map<string, Set<number>>();
  records.forEach((rec) => {
    if (!rec.clientId) return;
    const day = new Date(rec.date).getUTCDate();
    if (!cellMap.has(rec.clientId)) cellMap.set(rec.clientId, new Set());
    cellMap.get(rec.clientId)!.add(day);
  });

  const rowsOut = enrollments.map((e) => {
    const days = cellMap.get(e.clientId) ?? new Set<number>();
    const cells: (1 | 0)[] = [];
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push(days.has(d) ? 1 : 0);
    }
    return {
      client: e.client,
      cells,
      rowTotal: days.size,
    };
  });

  const colTotals: number[] = [];
  for (let d = 0; d < daysInMonth; d++) {
    colTotals.push(rowsOut.reduce((sum, r) => sum + r.cells[d], 0));
  }

  return {
    year,
    month,
    daysInMonth,
    rows: rowsOut,
    colTotals,
    grandTotal: colTotals.reduce((a, b) => a + b, 0),
  };
}
