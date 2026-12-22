import { prisma } from '../lib/prisma.js';

/**
 * CSV 임포트(관항목·직원) 서비스.
 *
 * 라우트(routes/imports.ts)는 게이트·파싱(CSV·행 검증)·호출·응답만 하고 DB 접근은
 * 여기 모인다. 2026-09-25 라우터 계층 정리에서 옮겼고 쿼리는 무변경이다.
 * 직원 임포트의 사전 등록 쓰기는 preRegisteredService.createPreRegisteredBatch 가 한다.
 *
 * organizationId 는 모든 쿼리의 첫 조건이다(절대 규칙 1).
 */

export interface CategoryImportRow {
  row: number;
  path: string[];
  isPaid: boolean | null;
}

/**
 * 검증을 통과한 행으로 관항목 트리를 만든다(트랜잭션). 같은 path 가 이미 있으면
 * 재사용하고, 리프면 유료여부만 갱신한다. 새로 만든 노드 수를 돌려준다.
 */
export async function importCategoryRows(
  organizationId: string,
  year: number,
  validRows: CategoryImportRow[],
): Promise<number> {
  let createdCount = 0;
  await prisma.$transaction(async (tx) => {
    for (const item of validRows) {
      let parentId: string | null = null;
      let currentPath = '';

      for (let level = 1; level <= item.path.length; level++) {
        const name = item.path[level - 1]!;
        currentPath += `/${name}`;

        const isLeaf = level === item.path.length;

        // 이미 해당 path의 카테고리가 있는지 검사
        let category = await tx.category.findFirst({
          where: {
            organizationId,
            path: currentPath,
            fiscalYear: year,
          },
        });

        if (!category) {
          category = await tx.category.create({
            data: {
              organizationId,
              parentId,
              level,
              path: currentPath,
              name,
              isLeaf,
              fiscalYear: year,
              isPaid: isLeaf ? item.isPaid : null,
            },
          });
          createdCount++;
        } else if (isLeaf) {
          // 이미 존재하는데 리프 노드인 경우 옵션 갱신
          await tx.category.update({
            where: { id: category.id, organizationId },
            data: {
              isPaid: item.isPaid,
            },
          });
        }

        parentId = category.id;
      }
    }
  });
  return createdCount;
}

/** 부서(Team) 사전 매칭용 로드 */
export async function listTeamsForImport(organizationId: string) {
  return prisma.team.findMany({
    where: { organizationId },
  });
}

/** 존재하지 않는 팀은 실시간 생성 */
export async function createTeamForImport(organizationId: string, name: string) {
  return prisma.team.create({
    data: {
      organizationId,
      name,
    },
  });
}
