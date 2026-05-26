import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const uid = 'sehm04g4TsOwfX0um8fQhHz7dq33';
  console.log('Testing prisma query for user:', uid);
  try {
    const user = await prisma.user.findUnique({
      where: { id: uid },
      include: { organization: { select: { id: true, name: true, code: true } } },
    });
    console.log('Query result:', user);
  } catch (err) {
    console.error('Prisma Error occurred!', err);
  }
}

main().finally(async () => {
  await prisma.$disconnect();
});
