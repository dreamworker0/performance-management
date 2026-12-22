import { prisma } from '../lib/prisma.js';
import { recordCategoryMove } from './performanceChangeLogService.js';

/**
 * 사업 분류 이동 — 사업(또는 하위가 딸린 분류)을 다른 상위 항목 아래로 옮긴다.
 *
 * 장안종합사회복지관(2026-12) 요청으로 만들었다. 결정: **실적은 사업과 함께 옮긴다.**
 * 실적은 categoryId 만 들고 있으므로 사업의 부모·경로·단계만 바꾸면 그 실적은 그대로
 * 새 분류로 집계된다. 사업 트리는 회계연도마다 따로라 지난 연도 실적은 영향이 없다.
 * 대신 이미 출력한 올해 보고서와 숫자가 달라질 수 있으므로, 화면은 dryRun 으로 함께
 * 옮겨질 실적 건수를 먼저 보여 주고 확인을 받는다.
 *
 * 트리를 깨는 이동은 막는다.
 * - 자기 자신·자기 하위 아래로 (순환)
 * - 다른 회계연도 항목 아래로
 * - 기관이 정한 단계 수를 넘게 되는 경우 (하위까지 포함해 가장 깊은 단계로 판단)
 * - 옮길 곳에 같은 경로가 이미 있는 경우
 * - 실적·출석부 명단이 있는 사업 아래로 — 그 사업이 상위 항목이 되면서 실적이 갈 곳을 잃는다
 */

export interface CategoryMoveResult {
  dryRun: boolean;
  /** 옮긴 뒤의 항목. dryRun 이면 null. */
  category: unknown;
  fromPath: string;
  toPath: string;
  /** 함께 옮겨지는 활성 실적 수 (하위 사업 포함) */
  recordCount: number;
  /** 함께 옮겨지는 출석부 등록 명단 수 (하위 사업 포함) */
  enrollmentCount: number;
  /** 옮겨지는 항목 수 (자기 + 하위) */
  movedNodeCount: number;
  /** 옮길 곳이 사업 단위(leaf)였다면 true — 옮긴 뒤 상위 항목으로 바뀐다 */
  targetWasLeaf: boolean;
  /** 옮긴 뒤 하위가 하나도 없어 사업 단위로 돌아가는 원래 상위 항목 */
  emptiedParent: { id: string; name: string } | null;
}

function fail(status: number, message: string): never {
  throw Object.assign(new Error(message), { status });
}

/** Postgres 의 LEFT·SUBSTRING 은 글자(코드 포인트) 단위로 센다. JS length(UTF-16)와 맞춘다. */
function charLength(s: string): number {
  return Array.from(s).length;
}

function isUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; meta?: { code?: unknown } };
  // P2002: 모델 쿼리, P2010 + 23505: $executeRaw 의 유니크 위반
  return e.code === 'P2002' || (e.code === 'P2010' && e.meta?.code === '23505');
}

export async function moveCategoryNode(
  organizationId: string,
  id: string,
  targetParentId: string | null,
  opts: { dryRun?: boolean; actorUid?: string } = {},
): Promise<CategoryMoveResult> {
  const existing = await prisma.category.findFirst({ where: { id, organizationId } });
  if (!existing) fail(404, '옮길 항목을 찾을 수 없습니다.');

  if ((existing.parentId ?? null) === targetParentId) {
    fail(400, '이미 그 분류 아래에 있습니다.');
  }

  let target: typeof existing | null = null;
  if (targetParentId) {
    target = await prisma.category.findFirst({ where: { id: targetParentId, organizationId } });
    if (!target) fail(404, '옮길 곳(상위 항목)을 찾을 수 없습니다.');
    if (target.fiscalYear !== existing.fiscalYear) {
      fail(400, '같은 회계연도 안에서만 옮길 수 있습니다.');
    }
    if (target.id === existing.id || target.path.startsWith(`${existing.path}/`)) {
      fail(400, '자기 자신이나 자기 하위 항목 아래로는 옮길 수 없습니다.');
    }
  }

  const fiscalYear = existing.fiscalYear;
  const oldPrefix = `${existing.path}/`;
  const descendants = await prisma.category.findMany({
    where: { organizationId, fiscalYear, path: { startsWith: oldPrefix } },
    select: { id: true, level: true },
  });

  const policy = await prisma.categoryYearPolicy.findUnique({
    where: { organizationId_fiscalYear: { organizationId, fiscalYear } },
  });
  const maxLevel = policy?.levelLabels.length ?? 4;
  const newLevel = target ? target.level + 1 : 1;
  const delta = newLevel - existing.level;
  const deepest = Math.max(existing.level, ...descendants.map((d) => d.level)) + delta;
  if (deepest > maxLevel) {
    fail(400, `옮기면 ${deepest}단계가 되어 이 연도의 ${maxLevel}단계 구성을 넘습니다. 더 위 단계로 옮기거나 단계 설정을 먼저 바꿔 주세요.`);
  }

  const newPath = `${target?.path ?? ''}/${existing.name}`;
  const dup = await prisma.category.findFirst({
    where: { organizationId, fiscalYear, path: newPath },
    select: { path: true },
  });
  if (dup) fail(409, `옮길 곳에 같은 이름의 항목이 이미 있습니다: ${dup.path}`);

  if (target?.isLeaf) {
    // performanceRecord 는 soft delete 모델이라 count 에 deletedAt: null 이 자동으로 붙는다.
    const [targetRecords, targetEnrollments] = await Promise.all([
      prisma.performanceRecord.count({ where: { organizationId, categoryId: target.id } }),
      prisma.programEnrollment.count({ where: { organizationId, categoryId: target.id } }),
    ]);
    if (targetRecords > 0 || targetEnrollments > 0) {
      fail(409, `"${target.name}"은(는) 실적이나 출석부 명단이 있는 사업이라 그 아래로 옮길 수 없습니다. 상위 분류를 골라 주세요.`);
    }
  }

  const subtreeIds = [existing.id, ...descendants.map((d) => d.id)];
  const [recordCount, enrollmentCount, remainingSiblings] = await Promise.all([
    prisma.performanceRecord.count({ where: { organizationId, categoryId: { in: subtreeIds } } }),
    prisma.programEnrollment.count({ where: { organizationId, categoryId: { in: subtreeIds } } }),
    existing.parentId
      ? prisma.category.count({ where: { organizationId, parentId: existing.parentId, NOT: { id: existing.id } } })
      : Promise.resolve(1),
  ]);

  let emptiedParent: CategoryMoveResult['emptiedParent'] = null;
  if (existing.parentId && remainingSiblings === 0) {
    const parent = await prisma.category.findFirst({
      where: { id: existing.parentId, organizationId },
      select: { id: true, name: true },
    });
    if (parent) emptiedParent = { id: parent.id, name: parent.name };
  }

  const base = {
    fromPath: existing.path,
    toPath: newPath,
    recordCount,
    enrollmentCount,
    movedNodeCount: subtreeIds.length,
    targetWasLeaf: !!target?.isLeaf,
    emptiedParent,
  };
  if (opts.dryRun) return { dryRun: true, category: null, ...base };

  let moved: unknown;
  try {
    moved = await prisma.$transaction(async (tx) => {
      await tx.category.updateMany({
        where: { id: existing.id, organizationId },
        data: { parentId: target?.id ?? null, path: newPath, level: newLevel },
      });
      if (descendants.length > 0) {
        // 후손 경로 접두어와 단계를 한 번에 바꾼다. LIKE 대신 LEFT 비교 — 이름의 '_'·'%'가
        // 와일드카드로 먹혀 다른 분류까지 걸리는 일을 막는다. 정수 인자는 ::int 캐스트 필수
        // (Prisma 가 bigint 로 바인딩해 substring(varchar, bigint) 42883 이 난다).
        await tx.$executeRaw`
          UPDATE categories
          SET path = ${newPath} || SUBSTRING(path FROM ${charLength(existing.path) + 1}::int),
              level = level + ${delta}::int
          WHERE "organizationId" = ${organizationId}
            AND "fiscalYear" = ${fiscalYear}
            AND LEFT(path, ${charLength(oldPrefix)}::int) = ${oldPrefix}
        `;
      }
      if (target?.isLeaf) {
        await tx.category.updateMany({ where: { id: target.id, organizationId }, data: { isLeaf: false } });
      }
      if (existing.parentId) {
        const left = await tx.category.count({ where: { organizationId, parentId: existing.parentId } });
        if (left === 0) {
          await tx.category.updateMany({ where: { id: existing.parentId, organizationId }, data: { isLeaf: true } });
        }
      }
      return await tx.category.findFirst({ where: { id: existing.id, organizationId } });
    });
  } catch (err: unknown) {
    // 검사와 저장 사이에 다른 사람이 같은 경로를 만들었다.
    if (isUniqueViolation(err)) {
      fail(409, '방금 옮길 곳에 같은 이름의 항목이 생겼습니다. 새로고침 후 다시 시도해 주세요.');
    }
    throw err;
  }

  // 이동이 끝난 뒤에 남긴다. 기록 실패는 이동을 막지 않는다(recordPerformanceChange 는 throw 하지 않는다).
  if (opts.actorUid) {
    await recordCategoryMove(organizationId, opts.actorUid, existing.id, existing.path, newPath, recordCount);
  }

  return { dryRun: false, category: moved, ...base };
}
