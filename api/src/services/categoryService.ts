import { prisma } from '../lib/prisma.js';
import { createId } from '@paralleldrive/cuid2';
import type { Prisma, Category } from '@prisma/client';
import { checkCategoryAccess, scopeCategoriesForRole } from '../middleware/auth.js';
import type { Role } from '../middleware/auth.js';
import { computeProgress } from '../lib/computeProgress.js';

export interface BulkRow {
  names: string[];
  isActive?: boolean;
  isPaid?: boolean | null;
  targetCount?: number | null;
  targetUniquePeople?: number | null;
  targetTotalPeople?: number | null;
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

  // 같은 batch 안에서 leaf 이름 중복 검출용
  const seenLeafNames = new Set<string>();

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

      // 2. 같은 batch 내 leaf 이름 중복 차단
      if (seenLeafNames.has(leafName)) {
        failed.push({ row: rowNo, name: leafName, reason: '같은 이름의 사업 단위가 동일 일괄 등록 안에 또 있습니다.' });
        continue;
      }

      // 3. DB에 이미 같은 이름의 다른 leaf가 존재하는지 메모리 선 검사 (N+1 쿼리 전면 제거)
      let dupLeafByName = false;
      let dupLeafPath = '';
      for (const item of pathMap.values()) {
        if (item.isLeaf && item.name === leafName) {
          dupLeafByName = true;
          dupLeafPath = item.path;
          break;
        }
      }
      if (dupLeafByName) {
        failed.push({ row: rowNo, name: leafName, reason: `이미 같은 이름의 사업 단위가 있습니다: ${dupLeafPath}` });
        continue;
      }

      // 4. 경로 단계별 순차 탐색 및 가상 생성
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

      seenLeafNames.add(leafName);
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
    });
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

/**
 * 특정 연도의 카테고리 전체 트리를 대상 연도로 고속으로 벌크 복제하는 서비스
 */
export async function copyYearTree(
  organizationId: string,
  fromYear: number,
  toYear: number
): Promise<{ copiedCount: number; toYear: number }> {
  // 1. 대상 년도에 이미 카테고리가 있는지 선 체크 (덮어쓰기 방지)
  const existsTo = await prisma.category.findFirst({
    where: { organizationId, fiscalYear: toYear },
    select: { id: true }
  });
  if (existsTo) {
    throw Object.assign(new Error('대상 년도에 이미 카테고리가 있어 복제할 수 없습니다.'), { status: 409 });
  }

  // 2. 원본 년도의 모든 카테고리를 부모->자식 레벨 순서로 일괄 조회
  const sourceRows = await prisma.category.findMany({
    where: { organizationId, fiscalYear: fromYear },
    orderBy: [{ level: 'asc' }, { path: 'asc' }]
  });
  if (sourceRows.length === 0) {
    throw Object.assign(new Error('원본 년도에 카테고리가 없습니다.'), { status: 404 });
  }

  // 3. 원본 연도의 정책 동반 복사
  const sourcePolicy = await prisma.categoryYearPolicy.findUnique({
    where: { organizationId_fiscalYear: { organizationId, fiscalYear: fromYear } }
  });
  
  const targetLevelLabels = sourcePolicy?.levelLabels ?? ['대분류', '중분류', '소분류', '세목'];

  // 4. 가상 CUID를 발급해 ID 매핑 테이블 구성 및 벌크 인서트 데이터 형성
  const idMap = new Map<string, string>(); // oldId -> newId
  const insertDataList: Prisma.CategoryCreateManyInput[] = [];

  for (const src of sourceRows) {
    const newId = createId();
    idMap.set(src.id, newId);

    const newParentId = src.parentId ? idMap.get(src.parentId) ?? null : null;

    insertDataList.push({
      id: newId,
      organizationId: src.organizationId,
      fiscalYear: toYear,
      parentId: newParentId,
      name: src.name,
      level: src.level,
      path: src.path,
      isLeaf: src.isLeaf,
      isActive: src.isActive,
      targetCount: src.targetCount,
      targetUniquePeople: src.targetUniquePeople,
      targetTotalPeople: src.targetTotalPeople,
      isPaid: src.isPaid,
      sessionLabels: src.sessionLabels,
      extraFieldsDef: src.extraFieldsDef ?? undefined,
      createdAt: new Date(),
      updatedAt: new Date()
    });
  }

  // 5. 단일 트랜잭션 내에서 정책 Upsert 및 카테고리 createMany 벌크 인서트 동시 완수
  await prisma.$transaction(async (tx) => {
    // 5-1. 회계연도 정책 복제
    await tx.categoryYearPolicy.upsert({
      where: { organizationId_fiscalYear: { organizationId, fiscalYear: toYear } },
      create: {
        organizationId,
        fiscalYear: toYear,
        levelLabels: targetLevelLabels
      },
      update: {
        levelLabels: targetLevelLabels
      }
    });

    // 5-2. 카테고리 트리 벌크 생성 (단 1회의 쿼리)
    await tx.category.createMany({
      data: insertDataList
    });
  });

  return { copiedCount: sourceRows.length, toYear };
}

export async function getYearPolicies(organizationId: string) {
  return await prisma.categoryYearPolicy.findMany({
    where: { organizationId },
    orderBy: { fiscalYear: 'desc' },
  });
}

export async function getYearPolicy(organizationId: string, year: number) {
  return await prisma.categoryYearPolicy.findUnique({
    where: { organizationId_fiscalYear: { organizationId, fiscalYear: year } },
  });
}

export async function upsertYearPolicy(organizationId: string, fiscalYear: number, levelLabels: string[]) {
  // 해당 년도에 이미 카테고리가 있으면, levelLabels 길이를 더 줄이는 변경은 거부.
  const existing = await prisma.categoryYearPolicy.findUnique({
    where: { organizationId_fiscalYear: { organizationId, fiscalYear } },
  });
  if (existing && existing.levelLabels.length > levelLabels.length) {
    const maxLevelExists = await prisma.category.findFirst({
      where: { organizationId, fiscalYear, level: { gt: levelLabels.length } },
      select: { id: true },
    });
    if (maxLevelExists) {
      throw Object.assign(new Error('해당 년도에 더 깊은 단계의 사업이 존재해 단계 수를 줄일 수 없습니다.'), { status: 409 });
    }
  }

  return await prisma.categoryYearPolicy.upsert({
    where: { organizationId_fiscalYear: { organizationId, fiscalYear } },
    create: {
      organizationId,
      fiscalYear,
      levelLabels,
    },
    update: { levelLabels },
  });
}

export async function deleteYearPolicy(organizationId: string, year: number) {
  const hasCategory = await prisma.category.findFirst({
    where: { organizationId, fiscalYear: year }, select: { id: true },
  });
  if (hasCategory) {
    throw Object.assign(new Error('해당 년도에 카테고리가 있어 정책을 삭제할 수 없습니다.'), { status: 409 });
  }
  await prisma.categoryYearPolicy.delete({
    where: { organizationId_fiscalYear: { organizationId, fiscalYear: year } },
  }).catch(() => null);
}

export async function getCategoryYears(organizationId: string) {
  const rows = await prisma.category.groupBy({
    by: ['fiscalYear'],
    where: { organizationId },
    orderBy: { fiscalYear: 'desc' },
  });
  return rows.map((r) => r.fiscalYear);
}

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

  // 새 노드는 항상 leaf로 시작 → 같은 회계연도 내 leaf 이름 중복 차단
  const dupLeaf = await prisma.category.findFirst({
    where: {
      organizationId,
      fiscalYear: year,
      isLeaf: true,
      name: data.name,
    },
    select: { path: true },
  });
  if (dupLeaf) {
    throw Object.assign(new Error(`이미 같은 이름의 사업 단위가 있습니다: ${dupLeaf.path}`), { status: 409 });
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
      const dupLeaf = await prisma.category.findFirst({
        where: {
          organizationId,
          fiscalYear: existing.fiscalYear,
          isLeaf: true,
          name: data.name,
          NOT: { id },
        },
        select: { path: true },
      });
      if (dupLeaf) {
        throw Object.assign(new Error(`이미 같은 이름의 사업 단위가 있습니다: ${dupLeaf.path}`), { status: 409 });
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
  ids: string[]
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

    await prisma.$transaction(async (tx) => {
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
    });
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

  const data: Prisma.CategoryUpdateManyMutationInput = {};
  if (patch.isActive !== undefined) data.isActive = patch.isActive;
  if (patch.isPaid !== undefined) data.isPaid = patch.isPaid;
  if (patch.targetCount !== undefined) data.targetCount = patch.targetCount;
  if (patch.targetUniquePeople !== undefined) data.targetUniquePeople = patch.targetUniquePeople;
  if (patch.targetTotalPeople !== undefined) data.targetTotalPeople = patch.targetTotalPeople;

  if (uniqueIds.length === 0 || Object.keys(data).length === 0) {
    return { updatedCount: 0 };
  }

  const result = await prisma.category.updateMany({
    where: { id: { in: uniqueIds }, organizationId, isLeaf: true },
    data,
  });
  return { updatedCount: result.count };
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
