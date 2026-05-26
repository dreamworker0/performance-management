// 김종원/이몽룡을 진짜 데이터가 있는 TEST001_OLD 조직으로 이전.
// 사용 전 반드시 diagnose-org-state.ts로 사실 확인 후 실행.
//
// 환경변수:
//   DRY_RUN=1  ← 실제 UPDATE 대신 계획만 출력
//   APPLY=1    ← 실제 실행 (안전장치)
//
// 사용:
//   npx tsx scripts/fix-org-mapping.ts          ← 기본은 DRY-RUN
//   APPLY=1 npx tsx scripts/fix-org-mapping.ts  ← 실제 실행

import { prisma } from '../src/lib/prisma.js';

const REAL_ORG_ID = 'cmphuqfo30000phuaxrzz0knf'; // 데이터가 있는 진짜 조직 (이전 TEST001_OLD)
const EMPTY_ORG_ID = 'cmpkms8qk000045oqm4vxqolt'; // 5/25 생성된 빈 조직 (TEST01)
const KIM_UID = 'sehm04g4TsOwfX0um8fQhHz7dq33';
const LEE_UID = 'tester@socialprism.co.kr'; // 이몽룡은 이메일로도 찾음 (id 안전성 확보)

const APPLY = process.env.APPLY === '1';

async function main() {
  console.log(`Mode: ${APPLY ? 'APPLY (실제 실행)' : 'DRY-RUN (출력만)'}`);
  console.log('');

  // 1) 현재 상태 스냅샷
  const before = {
    kim: await prisma.user.findUnique({ where: { id: KIM_UID } }),
    lee: await prisma.user.findUnique({ where: { email: LEE_UID } }),
    realOrg: await prisma.organization.findUnique({ where: { id: REAL_ORG_ID } }),
    emptyOrg: await prisma.organization.findUnique({ where: { id: EMPTY_ORG_ID } }),
  };

  console.log('=== BEFORE ===');
  console.log('김종원:', before.kim);
  console.log('이몽룡:', before.lee);
  console.log('진짜 조직:', before.realOrg);
  console.log('빈 조직:', before.emptyOrg);
  console.log('');

  // 안전 검사
  if (!before.kim || !before.lee) {
    throw new Error('김종원 또는 이몽룡 user row가 존재하지 않습니다. 중단합니다.');
  }
  if (!before.realOrg) {
    throw new Error('진짜 조직(cmphuqfo30000phuaxrzz0knf)이 존재하지 않습니다. 중단합니다.');
  }

  // 2) 계획
  const plan = [
    `1. UPDATE User SET organizationId='${REAL_ORG_ID}', role='superAdmin' WHERE id='${KIM_UID}' (김종원)`,
    `2. UPDATE User SET organizationId='${REAL_ORG_ID}' WHERE id='${before.lee.id}' (이몽룡)`,
    `3. UPDATE Organization SET code='TEST01', createdAt=NOW() WHERE id='${REAL_ORG_ID}' (이름은 유지, code/createdAt 정상화)`,
  ];
  console.log('=== 실행 계획 ===');
  plan.forEach((s) => console.log('  ' + s));
  console.log('');

  if (!APPLY) {
    console.log('DRY-RUN 종료. 실제 실행하려면 APPLY=1 환경변수와 함께 다시 실행하세요.');
    return;
  }

  // 3) 트랜잭션으로 실행
  // 순서 중요: Organization.code는 unique 제약 → 빈 조직 code를 먼저 비킨 뒤 진짜 조직에 'TEST01' 부여.
  console.log('=== 실행 중 ===');
  await prisma.$transaction(async (tx) => {
    // (a) 빈 조직 code를 먼저 옮겨서 자리 비우기
    await tx.organization.update({
      where: { id: EMPTY_ORG_ID },
      data: { code: 'TEST01_EMPTY' },
    });
    // (b) 진짜 조직에 사용자 친화 code 'TEST01' 부여 + createdAt 정상화
    await tx.organization.update({
      where: { id: REAL_ORG_ID },
      data: { code: 'TEST01', createdAt: new Date() },
    });
    // (c) 사용자 매핑 이전
    await tx.user.update({
      where: { id: KIM_UID },
      data: { organizationId: REAL_ORG_ID, role: 'superAdmin' },
    });
    await tx.user.update({
      where: { id: before.lee!.id },
      data: { organizationId: REAL_ORG_ID },
    });
  });

  // 4) 검증
  const after = {
    kim: await prisma.user.findUnique({ where: { id: KIM_UID } }),
    lee: await prisma.user.findUnique({ where: { email: LEE_UID } }),
    realOrg: await prisma.organization.findUnique({ where: { id: REAL_ORG_ID } }),
    emptyOrg: await prisma.organization.findUnique({ where: { id: EMPTY_ORG_ID } }),
  };
  console.log('=== AFTER ===');
  console.log('김종원:', after.kim);
  console.log('이몽룡:', after.lee);
  console.log('진짜 조직:', after.realOrg);
  console.log('빈 조직:', after.emptyOrg);
  console.log('');
  console.log('✓ 완료. 김종원 브라우저에서 로그아웃 → 재로그인 필요.');
}

main()
  .catch((err) => { console.error('실패:', err); process.exit(1); })
  .finally(() => prisma.$disconnect());
