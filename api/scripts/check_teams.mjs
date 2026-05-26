import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const teams = await prisma.team.findMany({
    select: {
      id: true,
      name: true,
      organizationId: true,
      createdAt: true,
    },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });

  console.log(`\n총 ${teams.length}개 팀 발견:\n`);
  console.log(JSON.stringify(teams, null, 2));
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
