import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { assertStatsScope, MAX_EXPORT_RECORDS } from '../lib/statsGuard.js';

/**
 * 실적 CSV 내보내기 조회 서비스.
 *
 * 라우트(routes/exports.ts)는 게이트·파싱·호출·응답(CSV 조립 포함)만 하고 DB 접근은
 * 여기 모인다. 2026-09-25 라우터 계층 정리에서 옮겼고 쿼리는 무변경이다.
 *
 * organizationId 는 조건의 첫 항목이다(절대 규칙 1). 역할 스코프(scopeCategoriesForRole)는
 * 권한 판단이라 라우트가 계산해 scopeCategoryId 로 넘긴다.
 */
export async function findPerformanceRecordsForExport(
  organizationId: string,
  opts: {
    from: string;
    to: string;
    categoryId?: string;
    /** scopeCategoriesForRole(...).id — admin 이상은 undefined(전체 허용) */
    scopeCategoryId?: unknown;
  },
) {
  const { from, to, categoryId, scopeCategoryId } = opts;

  // 날짜 및 카테고리 필터링 조건 구축
  const where: Prisma.PerformanceRecordWhereInput = {
    organizationId,
  };

  if (scopeCategoryId) {
    where.categoryId = scopeCategoryId as Prisma.StringFilter;
  }

  where.date = { gte: new Date(from), lte: new Date(to) };

  if (categoryId) {
    // 카테고리가 지정된 경우 하위 노드까지 다 가져올 수 있도록 descendant 조회
    const selectedCategory = await prisma.category.findFirst({
      where: { id: categoryId, organizationId },
    });
    // 못 찾으면(지워진 사업·다른 기관 id·오타) 사업 조건을 빼고 진행하지 않는다 —
    // 한 사업만 받으려던 요청이 기관 전체 실적을 내보내게 된다.
    if (!selectedCategory) {
      throw { status: 404, message: '내보낼 사업을 찾을 수 없습니다. 사업을 다시 선택해주세요.' };
    }
    // 경로는 이름으로 만들어서 `startsWith: path`만 쓰면 `/가족지원`이 `/가족지원센터`까지 고른다.
    // 자기 자신 + "경로/"로 시작하는 하위만 고르고, 경로가 연도마다 따로 있으므로 연도로 묶는다
    // (statisticsPerformanceService 와 같은 기준).
    where.category = {
      fiscalYear: selectedCategory.fiscalYear,
      OR: [
        { id: selectedCategory.id },
        { path: { startsWith: `${selectedCategory.path}/` } },
      ],
    };
  }

  // 조회 전에 규모를 먼저 센다. 넘치면 CSV를 만들다 인스턴스가 죽는 대신
  // 범위를 좁히라고 안내한다(lib/statsGuard.ts).
  await assertStatsScope(where as Record<string, unknown>, MAX_EXPORT_RECORDS);

  return prisma.performanceRecord.findMany({
    where,
    include: {
      category: { select: { path: true, name: true } },
      client: { select: { name: true, clientNumber: true } },
      participant: { select: { name: true, email: true } },
      partner: { select: { name: true } },
      createdBy: { select: { name: true } },
    },
    orderBy: [{ date: 'desc' }, { session: 'asc' }],
  });
}
