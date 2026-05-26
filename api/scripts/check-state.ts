// 일회성 상태 확인 스크립트. M1 디버깅용.
import { prisma } from '../src/lib/prisma.js';

async function main() {
  const users = await prisma.user.findMany({
    select: { id: true, email: true, name: true, role: true, organizationId: true },
  });
  console.log('=== Users ===');
  console.log(JSON.stringify(users, null, 2));

  const orgs = await prisma.organization.findMany({
    select: { id: true, name: true, code: true },
  });
  console.log('\n=== Organizations ===');
  console.log(JSON.stringify(orgs, null, 2));
}

main()
  .catch((err) => { console.error(err); process.exit(1); })
  .finally(() => prisma.$disconnect());
