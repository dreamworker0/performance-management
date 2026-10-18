import { prisma } from '../lib/prisma.js';
import { createId } from '@paralleldrive/cuid2';
import type { Prisma } from '@prisma/client';
import { assertBulkRowLimit, BULK_TX_OPTIONS } from '../lib/bulkLimits.js';
import { recordCategoryDeletion } from './performanceChangeLogService.js';
import { assertCategoryAssigneesInOrg } from './categoryService.js';

export interface BulkRow {
  names: string[];
  isActive?: boolean;
  isPaid?: boolean | null;
  targetCount?: number | null;
  targetUniquePeople?: number | null;
  targetTotalPeople?: number | null;
  assignedUserIds?: string[];
  assignedTeamIds?: string[];
}

export interface BulkResult {
  totalRows: number;
  successCount: number;
  skippedCount: number;
  updatedCount: number;
  failedCount: number;
  pathNodesCreated: number;
  success: Array<{ row: number; id: string; name: string; path: string; action: 'create' | 'skip' | 'update' }>;
  failed: Array<{ row: number; name: string; reason: string }>;
}

/**
 * 카테고리를 메모리 상에서 트리 검증 후 대량 벌크 인서트하는 고성능 일괄 생성 서비스
 * mode:
 *  - 'create'(기본): 이미 있는 경로는 건너뛴다.
 *  - 'upsert': 이미 있는 leaf 경로는 메타데이터(목표치·무료유료·활성)를 덮어쓴다(추경 일괄 수정용).
 */
export async function bulkRegisterCategories(
  organizationId: string,
  year: number,
  rows: BulkRow[],
  maxLevel: number,
  mode: 'create' | 'upsert' = 'create'
): Promise<BulkResult> {
  assertBulkRowLimit(rows.length, '사업');
  // 행 하나라도 다른 기관 담당자가 있으면 요청 전체를 거절한다 — 화면은 자기 기관 직원 목록에서만
  // 고르므로, 섞여 들어왔다면 조작된 요청이다.
  await assertCategoryAssigneesInOrg(organizationId, {
    userIds: rows.flatMap((r) => r.assignedUserIds ?? []),
    teamIds: rows.flatMap((r) => r.assignedTeamIds ?? []),
  });
  // 1. 해당 연도의 모든 기존 카테고리 일괄 로드 (단 1회의 쿼리)
  const existingList = await prisma.category.findMany({
    where: { organizationId, fiscalYear: year }
  });

  // 메모리 맵 구축: path -> 카테고리 단편 정보
  const pathMap = new Map<string, { id: string; isLeaf: boolean; name: string; path: string }>();
  for (const item of existingList) {
    pathMap.set(item.path, { id: item.id, isLeaf: item.isLeaf, name: item.name, path: item.path });
  }

  const success: BulkResult['success'] = [];
  const failed: BulkResult['failed'] = [];
  let skippedCount = 0;
  let pathNodesCreated = 0;
  // upsert 모드에서 기존 leaf에 덮어쓸 메타데이터 (경로별 개별 값이라 개별 update)
  const updatesToApply: Array<{ id: string; data: Prisma.CategoryUpdateManyMutationInput }> = [];

  // 트랜잭션에서 최종 삽입할 신규 카테고리 목록
  const newCategoriesToInsert: Prisma.CategoryCreateManyInput[] = [];
  // isLeaf를 true -> false로 업데이트해야 할 기존 ID 목록
  const existingIdsToUpdateLeaf: Set<string> = new Set();

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;
    const rowNo = i + 1;

    const names = row.names.map((s) => s.trim());
    let blankSeen = false;
    let valid = true;
    for (const n of names) {
      if (!n) blankSeen = true;
      else if (blankSeen) { valid = false; break; }
    }
    const trimmedNames = names.filter((n) => n);

    if (!valid) {
      failed.push({ row: rowNo, name: trimmedNames[0] ?? '(빈 행)', reason: '중간 단계가 비어 있습니다.' });
      continue;
    }
    if (trimmedNames.length === 0) {
      failed.push({ row: rowNo, name: '(빈 행)', reason: '대분류 이름이 필요합니다.' });
      continue;
    }
    if (trimmedNames.length > maxLevel) {
      failed.push({ row: rowNo, name: trimmedNames[0]!, reason: `${maxLevel}단계까지만 허용됩니다.` });
      continue;
    }

    const segments: string[] = [];
    const pathList: string[] = [];
    for (const n of trimmedNames) {
      segments.push(n);
      pathList.push(`/${segments.join('/')}`);
    }

    const leafPath = pathList[pathList.length - 1]!;
    const leafName = trimmedNames[trimmedNames.length - 1]!;

    try {
      // 1. 이미 메모리에 존재하는 경로인지 검사
      const existingInMap = pathMap.get(leafPath);
      if (existingInMap) {
        if (!existingInMap.isLeaf) {
          failed.push({ row: rowNo, name: leafName, reason: '같은 경로에 하위 항목이 있는 노드가 이미 있습니다.' });
          continue;
        }
        // upsert 모드: 값이 채워진 칸만 덮어쓴다(빈 칸=변경 안 함). 바뀔 값이 없으면 건너뜀.
        if (mode === 'upsert') {
          const data: Prisma.CategoryUpdateManyMutationInput = {};
          if (row.isActive !== undefined) data.isActive = row.isActive;
          if (row.isPaid !== undefined) data.isPaid = row.isPaid;
          if (row.targetCount !== undefined) data.targetCount = row.targetCount;
          if (row.targetUniquePeople !== undefined) data.targetUniquePeople = row.targetUniquePeople;
          if (row.targetTotalPeople !== undefined) data.targetTotalPeople = row.targetTotalPeople;
          if (row.assignedUserIds !== undefined) data.assignedUserIds = row.assignedUserIds;
          if (row.assignedTeamIds !== undefined) data.assignedTeamIds = row.assignedTeamIds;
          if (Object.keys(data).length > 0) {
            updatesToApply.push({ id: existingInMap.id, data });
            success.push({ row: rowNo, id: existingInMap.id, name: existingInMap.name, path: existingInMap.path, action: 'update' });
            continue;
          }
        }
        skippedCount++;
        success.push({ row: rowNo, id: existingInMap.id, name: existingInMap.name, path: existingInMap.path, action: 'skip' });
        continue;
      }

      // 같은 부모 아래 같은 이름 = 같은 전체 경로 → 위 1번(경로 존재) 검사에서 이미 처리된다.
      // 부모·계층이 다르면 같은 이름을 허용하므로 별도 이름 전역 중복 검사는 두지 않는다.

      // 2. 경로 단계별 순차 탐색 및 가상 생성
      let parentId: string | null = null;
      let lastNodeId = '';

      for (let level = 1; level <= trimmedNames.length; level++) {
        const path = pathList[level - 1]!;
        const name = trimmedNames[level - 1]!;
        const isLeafLevel = level === trimmedNames.length;

        const found = pathMap.get(path);

        if (found) {
          parentId = found.id;
          lastNodeId = found.id;
          
          // 중간 노드가 되었는데, 기존에 leaf였던 경우 -> isLeaf를 false로 메모리 상 변경 예정
          if (!isLeafLevel && found.isLeaf) {
            found.isLeaf = false;
            // 신규 가상 생성 대상이 아니라 기존 DB 로드 대상이었다면 업데이트 목록에 추가
            if (!newCategoriesToInsert.some((c) => c.id === found.id)) {
              existingIdsToUpdateLeaf.add(found.id);
            }
          }
          continue;
        }

        // 메모리에 없으므로 애플리케이션 레벨에서 즉각 ID(CUID) 생성 및 가상 인서트 등록
        const newId = createId();
        const newNodeData = {
          id: newId,
          organizationId,
          fiscalYear: year,
          parentId,
          name,
          level,
          path,
          isLeaf: isLeafLevel,
          isActive: isLeafLevel ? row.isActive ?? true : true,
          isPaid: isLeafLevel ? row.isPaid ?? null : null,
          targetCount: isLeafLevel ? row.targetCount ?? null : null,
          targetUniquePeople: isLeafLevel ? row.targetUniquePeople ?? null : null,
          targetTotalPeople: isLeafLevel ? row.targetTotalPeople ?? null : null,
          // 담당은 실제 사업 단위(leaf)에만 붙인다 — 경로 중간 노드는 비워 둔다.
          assignedUserIds: isLeafLevel ? row.assignedUserIds ?? [] : [],
          assignedTeamIds: isLeafLevel ? row.assignedTeamIds ?? [] : [],
          createdAt: new Date(),
          updatedAt: new Date()
        };

        newCategoriesToInsert.push(newNodeData);
        pathNodesCreated++;

        // 메모리 맵에 즉시 반영하여 이후 루프에서 참조할 수 있도록 전파
        pathMap.set(path, { id: newId, isLeaf: isLeafLevel, name, path });
        
        parentId = newId;
        lastNodeId = newId;
      }

      success.push({ row: rowNo, id: lastNodeId, name: leafName, path: leafPath, action: 'create' });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      failed.push({ row: rowNo, name: leafName, reason: message });
    }
  }

  // 5. 단일 트랜잭션에서 실제 쿼리들 배치 일괄 처리
  if (newCategoriesToInsert.length > 0 || existingIdsToUpdateLeaf.size > 0 || updatesToApply.length > 0) {
    await prisma.$transaction(async (tx) => {
      // 5-1. 기존 leaf 노드들의 isLeaf 갱신 (단 1회 쿼리)
      if (existingIdsToUpdateLeaf.size > 0) {
        await tx.category.updateMany({
          where: { id: { in: Array.from(existingIdsToUpdateLeaf) }, organizationId },
          data: { isLeaf: false }
        });
      }

      // 5-2. 신규 노드 대량 벌크 인서트 (단 1회 쿼리)
      if (newCategoriesToInsert.length > 0) {
        await tx.category.createMany({
          data: newCategoriesToInsert
        });
      }

      // 5-3. upsert 모드: 기존 leaf 메타데이터 덮어쓰기 (경로별 값이 달라 개별 update)
      for (const u of updatesToApply) {
        await tx.category.updateMany({
          where: { id: u.id, organizationId },
          data: u.data
        });
      }
    }, BULK_TX_OPTIONS);
  }

  return {
    totalRows: rows.length,
    successCount: success.length,
    skippedCount,
    updatedCount: updatesToApply.length,
    failedCount: failed.length,
    pathNodesCreated,
    success,
    failed
  };
}

export interface BulkDeleteResult {
  requestedCount: number;
  deletedCount: number;
  skippedCount: number;
  deleted: string[];
  skipped: Array<{ id: string; name: string; reason: string }>;
}

/**
 * 사업(카테고리) 여러 개를 한 번에 삭제한다.
 * - 하위 항목이 있는 노드, 실적·출석부 등록명단이 걸린 노드는 건너뛰고 사유를 리턴한다(실적 유실 방지).
 * - 삭제 후 자식이 모두 사라진 상위 노드는 isLeaf를 재계산한다(빈 상위 노드 자체는 남긴다 — 단일 삭제와 동일).
 * 개별 DELETE N회 대신 집계 쿼리로 한 번에 판정해 대량 삭제 성능을 확보한다.
 */
export async function bulkDeleteCategories(
  organizationId: string,
  ids: string[],
  /** 넘기면 실적 변경 이력에 사업마다 한 줄씩 삭제를 남긴다(routes/categories.ts). */
  actorUid?: string,
): Promise<BulkDeleteResult> {
  const uniqueIds = Array.from(new Set(ids));
  if (uniqueIds.length === 0) {
    return { requestedCount: 0, deletedCount: 0, skippedCount: 0, deleted: [], skipped: [] };
  }

  // 1. 대상 노드 로드 (org 격리)
  const targets = await prisma.category.findMany({
    where: { id: { in: uniqueIds }, organizationId },
    select: { id: true, name: true, parentId: true },
  });
  const foundMap = new Map(targets.map((t) => [t.id, t]));

  // 2. 하위 항목이 있는 노드 (parentId가 대상에 포함)
  const childGroups = await prisma.category.groupBy({
    by: ['parentId'],
    where: { parentId: { in: uniqueIds }, organizationId },
    _count: { _all: true },
  });
  const hasChildren = new Set(
    childGroups.map((g) => g.parentId).filter((p): p is string => !!p)
  );

  // 3. 실적이 걸린 노드
  const recGroups = await prisma.performanceRecord.groupBy({
    by: ['categoryId'],
    where: { categoryId: { in: uniqueIds }, organizationId },
    _count: { _all: true },
  });
  const hasRecords = new Set(recGroups.map((g) => g.categoryId));

  // 4. 출석부 등록명단이 걸린 노드
  const enrGroups = await prisma.programEnrollment.groupBy({
    by: ['categoryId'],
    where: { categoryId: { in: uniqueIds }, organizationId },
    _count: { _all: true },
  });
  const hasEnrollments = new Set(enrGroups.map((g) => g.categoryId));

  const deletable: string[] = [];
  const skipped: BulkDeleteResult['skipped'] = [];

  for (const id of uniqueIds) {
    const found = foundMap.get(id);
    if (!found) {
      skipped.push({ id, name: id, reason: '이미 삭제되었거나 찾을 수 없습니다.' });
      continue;
    }
    if (hasChildren.has(id)) {
      skipped.push({ id, name: found.name, reason: '하위 항목이 있어 삭제할 수 없습니다.' });
      continue;
    }
    if (hasRecords.has(id)) {
      skipped.push({ id, name: found.name, reason: '등록된 실적이 있어 삭제할 수 없습니다.' });
      continue;
    }
    if (hasEnrollments.has(id)) {
      skipped.push({ id, name: found.name, reason: '출석부 등록 명단이 있어 삭제할 수 없습니다.' });
      continue;
    }
    deletable.push(id);
  }

  if (deletable.length > 0) {
    // 삭제 대상의 부모 집합 (삭제 후 isLeaf 재계산용)
    const parentIds = Array.from(
      new Set(
        deletable
          .map((id) => foundMap.get(id)?.parentId)
          .filter((p): p is string => !!p)
      )
    );

    // 사업별로 영구 정리될 (이미 삭제된) 실적 수 — 변경 이력에 사업마다 건수를 남긴다.
    const purgedByCategory = new Map<string, number>();

    await prisma.$transaction(async (tx) => {
      // deletedAt 을 명시하면 soft delete 확장이 덮어쓰지 않는다(lib/prisma.ts escape hatch).
      const purgeGroups = await tx.performanceRecord.groupBy({
        by: ['categoryId'],
        where: { organizationId, categoryId: { in: deletable }, deletedAt: { not: null } },
        _count: { _all: true },
      });
      for (const g of purgeGroups) purgedByCategory.set(g.categoryId, g._count._all);

      // soft delete된 실적은 위 groupBy(deletedAt: null 자동 주입)에 잡히지 않지만 행은 남아 있어
      // categoryId FK가 사업 삭제를 막는다. 단일 삭제(categoryService)와 같이 함께 하드 삭제한다.
      await tx.performanceRecord.deleteMany({
        where: { organizationId, categoryId: { in: deletable } },
      });
      await tx.category.deleteMany({ where: { id: { in: deletable }, organizationId } });

      if (parentIds.length > 0) {
        // 삭제 후에도 자식이 남아 있는 부모
        const remaining = await tx.category.groupBy({
          by: ['parentId'],
          where: { parentId: { in: parentIds }, organizationId },
          _count: { _all: true },
        });
        const stillHasChild = new Set(
          remaining.map((g) => g.parentId).filter((p): p is string => !!p)
        );
        const nowEmpty = parentIds.filter((p) => !stillHasChild.has(p));
        if (nowEmpty.length > 0) {
          await tx.category.updateMany({
            where: { id: { in: nowEmpty }, organizationId },
            data: { isLeaf: true },
          });
        }
      }
    }, BULK_TX_OPTIONS);

    // 삭제가 끝난 뒤에 사업마다 한 줄씩 남긴다(사업 이름으로 찾을 수 있게). 실패는 삼킨다.
    if (actorUid) {
      for (const id of deletable) {
        await recordCategoryDeletion(
          organizationId,
          actorUid,
          { id, name: foundMap.get(id)?.name ?? id },
          purgedByCategory.get(id) ?? 0,
        );
      }
    }
  }

  return {
    requestedCount: uniqueIds.length,
    deletedCount: deletable.length,
    skippedCount: skipped.length,
    deleted: deletable,
    skipped,
  };
}

export interface CategoryMetaPatch {
  isActive?: boolean;
  isPaid?: boolean | null;
  targetCount?: number | null;
  targetUniquePeople?: number | null;
  targetTotalPeople?: number | null;
  /**
   * 담당자 일괄 지정 방식.
   * - replace: 선택한 담당자로 덮어쓴다
   * - add: 기존 담당자에 더한다(중복 제거)
   * - clear: 담당자를 모두 비운다(= 전원 입력 가능)
   * 지정하지 않으면 담당자는 건드리지 않는다.
   */
  assigneeMode?: 'replace' | 'add' | 'clear';
  assignedUserIds?: string[];
  assignedTeamIds?: string[];
  instructorUserIds?: string[];
}

/**
 * 선택한 사업(leaf) 여러 개에 같은 메타데이터를 일괄 적용한다.
 * - patch에 명시된 필드만 반영(미지정 필드는 건드리지 않음).
 * - 모든 대상에 동일 값이므로 updateMany 한 번으로 처리한다.
 * - 트리 골격(비-leaf)은 대상에서 제외하고 organizationId로 격리한다.
 */
export async function bulkUpdateCategoryMeta(
  organizationId: string,
  ids: string[],
  patch: CategoryMetaPatch
): Promise<{ updatedCount: number }> {
  const uniqueIds = Array.from(new Set(ids));

  // clear 는 비우기만 하고, 방식 미지정이면 담당자 배열을 쓰지 않는다.
  if (patch.assigneeMode === 'replace' || patch.assigneeMode === 'add') {
    await assertCategoryAssigneesInOrg(organizationId, {
      userIds: [...(patch.assignedUserIds ?? []), ...(patch.instructorUserIds ?? [])],
      teamIds: patch.assignedTeamIds,
    });
  }

  const data: Prisma.CategoryUpdateManyMutationInput = {};
  if (patch.isActive !== undefined) data.isActive = patch.isActive;
  if (patch.isPaid !== undefined) data.isPaid = patch.isPaid;
  if (patch.targetCount !== undefined) data.targetCount = patch.targetCount;
  if (patch.targetUniquePeople !== undefined) data.targetUniquePeople = patch.targetUniquePeople;
  if (patch.targetTotalPeople !== undefined) data.targetTotalPeople = patch.targetTotalPeople;

  // 담당자 — 방식에 따라 덮어쓰기/비우기는 data에 싣고, 더하기는 아래에서 따로 처리한다.
  const mode = patch.assigneeMode;
  if (mode === 'replace') {
    data.assignedUserIds = patch.assignedUserIds ?? [];
    data.assignedTeamIds = patch.assignedTeamIds ?? [];
    data.instructorUserIds = patch.instructorUserIds ?? [];
  } else if (mode === 'clear') {
    data.assignedUserIds = [];
    data.assignedTeamIds = [];
    data.instructorUserIds = [];
  }

  const isAddMode = mode === 'add';
  if (uniqueIds.length === 0 || (Object.keys(data).length === 0 && !isAddMode)) {
    return { updatedCount: 0 };
  }

  if (isAddMode) {
    // 기존 담당자에 더하는 방식은 행마다 결과가 달라 updateMany로는 표현할 수 없다.
    // 사업 수만큼 UPDATE를 보내면(수백 건) DB 왕복이 그만큼 늘어나므로,
    // PostgreSQL 배열 합집합으로 한 번에 처리한다.
    const addUsers = patch.assignedUserIds ?? [];
    const addTeams = patch.assignedTeamIds ?? [];
    const addInstructors = patch.instructorUserIds ?? [];
    const result = await prisma.$executeRaw`
      UPDATE "categories"
      SET
        "assignedUserIds" = ARRAY(SELECT DISTINCT unnest("assignedUserIds" || ${addUsers}::text[])),
        "assignedTeamIds" = ARRAY(SELECT DISTINCT unnest("assignedTeamIds" || ${addTeams}::text[])),
        "instructorUserIds" = ARRAY(SELECT DISTINCT unnest("instructorUserIds" || ${addInstructors}::text[]))
      WHERE "id" = ANY(${uniqueIds}::text[])
        AND "organizationId" = ${organizationId}
        AND "isLeaf" = true
    `;

    // 담당자 외 항목(목표치·활성 등)을 같이 바꾸는 경우 한 번 더 태운다.
    if (Object.keys(data).length > 0) {
      await prisma.category.updateMany({
        where: { id: { in: uniqueIds }, organizationId, isLeaf: true },
        data,
      });
    }
    return { updatedCount: result };
  }

  const result = await prisma.category.updateMany({
    where: { id: { in: uniqueIds }, organizationId, isLeaf: true },
    data,
  });
  return { updatedCount: result.count };
}
