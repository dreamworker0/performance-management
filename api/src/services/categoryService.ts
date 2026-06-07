import { prisma } from '../lib/prisma.js';
import { createId } from '@paralleldrive/cuid2';
import type { Prisma } from '@prisma/client';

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
  failedCount: number;
  pathNodesCreated: number;
  success: Array<{ row: number; id: string; name: string; path: string; action: 'create' | 'skip' }>;
  failed: Array<{ row: number; name: string; reason: string }>;
}

/**
 * 카테고리를 메모리 상에서 트리 검증 후 대량 벌크 인서트하는 고성능 일괄 생성 서비스
 */
export async function bulkRegisterCategories(
  organizationId: string,
  year: number,
  rows: BulkRow[],
  maxLevel: number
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
  if (newCategoriesToInsert.length > 0 || existingIdsToUpdateLeaf.size > 0) {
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
    });
  }

  return {
    totalRows: rows.length,
    successCount: success.length,
    skippedCount,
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
