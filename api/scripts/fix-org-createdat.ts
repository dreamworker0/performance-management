// 진짜 조직의 createdAt을 빈 조직보다 더 이전으로 되돌려서,
// 슈퍼관리자 체험 모드의 "첫 번째 기관 자동 할당" 로직이 진짜 조직을 선택하도록 함.

import { prisma } from '../src/lib/prisma.js';

const REAL_ORG_ID = 'cmphuqfo30000phuaxrzz0knf';
const EMPTY_ORG_ID = 'cmpkms8qk000045oqm4vxqolt';
const APPLY = process.env.APPLY === '1';

async function main() {
  console.log(`Mode: ${APPLY ? 'APPLY' : 'DRY-RUN'}\n`);

  const real = await prisma.organization.findUnique({ where: { id: REAL_ORG_ID } });
  const empty = await prisma.organization.findUnique({ where: { id: EMPTY_ORG_ID } });
  if (!real || !empty) throw new Error('조직을 찾을 수 없습니다.');

  console.log('BEFORE:');
  console.log(`  진짜 조직 createdAt: ${real.createdAt.toISOString()}`);
  console.log(`  빈 조직 createdAt:   ${empty.createdAt.toISOString()}`);
  console.log('');

  // 진짜 조직 createdAt을 5/23 (원래 사용 시점)으로 되돌림. 빈 조직(5/25)보다 명백히 이전.
  const newCreatedAt = new Date('2026-05-23T07:53:08.000Z'); // 이전 데이터에서 본 시각과 유사

  console.log('PLAN:');
  console.log(`  UPDATE Organization SET createdAt='${newCreatedAt.toISOString()}' WHERE id='${REAL_ORG_ID}'`);
  console.log('');

  if (!APPLY) { console.log('DRY-RUN 종료.'); return; }

  await prisma.organization.update({
    where: { id: REAL_ORG_ID },
    data: { createdAt: newCreatedAt },
  });

  const after = await prisma.organization.findUnique({ where: { id: REAL_ORG_ID } });
  console.log('AFTER:');
  console.log(`  진짜 조직 createdAt: ${after!.createdAt.toISOString()}`);
  console.log('\n✓ 완료.');
}

main()
  .catch((err) => { console.error('실패:', err); process.exit(1); })
  .finally(() => prisma.$disconnect());
