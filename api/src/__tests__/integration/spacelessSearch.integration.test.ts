/**
 * 띄어쓰기 무시 검색(lib/spacelessSearch.ts)의 실제 SQL 검증 — 실제 PostgreSQL 필요.
 *
 * 단위 테스트는 $queryRaw를 모킹하므로 regexp_replace·ILIKE·ESCAPE가 진짜로 도는지는
 * 여기서만 확인된다. TEST_DATABASE_URL 미설정 시 skip.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { SKIP_DB_TESTS, makeTestPrisma, fixtureId } from './setup.js';

type Prisma = Awaited<ReturnType<typeof makeTestPrisma>>;
type SearchModule = typeof import('../../lib/spacelessSearch.js');

describe.skipIf(SKIP_DB_TESTS)('띄어쓰기 무시 검색 통합 검증', () => {
  let prisma: Prisma;
  let search: SearchModule;

  const orgA = fixtureId('orgA');
  const orgB = fixtureId('orgB');
  const userA = fixtureId('userA');
  const catA = fixtureId('catA');
  const ptA = fixtureId('ptA');
  const partnerA = fixtureId('partnerA');
  const clientA = fixtureId('clientA');
  const clientPct = fixtureId('clientPct');
  const clientB = fixtureId('clientB');

  beforeAll(async () => {
    prisma = await makeTestPrisma();
    // lib/prisma.ts가 TEST_DATABASE_URL로 만들어진 뒤에 불러와야 같은 클라이언트를 쓴다.
    search = await import('../../lib/spacelessSearch.js');

    await prisma.organization.createMany({
      data: [
        { id: orgA, name: '통합테스트 기관A', code: orgA.slice(0, 20) },
        { id: orgB, name: '통합테스트 기관B', code: orgB.slice(0, 20) },
      ],
    });
    await prisma.user.create({
      data: { id: userA, email: `${userA}@test.local`, name: '김 나영', role: 'admin', organizationId: orgA },
    });
    await prisma.category.create({
      data: {
        id: catA, organizationId: orgA, level: 1, path: `/${catA}`, name: '1인가구 커뮤니티',
        isLeaf: true, fiscalYear: 2026, assignedUserIds: [], sessionLabels: [], assignedTeamIds: [],
      },
    });
    await prisma.partnerType.create({ data: { id: ptA, organizationId: orgA, name: '통합테스트 유형' } });
    await prisma.partnerOrganization.create({
      data: { id: partnerA, organizationId: orgA, partnerTypeId: ptA, name: '행복 나눔 센터' },
    });
    await prisma.client.createMany({
      data: [
        { id: clientA, organizationId: orgA, clientNumber: 'IT-A 001', name: '홍 길동' },
        { id: clientPct, organizationId: orgA, clientNumber: 'IT-A-002', name: '홍X길동' },
        // 다른 기관의 같은 이름 — 절대 걸리면 안 된다.
        { id: clientB, organizationId: orgB, clientNumber: 'IT-B-001', name: '홍길동' },
      ],
    });
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.client.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } });
    await prisma.partnerOrganization.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } });
    await prisma.partnerType.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } });
    await prisma.category.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } });
    await prisma.user.deleteMany({ where: { id: userA } });
    await prisma.organization.deleteMany({ where: { id: { in: [orgA, orgB] } } });
    await prisma.$disconnect();
  });

  it('띄어쓰기 없이 찾아도 이름에 띄어쓰기가 있는 사업·단체·직원·이용자가 걸린다', async () => {
    expect((await search.findSpacelessNameMatches(orgA, '1인가구커뮤니티')).categoryIds).toEqual([catA]);
    expect((await search.findSpacelessNameMatches(orgA, '나눔센터')).partnerIds).toEqual([partnerA]);
    expect((await search.findSpacelessNameMatches(orgA, '김나영')).userIds).toEqual([userA]);
    expect((await search.findSpacelessNameMatches(orgA, '홍길동')).clientIds).toEqual([clientA]);
  });

  it('다른 기관의 행은 걸리지 않는다', async () => {
    const ids = await search.findSpacelessClientIds(orgA, '홍길동');
    expect(ids).toEqual([clientA]);
    expect(ids).not.toContain(clientB);
  });

  it('이용자번호도 띄어쓰기와 상관없이 찾는다', async () => {
    expect(await search.findSpacelessClientIds(orgA, 'IT-A001')).toEqual([clientA]);
  });

  it('_ 는 아무 글자가 아니라 밑줄 글자로 찾는다', async () => {
    // 이스케이프가 없으면 '홍_길동'이 '홍X길동'에 걸린다.
    expect(await search.findSpacelessClientIds(orgA, '홍_길동')).toEqual([]);
  });

  it('대소문자를 가리지 않는다', async () => {
    expect(await search.findSpacelessClientIds(orgA, 'it-a-002')).toEqual([clientPct]);
  });

  it('단체 검색', async () => {
    expect(await search.findSpacelessPartnerIds(orgA, '행복나눔')).toEqual([partnerA]);
    expect(await search.findSpacelessPartnerIds(orgB, '행복나눔')).toEqual([]);
  });
});
