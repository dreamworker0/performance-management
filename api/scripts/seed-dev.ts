// 개발용 시드 — 기관 1개 + superAdmin 사용자 + 마스터 데이터.
// 실행: npx tsx scripts/seed-dev.ts
import { prisma } from '../src/lib/prisma.js';
import { auth } from '../src/lib/firebaseAdmin.js';

const ADMIN_EMAIL = 'ehsheh@gmail.com';
const ADMIN_NAME = '김종원';
const ORG_NAME = '테스트 사회복지관';
const ORG_CODE = 'TEST01';

async function main() {
  // 1) 구버전 TEST001 잔여 기관 우회 및 생성일 미래 밀어내기 (체험 모드 락 해제)
  console.log('🧹 구버전 TEST001 잔여 기관 우회 처리 중...');
  const test001Org = await prisma.organization.findUnique({ where: { code: 'TEST001' } });
  if (test001Org) {
    await prisma.organization.update({
      where: { id: test001Org.id },
      data: { code: 'TEST001_OLD', createdAt: new Date('2099-12-31') }
    });
    console.log('✅ TEST001 -> TEST001_OLD 변경 및 미래 날짜 밀어내기 완료!');
  }

  // 2) Firebase에서 이메일로 사용자 UID 조회
  console.log(`[2/4] Firebase에서 ${ADMIN_EMAIL} 조회...`);
  const fbUser = await auth.getUserByEmail(ADMIN_EMAIL);
  console.log(`     UID: ${fbUser.uid}`);

  // 2) 기관 생성 (없으면)
  console.log(`[2/4] 기관 "${ORG_NAME}" 생성...`);
  const org = await prisma.organization.upsert({
    where: { code: ORG_CODE },
    update: { name: ORG_NAME },
    create: {
      name: ORG_NAME,
      code: ORG_CODE,
      address: '부산광역시 사상구',
      phone: '051-000-0000',
    },
  });
  console.log(`     기관 ID: ${org.id}`);

  // 3) 사용자 등록 (superAdmin + 테스트 기관 소속)
  console.log(`[3/4] 사용자 등록 (role=superAdmin, 기관 소속)...`);
  const user = await prisma.user.upsert({
    where: { id: fbUser.uid },
    update: {
      role: 'superAdmin',
      organizationId: org.id,
      name: ADMIN_NAME,
      email: ADMIN_EMAIL,
    },
    create: {
      id: fbUser.uid,
      email: ADMIN_EMAIL,
      name: ADMIN_NAME,
      role: 'superAdmin',
      organizationId: org.id,
    },
  });
  console.log(`     사용자: ${user.email} (${user.role})`);

  // 3-2) 김대호 사용자 수동 가입 동기화 (RDB 미등록 로그인 차단 해소)
  console.log(`[3-2/4] 김대호 님 (role=admin, 기관 소속) 수동 가입 시딩...`);
  const daehoUid = '8GGtDnFlL3PBtH4lEN2NTOGL9wH3';
  const daehoUser = await prisma.user.upsert({
    where: { id: daehoUid },
    update: {
      role: 'admin',
      organizationId: org.id,
      name: '김대호',
      email: 'socialprism.kim@gmail.com',
    },
    create: {
      id: daehoUid,
      email: 'socialprism.kim@gmail.com',
      name: '김대호',
      role: 'admin',
      organizationId: org.id,
    },
  });
  console.log(`     사용자: ${daehoUser.email} (${daehoUser.role})`);

  // 4) 마스터 데이터 시드 (장애유형·소득구분·단체유형)
  // ※ 행정동은 Kakao API가 주소 기반으로 자동 생성하므로 시드에서 제외.
  console.log(`[4/4] 마스터 데이터 시드...`);

  const disabilities = ['지체장애', '시각장애', '청각장애', '발달장애', '뇌병변장애'];
  for (const name of disabilities) {
    await prisma.disabilityType.upsert({
      where: { organizationId_name: { organizationId: org.id, name } },
      update: {},
      create: { organizationId: org.id, name },
    });
  }
  console.log(`     장애유형 ${disabilities.length}건`);

  const incomes: Array<{ name: string; order: number }> = [
    { name: '수급', order: 0 },
    { name: '차상위', order: 1 },
    { name: '일반', order: 2 },
  ];
  for (const { name, order } of incomes) {
    await prisma.incomeBracket.upsert({
      where: { organizationId_name: { organizationId: org.id, name } },
      update: { order },
      create: { organizationId: org.id, name, order },
    });
  }
  console.log(`     소득구분 ${incomes.length}건`);

  const partnerTypes = ['교회/종교단체', '봉사단체', '학교', '기업'];
  for (const name of partnerTypes) {
    await prisma.partnerType.upsert({
      where: { organizationId_name: { organizationId: org.id, name } },
      update: {},
      create: { organizationId: org.id, name },
    });
  }
  console.log(`     단체유형 ${partnerTypes.length}건`);

  console.log('\n✅ 시드 완료');
}

main()
  .catch((err) => {
    console.error('❌ 시드 실패:', err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
