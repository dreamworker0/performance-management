// flat leaf 카테고리("방화2동사례관리-등록" 류)를 prefix 기준으로 그룹지어
// 부모 노드 + 자식 leaf 트리 구조로 재정렬한다.
//
// 동작:
//   - parentId=null, isLeaf=true, name에 separator('-') 포함된 카테고리를 (orgId, fiscalYear, prefix)로 그룹화
//   - prefix가 같은 leaf가 2개 이상인 그룹만 대상 (단일 leaf는 트리화 의미 없음)
//   - prefix와 같은 이름의 level=1 부모를 생성하거나 기존 부모에 attach
//   - 각 leaf는 parentId/level=2/path/name(suffix)으로 in-place 갱신 → categoryId 그대로라 실적 참조는 영향 없음
//   - leaf name unique(orgId+year) 제약을 보호: suffix 충돌 시 원래 이름 유지, path만 갱신
//
// 실행:
//   - 드라이런:  npx tsx api/scripts/archive/migrate-flat-categories-to-tree.ts
//   - 적용:      npx tsx api/scripts/archive/migrate-flat-categories-to-tree.ts --apply
//   - 범위 한정: --org=<organizationId>  --year=2026  --separator=-
import { prisma } from '../../src/lib/prisma.js';

interface Args {
  organizationId?: string;
  fiscalYear?: number;
  separator: string;
  apply: boolean;
}

function parseArgs(): Args {
  const out: Args = { separator: '-', apply: false };
  for (const arg of process.argv.slice(2)) {
    if (arg === '--apply') out.apply = true;
    else if (arg.startsWith('--org=')) out.organizationId = arg.slice('--org='.length);
    else if (arg.startsWith('--year=')) out.fiscalYear = Number(arg.slice('--year='.length));
    else if (arg.startsWith('--separator=')) out.separator = arg.slice('--separator='.length);
  }
  if (out.fiscalYear !== undefined && !Number.isFinite(out.fiscalYear)) {
    throw new Error('--year 값이 숫자가 아닙니다.');
  }
  if (out.separator.length === 0) throw new Error('--separator는 비어 있을 수 없습니다.');
  return out;
}

interface FlatLeaf {
  id: string;
  organizationId: string;
  fiscalYear: number;
  name: string;
  path: string;
}

interface Group {
  organizationId: string;
  fiscalYear: number;
  prefix: string;
  leaves: Array<{ leaf: FlatLeaf; suffix: string }>;
}

async function main() {
  const args = parseArgs();
  console.log(
    `▶ flat → tree 마이그레이션 (separator="${args.separator}", apply=${args.apply}` +
      (args.organizationId ? `, org=${args.organizationId}` : '') +
      (args.fiscalYear ? `, year=${args.fiscalYear}` : '') +
      ')',
  );

  const leaves: FlatLeaf[] = await prisma.category.findMany({
    where: {
      parentId: null,
      isLeaf: true,
      name: { contains: args.separator },
      ...(args.organizationId ? { organizationId: args.organizationId } : {}),
      ...(args.fiscalYear ? { fiscalYear: args.fiscalYear } : {}),
    },
    select: { id: true, organizationId: true, fiscalYear: true, name: true, path: true },
    orderBy: [{ organizationId: 'asc' }, { fiscalYear: 'asc' }, { name: 'asc' }],
  });

  if (leaves.length === 0) {
    console.log('대상 leaf가 없습니다. 종료.');
    return;
  }

  // 그룹화
  const groupsByKey = new Map<string, Group>();
  for (const c of leaves) {
    const idx = c.name.indexOf(args.separator);
    if (idx <= 0 || idx >= c.name.length - 1) continue;
    const prefix = c.name.slice(0, idx).trim();
    const suffix = c.name.slice(idx + args.separator.length).trim();
    if (!prefix || !suffix) continue;
    const key = `${c.organizationId}|${c.fiscalYear}|${prefix}`;
    if (!groupsByKey.has(key)) {
      groupsByKey.set(key, {
        organizationId: c.organizationId,
        fiscalYear: c.fiscalYear,
        prefix,
        leaves: [],
      });
    }
    groupsByKey.get(key)!.leaves.push({ leaf: c, suffix });
  }

  const eligible = [...groupsByKey.values()].filter((g) => g.leaves.length >= 2);
  const skippedSingleton = [...groupsByKey.values()].filter((g) => g.leaves.length < 2);

  console.log(
    `\n📊 그룹 ${groupsByKey.size}개 중 트리화 대상 ${eligible.length}개, 단일 leaf로 스킵 ${skippedSingleton.length}개.`,
  );

  // suffix 충돌 사전 점검: 같은 (org, year) 안에서 suffix가 다른 그룹과 겹치는지
  const suffixIndex = new Map<string, number>();
  for (const g of eligible) {
    for (const { suffix } of g.leaves) {
      const k = `${g.organizationId}|${g.fiscalYear}|${suffix}`;
      suffixIndex.set(k, (suffixIndex.get(k) ?? 0) + 1);
    }
  }

  // 리포트
  for (const g of eligible) {
    console.log(`\n  📦 [${g.fiscalYear}] "${g.prefix}" → ${g.leaves.length}개 leaf`);
    for (const { leaf, suffix } of g.leaves) {
      const conflictKey = `${g.organizationId}|${g.fiscalYear}|${suffix}`;
      const isGroupConflict = (suffixIndex.get(conflictKey) ?? 0) > 1;
      const note = isGroupConflict ? '  ⚠ 같은 suffix가 다른 그룹에도 있음 → 원래 이름 유지' : '';
      console.log(`     - ${leaf.name}  →  name="${isGroupConflict ? leaf.name : suffix}", path=/${g.prefix}/${isGroupConflict ? leaf.name : suffix}${note}`);
    }
  }

  if (!args.apply) {
    console.log('\n(드라이런) --apply 옵션을 추가하면 실제로 변경합니다.');
    return;
  }

  console.log('\n▶ 적용 시작...');
  let groupOk = 0;
  let groupSkip = 0;
  let leafUpdated = 0;
  let leafFallback = 0;

  for (const g of eligible) {
    try {
      await prisma.$transaction(async (tx) => {
        const newParentPath = `/${g.prefix}`;

        // 같은 path의 부모(또는 leaf)가 이미 있는지
        const existing = await tx.category.findUnique({
          where: {
            organizationId_fiscalYear_path: {
              organizationId: g.organizationId,
              fiscalYear: g.fiscalYear,
              path: newParentPath,
            },
          },
        });

        let parentId: string;
        if (existing) {
          if (existing.isLeaf) {
            console.log(`  ⚠ [${g.fiscalYear}] "${g.prefix}": 동명의 leaf가 이미 존재 (id=${existing.id}). 그룹 스킵.`);
            throw new Error('SKIP_GROUP');
          }
          parentId = existing.id;
          console.log(`  · [${g.fiscalYear}] "${g.prefix}": 기존 부모 노드 재사용 (id=${parentId})`);
        } else {
          const parent = await tx.category.create({
            data: {
              organizationId: g.organizationId,
              fiscalYear: g.fiscalYear,
              parentId: null,
              level: 1,
              path: newParentPath,
              name: g.prefix,
              isLeaf: false,
              isActive: true,
              assignedUserIds: [],
              assignedTeamIds: [],
              instructorUserIds: [],
              sessionLabels: [],
            },
          });
          parentId = parent.id;
          console.log(`  + [${g.fiscalYear}] "${g.prefix}": 부모 노드 생성 (id=${parentId})`);
        }

        for (const { leaf, suffix } of g.leaves) {
          const conflictKey = `${g.organizationId}|${g.fiscalYear}|${suffix}`;
          const groupConflict = (suffixIndex.get(conflictKey) ?? 0) > 1;

          // 같은 (org, year)에 동명 leaf가 이미 존재하는지(자기 자신 제외)
          const existingSameName = groupConflict
            ? null
            : await tx.category.findFirst({
                where: {
                  organizationId: g.organizationId,
                  fiscalYear: g.fiscalYear,
                  isLeaf: true,
                  name: suffix,
                  NOT: { id: leaf.id },
                },
                select: { id: true },
              });

          const useFallback = groupConflict || !!existingSameName;
          const finalName = useFallback ? leaf.name : suffix;
          const finalPath = `${newParentPath}/${finalName}`;

          await tx.category.update({
            where: { id: leaf.id },
            data: {
              parentId,
              level: 2,
              path: finalPath,
              name: finalName,
            },
          });
          if (useFallback) leafFallback++;
          else leafUpdated++;
        }
      });
      groupOk++;
    } catch (err) {
      if (err instanceof Error && err.message === 'SKIP_GROUP') {
        groupSkip++;
        continue;
      }
      console.error(`  ✗ [${g.fiscalYear}] "${g.prefix}" 실패:`, err);
      groupSkip++;
    }
  }

  console.log(
    `\n✅ 완료: 그룹 ${groupOk}개 성공 / ${groupSkip}개 스킵, leaf ${leafUpdated}개 이름 단축 + ${leafFallback}개 이름 유지(suffix 충돌).`,
  );
  console.log('   ※ CategoryYearPolicy의 levelLabels 길이가 1이라면 2단계 분류가 정책을 초과합니다.');
  console.log('     필요 시 사업 관리 → 회계연도 설정에서 정책을 ["대분류","중분류"] 등으로 확장하세요.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
