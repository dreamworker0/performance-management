/**
 * 지금 접속한 DB가 운영인지 확인 (읽기 전용, 접속 문자열은 출력하지 않는다).
 *
 * 실행:  cd api && npx tsx scripts/check-db-identity.ts
 *
 * 왜 필요한가: diagnose-employee-404.ts가 관리자·직원·기관을 "전부 없음"으로 보고했다.
 * 데이터 유실보다 "다른 DB에 접속" 쪽이 훨씬 흔한 원인이므로, 결론 전에 DB 정체를 확인한다.
 * 운영(Cloud SQL, db=perfmgmt)이면 기관·사용자가 수십 건 있어야 한다. 0~소수면 개발/빈 DB다.
 */
import { prisma } from '../src/lib/prisma.js';

async function main() {
  // 접속 대상 식별 — 호스트/DB명만. 사용자·비밀번호는 절대 출력하지 않는다.
  const url = process.env.DATABASE_URL ?? '';
  if (url) {
    try {
      const u = new URL(url);
      console.log(`접속 대상: host=${u.hostname} db=${u.pathname.replace(/^\//, '')}`);
    } catch {
      console.log('접속 대상: DATABASE_URL 파싱 실패 (형식 확인 필요)');
    }
  } else {
    console.log('접속 대상: DATABASE_URL 미설정 — Prisma가 다른 경로로 해석 중일 수 있다');
  }

  const [orgs, users, clients, records] = await Promise.all([
    prisma.organization.count(),
    prisma.user.count(),
    prisma.client.count(),
    prisma.performanceRecord.count(),
  ]);

  console.log('\n=== 전체 건수 ===');
  console.log(`  organizations      : ${orgs}`);
  console.log(`  users              : ${users}`);
  console.log(`  clients            : ${clients}`);
  console.log(`  performanceRecords : ${records}`);

  console.log('\n=== 기관 목록 (최대 15개) ===');
  const list = await prisma.organization.findMany({
    select: { id: true, name: true, status: true },
    orderBy: { createdAt: 'asc' },
    take: 15,
  });
  for (const o of list) console.log(`  ${o.id}  ${o.status.padEnd(9)} ${o.name}`);
  if (orgs === 0) console.log('  (없음)');

  console.log('\n=== 판정 ===');
  if (orgs === 0 && users === 0) {
    console.log('  빈 DB다. 운영이 아니다 — diagnose 결과는 무의미하다.');
  } else if (orgs < 5) {
    console.log('  기관이 매우 적다. 개발/시드 DB일 가능성이 높다.');
  } else {
    console.log('  운영 규모로 보인다. 이 경우 diagnose의 "행 없음"은 실제 상태다.');
  }
}

main()
  .catch((e) => { console.error('확인 실패:', e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
