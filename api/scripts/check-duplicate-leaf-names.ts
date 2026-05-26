// leaf 이름 유일 제약 적용 전 중복 점검 스크립트.
// 같은 (organizationId, fiscalYear) 안에서 isLeaf=true인 노드들 중 name이 겹치는 그룹을 출력한다.
// 출력이 비어 있으면 unique 인덱스 마이그레이션을 안전하게 적용할 수 있다.
import { prisma } from '../src/lib/prisma.js';

async function main() {
  const groups = await prisma.category.groupBy({
    by: ['organizationId', 'fiscalYear', 'name'],
    where: { isLeaf: true },
    _count: { _all: true },
    having: { name: { _count: { gt: 1 } } },
  });

  if (groups.length === 0) {
    console.log('✅ 중복 leaf 이름 없음. unique 제약을 적용해도 안전합니다.');
    return;
  }

  console.log(`⚠️  중복 leaf 이름 ${groups.length}건 발견:\n`);
  for (const g of groups) {
    const rows = await prisma.category.findMany({
      where: {
        organizationId: g.organizationId,
        fiscalYear: g.fiscalYear,
        name: g.name,
        isLeaf: true,
      },
      select: { id: true, path: true },
    });
    console.log(
      `  - org=${g.organizationId} year=${g.fiscalYear} name="${g.name}" (${g._count._all}개)`,
    );
    rows.forEach((r) => console.log(`      · ${r.path} [${r.id}]`));
  }
  console.log('\n중복을 정리한 뒤 add-leaf-name-unique-index.sql을 적용하세요.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
