// 사업관리 페이지가 비어 보이는 원인을 진단한다.
// 같은 organizationId에서 (fiscalYear, isLeaf) 분포 + 샘플 row를 출력.
//
// 실행:
//   npx tsx api/scripts/diagnose-categories.ts                 # 모든 org
//   npx tsx api/scripts/diagnose-categories.ts --org=<id>
//   npx tsx api/scripts/diagnose-categories.ts --user-email=worker@example.or.kr
import { prisma } from '../src/lib/prisma.js';

interface Args {
  organizationId?: string;
  userEmail?: string;
}

function parseArgs(): Args {
  const out: Args = {};
  for (const arg of process.argv.slice(2)) {
    if (arg.startsWith('--org=')) out.organizationId = arg.slice('--org='.length);
    else if (arg.startsWith('--user-email=')) out.userEmail = arg.slice('--user-email='.length);
  }
  return out;
}

async function main() {
  const args = parseArgs();

  let orgIds: string[] = [];
  if (args.userEmail) {
    const user = await prisma.user.findFirst({
      where: { email: args.userEmail },
      select: { id: true, email: true, name: true, role: true, organizationId: true, teamId: true },
    });
    if (!user) {
      console.log(`❌ user email=${args.userEmail} not found.`);
      return;
    }
    console.log('👤 user:', user);
    if (user.organizationId) orgIds.push(user.organizationId);
  } else if (args.organizationId) {
    orgIds.push(args.organizationId);
  } else {
    const orgs = await prisma.organization.findMany({ select: { id: true, name: true, code: true } });
    console.log('🏢 organizations:', orgs);
    orgIds = orgs.map((o) => o.id);
  }

  for (const orgId of orgIds) {
    const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { id: true, name: true, code: true, activeFiscalYear: true } });
    console.log(`\n━━ org ${orgId} (${org?.name ?? '?'}, code=${org?.code ?? '?'}, activeFY=${org?.activeFiscalYear ?? '∅'}) ━━`);

    // fiscalYear 분포
    const byYear = await prisma.category.groupBy({
      by: ['fiscalYear', 'isLeaf'],
      where: { organizationId: orgId },
      _count: { _all: true },
    });
    if (byYear.length === 0) {
      console.log('  (이 기관에 카테고리가 한 건도 없습니다.)');
      continue;
    }
    console.log('  📅 fiscalYear × isLeaf 분포:');
    byYear
      .sort((a, b) => a.fiscalYear - b.fiscalYear || Number(a.isLeaf) - Number(b.isLeaf))
      .forEach((g) => {
        console.log(`     · year=${g.fiscalYear}  isLeaf=${g.isLeaf}  →  ${g._count._all}건`);
      });

    // 2026년 leaf 샘플
    const sample = await prisma.category.findMany({
      where: { organizationId: orgId, fiscalYear: 2026 },
      select: { id: true, level: true, parentId: true, isLeaf: true, isActive: true, name: true, path: true, assignedUserIds: true, assignedTeamIds: true },
      orderBy: [{ level: 'asc' }, { path: 'asc' }],
      take: 10,
    });
    console.log(`  🔍 2026 카테고리 샘플 (최대 10건):`);
    if (sample.length === 0) {
      console.log('     (없음)');
    } else {
      sample.forEach((c) => {
        console.log(
          `     - L${c.level} ${c.isLeaf ? '[leaf]' : '[grp ]'}${c.isActive ? '' : '(비활성)'} ${c.name}  path=${c.path}  parent=${c.parentId ?? '∅'}  assignedUsers=${c.assignedUserIds.length}  assignedTeams=${c.assignedTeamIds.length}`,
        );
      });
    }
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
