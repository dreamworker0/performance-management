import { prisma } from '../lib/prisma.js';
import { createId } from '@paralleldrive/cuid2';
import type { Prisma } from '@prisma/client';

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
