// 교차 기관 참조 무결성 점검 (읽기 전용) — P0-2(상담 PATCH 기관 검증) 배포 전 기존 데이터 오염 확인.
// 레코드의 organizationId와 연결된 이용자의 organizationId가 다른 행을 센다.
// 실행: cd api; npx tsx scripts/check-cross-org.ts
import { prisma } from '../src/lib/prisma.js';

async function main() {
  const counseling = await prisma.$queryRaw<{ id: string }[]>`
    SELECT c.id FROM counseling_records c
    JOIN clients cl ON c."clientId" = cl.id
    WHERE c."organizationId" <> cl."organizationId"`;
  console.log('상담-이용자 교차 기관 참조:', counseling.length, '건');

  const perfClient = await prisma.$queryRaw<{ id: string }[]>`
    SELECT p.id FROM performance_records p
    JOIN clients cl ON p."clientId" = cl.id
    WHERE p."organizationId" <> cl."organizationId"`;
  console.log('실적-이용자 교차 기관 참조:', perfClient.length, '건');

  const enroll = await prisma.$queryRaw<{ id: string }[]>`
    SELECT e.id FROM program_enrollments e
    JOIN clients cl ON e."clientId" = cl.id
    WHERE e."organizationId" <> cl."organizationId"`;
  console.log('명단-이용자 교차 기관 참조:', enroll.length, '건');

  const perfPartner = await prisma.$queryRaw<{ id: string }[]>`
    SELECT p.id FROM performance_records p
    JOIN partner_organizations po ON p."partnerId" = po.id
    WHERE p."organizationId" <> po."organizationId"`;
  console.log('실적-단체 교차 기관 참조:', perfPartner.length, '건');

  if (counseling.length || perfClient.length || enroll.length || perfPartner.length) {
    console.log('\n⚠️ 오염 레코드 id:', JSON.stringify({ counseling, perfClient, enroll, perfPartner }, null, 2));
  } else {
    console.log('\n✅ 교차 기관 참조 없음 — 깨끗합니다.');
  }
}

main()
  .catch((e) => { console.error('점검 실패:', e); process.exit(1); })
  .finally(() => prisma.$disconnect());
