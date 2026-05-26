import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  console.log('1. Finding first organization...');
  try {
    const firstOrg = await prisma.organization.findFirst({
      orderBy: { createdAt: 'asc' },
      select: { id: true, name: true },
    });
    console.log('First Org:', firstOrg);

    if (firstOrg) {
      console.log('2. Querying findUnique for orgId:', firstOrg.id);
      const org = await prisma.organization.findUnique({
        where: { id: firstOrg.id },
        include: { _count: { select: { users: true } } },
      });
      console.log('Org Query Result:', org);
    } else {
      console.log('No organization found!');
    }
  } catch (err) {
    console.error('Prisma Error occurred!', err);
  }
}

main().finally(async () => {
  await prisma.$disconnect();
});
