// 복합 테넌트 FK가 교차 기관 참조를 거부하는지 e2e DB에 직접 검증 (읽기+롤백).
// 실행: cd api; npx tsx scripts/verify-composite-fk.ts
// 두 기관과 각 기관 이용자를 임시 생성 → 타 기관 clientId로 실적 삽입 시도(거부 기대)
// → 같은 기관 clientId 삽입(성공 기대) → null clientId 집계 삽입(성공 기대). 전부 롤백.
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  await prisma.$transaction(async (tx) => {
    // 임시 기관 2개
    const orgA = await tx.organization.create({ data: { name: 'FK검증-A', code: 'FKVERIFY-A' } });
    const orgB = await tx.organization.create({ data: { name: 'FK검증-B', code: 'FKVERIFY-B' } });
    // 각 기관 이용자
    const clientA = await tx.client.create({ data: { organizationId: orgA.id, clientNumber: 'FKA-1', name: '가' } });
    const clientB = await tx.client.create({ data: { organizationId: orgB.id, clientNumber: 'FKB-1', name: '나' } });
    // 실적 생성에 필요한 사업(카테고리)·작성자
    const catA = await tx.category.create({ data: { organizationId: orgA.id, fiscalYear: 2026, level: 0, name: 'FK사업', path: '/FK', isLeaf: true, assignedUserIds: [], assignedTeamIds: [], sessionLabels: [] } });
    const userA = await tx.user.create({ data: { id: `fk-user-${orgA.id}`, organizationId: orgA.id, name: 'FK작성자', email: `fk-${orgA.id}@x.kr`, role: 'admin' } });

    const results: string[] = [];

    // 성공 케이스 먼저 — Postgres는 제약 위반 시 트랜잭션 전체를 abort하므로 위반 테스트는 마지막.
    // 1. 같은 기관 clientId(orgA) → orgA 실적: 성공 기대
    try {
      await tx.performanceRecord.create({
        data: { organizationId: orgA.id, categoryId: catA.id, date: new Date('2026-07-11'), session: 1, recordType: 'INDIVIDUAL', clientId: clientA.id, createdById: userA.id },
      });
      results.push('✅ 같은 기관 clientId 삽입 성공');
    } catch (e) {
      results.push(`❌ 같은 기관 clientId 삽입 실패: ${(e as Error).message}`);
    }

    // 2. null clientId 집계(AGGREGATE) 실적: 성공 기대 (MATCH SIMPLE로 FK 자동 통과)
    try {
      await tx.performanceRecord.create({
        data: { organizationId: orgA.id, categoryId: catA.id, date: new Date('2026-07-11'), session: 2, recordType: 'AGGREGATE', createdById: userA.id, freeMaleCount: 1 },
      });
      results.push('✅ null clientId(집계) 삽입 성공 (MATCH SIMPLE 통과)');
    } catch (e) {
      results.push(`❌ null clientId 집계 삽입 실패: ${(e as Error).message}`);
    }

    // 3. 타 기관 clientId(orgB) → orgA 실적: FK 위반 기대 (이후 트랜잭션 abort)
    try {
      await tx.performanceRecord.create({
        data: { organizationId: orgA.id, categoryId: catA.id, date: new Date('2026-07-11'), session: 3, recordType: 'INDIVIDUAL', clientId: clientB.id, createdById: userA.id },
      });
      results.push('❌ 타 기관 clientId 삽입이 통과됨 (FK가 막지 못함!)');
    } catch (e) {
      const msg = (e as Error).message;
      results.push(msg.includes('foreign key') || (e as { code?: string }).code === 'P2003' ? '✅ 타 기관 clientId 삽입 거부됨 (FK 작동)' : `⚠️ 예상 밖 에러: ${msg}`);
    }

    console.log(results.join('\n'));

    // 전부 롤백 (검증만)
    throw new Error('__ROLLBACK__');
  }).catch((e) => {
    if ((e as Error).message !== '__ROLLBACK__') throw e;
    console.log('\n(트랜잭션 롤백 완료 — DB 변경 없음)');
  });
}

main().catch((e) => { console.error('검증 실패:', e); process.exit(1); }).finally(() => prisma.$disconnect());
