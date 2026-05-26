// 조직/사용자 상태 진단 — 데이터 이전 전 사실 확인용 (읽기 전용)
import { prisma } from '../src/lib/prisma.js';

async function main() {
  console.log('=== Organizations (PostgreSQL) ===');
  const orgs = await prisma.organization.findMany({
    select: { id: true, name: true, code: true, createdAt: true },
    orderBy: { createdAt: 'asc' },
  });
  console.log(JSON.stringify(orgs, null, 2));

  console.log('\n=== Users (PostgreSQL) ===');
  const users = await prisma.user.findMany({
    select: { id: true, email: true, name: true, role: true, organizationId: true },
  });
  console.log(JSON.stringify(users, null, 2));

  console.log('\n=== 각 조직별 데이터 건수 ===');
  for (const o of orgs) {
    const [clients, partners, partnerTypes, categories, teams, performanceRecords, counseling] = await Promise.all([
      prisma.client.count({ where: { organizationId: o.id } }),
      prisma.partnerOrganization.count({ where: { organizationId: o.id } }),
      prisma.partnerType.count({ where: { organizationId: o.id } }),
      prisma.category.count({ where: { organizationId: o.id } }),
      prisma.team.count({ where: { organizationId: o.id } }),
      prisma.performanceRecord.count({ where: { organizationId: o.id } }),
      prisma.counselingRecord.count({ where: { organizationId: o.id } }),
    ]);
    console.log(`  ${o.id} (${o.code} ${o.name}):`);
    console.log(`    clients=${clients}, partners=${partners}, partnerTypes=${partnerTypes}, categories=${categories}, teams=${teams}, performanceRecords=${performanceRecords}, counseling=${counseling}`);
  }
}

main()
  .catch((err) => { console.error(err); process.exit(1); })
  .finally(() => prisma.$disconnect());
