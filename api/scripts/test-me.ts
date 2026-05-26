import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function test() {
  const uid = 'sehm04g4TsOwfX0um8fQhHz7dq33';
  try {
    const user = await prisma.user.findUnique({
      where: { id: uid },
      include: { organization: { select: { id: true, name: true, code: true } } },
    });
    console.log('User fetched successfully from Prisma:', user);
  } catch (err) {
    console.error('Error fetching user from Prisma:', err);
  }
}

test().finally(() => prisma.$disconnect());
