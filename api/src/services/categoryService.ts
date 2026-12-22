import { prisma } from '../lib/prisma.js';
import { checkCategoryAccess, scopeCategoriesForRole } from '../middleware/auth.js';
import type { Role } from '../middleware/auth.js';
import { computeProgress } from '../lib/computeProgress.js';
import { recordCategoryDeletion } from './performanceChangeLogService.js';

/**
 * 사업 담당자 배열(담당 직원·담당 팀·강사)이 모두 이 기관 소속인지 확인한다. 아니면 400.
 *
 * 담당자 배열은 외래키가 아니라 문자열 배열이라 DB 가 막아 주지 않는다 — 다른 기관 직원 id 가
 * 들어가면 그 직원의 담당 범위(scopeCategoriesForRole)에 남의 기관 사업이 섞일 수 있었다
 * (2026-10-17 권한 감사 #7). 빈 배열·미지정은 조회하지 않는다.
 */
export async function assertCategoryAssigneesInOrg(
  organizationId: string,
  input: { userIds?: readonly string[]; teamIds?: readonly string[] },
): Promise<void> {
  const userIds = Array.from(new Set(input.userIds ?? []));
  const teamIds = Array.from(new Set(input.teamIds ?? []));
  const [users, teams] = await Promise.all([
    userIds.length > 0
      ? prisma.user.findMany({ where: { id: { in: userIds }, organizationId }, select: { id: true } })
      : [],
    teamIds.length > 0
      ? prisma.team.findMany({ where: { id: { in: teamIds }, organizationId }, select: { id: true } })
      : [],
  ]);
  if (users.length !== userIds.length || teams.length !== teamIds.length) {
    throw Object.assign(new Error('담당 직원·팀은 같은 기관 소속만 지정할 수 있습니다.'), { status: 400 });
  }
}

export async function getCategoryTree(
  organizationId: string,
  year: number,
  role: Role,
  uid: string,
  myScope: boolean,
  teamId?: string | null,
) {
  // myScope=true는 "내가 입력할 수 있는 사업"을 뜻한다. 관리자·슈퍼관리자는 배정과
  // 무관하게 전체에 쓸 수 있으므로(canAccessScopedCategory가 admin을 통과시킨다)
  // 목록도 좁히지 않는다. 예전에는 역할을 instructor로 강등해, 남에게 배정한 사업이
  // 관리자 본인의 실적 입력 목록에서 사라졌다 — 저장은 되는데 고를 수 없는 상태였다.
  // 팀장·강사는 그대로 담당(팀) 범위를 유지한다.
  const isOrgAdmin = role === 'admin' || role === 'superAdmin';
  const scopedRole: Role = myScope && !isOrgAdmin ? 'instructor' : role;
  const scope = await scopeCategoriesForRole(organizationId, scopedRole, uid, year, teamId);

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

  await assertCategoryAssigneesInOrg(organizationId, {
    userIds: [...(data.assignedUserIds ?? []), ...(data.instructorUserIds ?? [])],
    teamIds: data.assignedTeamIds,
  });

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
      // ⚠️ 정수 인자는 Prisma가 bigint로 바인딩하는데 Postgres엔
      // substring(varchar, bigint) 오버로드가 없어 42883 오류가 난다 → ::int 캐스트 필수.
      // LIKE 대신 LEFT 비교 — 이름의 '_'·'%'가 와일드카드로 먹혀 다른 사업의 후손까지
      // 바뀌는 일을 막는다(categoryMoveService와 같은 방식). 길이는 글자(코드 포인트) 단위.
      const oldPrefix = `${oldPath}/`;
      await tx.$executeRaw`
        UPDATE categories
        SET path = ${newPath} || SUBSTRING(path FROM ${Array.from(oldPath).length + 1}::int)
        WHERE "organizationId" = ${organizationId}
          AND "fiscalYear" = ${existing.fiscalYear}
          AND LEFT(path, ${Array.from(oldPrefix).length}::int) = ${oldPrefix}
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

/** actorUid 를 넘기면 실적 변경 이력에 사업 삭제를 남긴다(routes/categories.ts). */
export async function deleteCategoryNode(organizationId: string, id: string, actorUid?: string) {
  const existing = await prisma.category.findFirst({ where: { id, organizationId } });
  if (!existing) {
    throw Object.assign(new Error('카테고리를 찾을 수 없습니다.'), { status: 404 });
  }

  const childCount = await prisma.category.count({ where: { parentId: id, organizationId } });
  if (childCount > 0) {
    throw Object.assign(new Error('하위 항목이 있어 삭제할 수 없습니다.'), { status: 409 });
  }

  // 실적·출석부 등록 명단이 걸린 사업은 삭제하지 않는다.
  // FK(performance_records_categoryId_fkey / program_enrollments_categoryId_fkey)가 막아
  // 그냥 지우면 500이 나므로, 실적 유실 방지 겸 409로 미리 되돌린다.
  // (performanceRecord는 soft delete 모델이라 count에 deletedAt: null이 자동 주입된다 — 활성분만 센다)
  const [performanceCount, enrollmentCount] = await Promise.all([
    prisma.performanceRecord.count({ where: { organizationId, categoryId: id } }),
    prisma.programEnrollment.count({ where: { organizationId, categoryId: id } }),
  ]);
  if (performanceCount > 0) {
    throw Object.assign(new Error('등록된 실적이 있어 삭제할 수 없습니다. 실적을 먼저 삭제해 주세요.'), {
      status: 409,
      performanceCount,
    });
  }
  if (enrollmentCount > 0) {
    throw Object.assign(new Error('출석부 등록 명단이 있어 삭제할 수 없습니다. 명단을 먼저 비워 주세요.'), {
      status: 409,
      enrollmentCount,
    });
  }

  let purgedRecordCount = 0;
  try {
    await prisma.$transaction(async (tx) => {
      // soft delete된 실적은 위 count에 잡히지 않지만 행은 남아 있어 categoryId FK가 사업 삭제를 막는다.
      // 사업 자체를 하드 삭제하는 자리라 남겨도 감사 가치가 없으므로 같은 트랜잭션에서 함께 정리한다.
      // deleteMany는 soft delete 읽기 확장 대상이 아니므로 삭제분까지 실제로 지워진다.
      const purged = await tx.performanceRecord.deleteMany({
        where: { organizationId, categoryId: id }
      });
      purgedRecordCount = purged.count;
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
  } catch (err: unknown) {
    // 위 검사와 삭제 사이에 다른 사용자가 실적·명단을 넣으면 FK가 걸린다(P2003).
    // 500(Sentry)으로 새지 않게 재시도 가능한 409로 바꾼다.
    if (err && typeof err === 'object' && 'code' in err && (err as { code: unknown }).code === 'P2003') {
      throw Object.assign(
        new Error('방금 실적 또는 출석부 명단이 등록돼 삭제할 수 없습니다. 새로고침 후 다시 시도해 주세요.'),
        { status: 409 }
      );
    }
    throw err;
  }

  // 삭제가 끝난 뒤에 남긴다. 기록 실패는 삭제를 막지 않는다.
  if (actorUid) {
    await recordCategoryDeletion(organizationId, actorUid, { id, name: existing.name }, purgedRecordCount);
  }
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
