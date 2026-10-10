/**
 * 단체 다중 유형·병합의 실제 DB 검증 — 실제 PostgreSQL 필요. TEST_DATABASE_URL 미설정 시 skip.
 *
 * 단위 테스트는 Prisma를 모킹하므로 다음은 여기서만 확인된다.
 *   - 연결 테이블의 복합 테넌트 FK·CASCADE·RESTRICT
 *   - 병합 순서: 겹치는 실적을 먼저 삭제 처리해야 perf_partner_unique(부분 UNIQUE)에 걸리지 않는다
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { SKIP_DB_TESTS, makeTestPrisma, fixtureId } from './setup.js';

type Prisma = Awaited<ReturnType<typeof makeTestPrisma>>;
type PartnerService = typeof import('../../services/partnerService.js');
type MergeService = typeof import('../../services/partnerMergeService.js');

describe.skipIf(SKIP_DB_TESTS)('단체 다중 유형·병합 통합 검증', () => {
  let prisma: Prisma;
  let partners: PartnerService;
  let merge: MergeService;

  const org = fixtureId('pmOrg');
  const orgB = fixtureId('pmOrgB');
  const user = fixtureId('pmUser');
  const cat = fixtureId('pmCat');
  const tShop = fixtureId('pmShop');
  const tDonor = fixtureId('pmDonor');
  const tOther = fixtureId('pmOther');

  beforeAll(async () => {
    prisma = await makeTestPrisma();
    // lib/prisma.ts가 TEST_DATABASE_URL로 만들어진 뒤에 불러와야 같은 클라이언트를 쓴다.
    partners = await import('../../services/partnerService.js');
    merge = await import('../../services/partnerMergeService.js');

    await prisma.organization.createMany({
      data: [
        { id: org, name: '통합테스트 단체병합', code: org.slice(0, 20) },
        { id: orgB, name: '통합테스트 단체병합B', code: orgB.slice(0, 20) },
      ],
    });
    await prisma.user.create({
      data: { id: user, email: `${user}@test.local`, name: '담당자', role: 'admin', organizationId: org },
    });
    await prisma.category.create({
      data: {
        id: cat, organizationId: org, level: 1, path: `/${cat}`, name: '상가인사캠페인',
        isLeaf: true, fiscalYear: 2026, assignedUserIds: [], sessionLabels: [], assignedTeamIds: [],
      },
    });
    await prisma.partnerType.createMany({
      data: [
        { id: tShop, organizationId: org, name: '상가(공항동)' },
        { id: tDonor, organizationId: org, name: '후원처' },
        { id: tOther, organizationId: orgB, name: '타기관 유형' },
      ],
    });
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.performanceRecord.deleteMany({ where: { organizationId: { in: [org, orgB] } } });
    await prisma.partnerOrganization.deleteMany({ where: { organizationId: { in: [org, orgB] } } });
    await prisma.partnerType.deleteMany({ where: { organizationId: { in: [org, orgB] } } });
    await prisma.category.deleteMany({ where: { organizationId: { in: [org, orgB] } } });
    await prisma.user.deleteMany({ where: { id: user } });
    await prisma.organization.deleteMany({ where: { id: { in: [org, orgB] } } });
    await prisma.$disconnect();
  });

  it('유형을 여러 개 붙여 등록하고, 다른 기관 유형은 거절한다', async () => {
    const created = await partners.createPartner(org, {
      name: '들녘', partnerTypeIds: [tShop, tDonor], isActive: true,
    });
    expect(created.partnerTypes.map((t) => t.id).sort()).toEqual([tDonor, tShop].sort());
    expect(created.partnerTypeId).toBe(tShop);

    await expect(partners.createPartner(org, { name: '들녘2', partnerTypeIds: [tOther], isActive: true }))
      .rejects.toMatchObject({ status: 404 });
    // 같은 이름·겹치는 유형은 409
    await expect(partners.createPartner(org, { name: '들녘', partnerTypeIds: [tDonor], isActive: true }))
      .rejects.toMatchObject({ status: 409 });
  });

  it('쓰이는 유형은 지울 수 없다(RESTRICT)', async () => {
    await expect(prisma.partnerType.delete({ where: { id: tDonor } })).rejects.toMatchObject({ code: 'P2003' });
  });

  it('병합: 겹치는 실적은 삭제 처리, 나머지는 옮기고, 유형을 합친 뒤 흡수 쪽을 지운다', async () => {
    const keep = await partners.createPartner(org, { name: '미누플레르', partnerTypeIds: [tShop], isActive: true });
    const dup = await partners.createPartner(org, {
      name: '미누플레르', partnerTypeIds: [tDonor], contactName: '김사장', isActive: true,
    });

    const base = { organizationId: org, categoryId: cat, createdById: user, recordType: 'PARTNER' as const, session: 1 };
    await prisma.performanceRecord.createMany({
      data: [
        { ...base, partnerId: keep.id, date: new Date('2026-10-01'), headCount: 3 },
        // 같은 날·같은 사업 — 남길 쪽과 겹친다
        { ...base, partnerId: dup.id, date: new Date('2026-10-01'), headCount: 5 },
        { ...base, partnerId: dup.id, date: new Date('2026-10-02'), headCount: 2 },
        // 이미 삭제된 실적도 옮겨져야 흡수 쪽을 지울 수 있다
        { ...base, partnerId: dup.id, date: new Date('2026-10-03'), headCount: 1, deletedAt: new Date() },
      ],
    });

    const preview = await merge.planPartnerMerge(org, keep.id, dup.id);
    expect(preview).toMatchObject({ performanceRecordsMoved: 1, performanceRecordsDropped: 1, fieldsFilled: ['contactName'] });

    const result = await merge.mergePartners(org, keep.id, dup.id);
    expect(result).toEqual(preview);

    const after = await partners.getPartner(org, keep.id);
    expect(after.partnerTypes.map((t) => t.id).sort()).toEqual([tDonor, tShop].sort());
    expect(after.contactName).toBe('김사장');

    // 살아 있는 실적: 10/1(남길 쪽 원래 것) + 10/2(옮겨 온 것)
    const live = await prisma.performanceRecord.findMany({ where: { organizationId: org, partnerId: keep.id } });
    expect(live.map((r) => r.date.toISOString().slice(0, 10)).sort()).toEqual(['2026-10-01', '2026-10-02']);
    expect(live.find((r) => r.date.toISOString().startsWith('2026-10-01'))?.headCount).toBe(3);
    // 흡수 쪽에 남은 실적은 없다 — 살아 있는 것도, 삭제 처리된 것도(deletedAt을 명시하면 확장이 비켜 준다)
    expect(await prisma.performanceRecord.count({ where: { organizationId: org, partnerId: dup.id } })).toBe(0);
    expect(await prisma.performanceRecord.count({
      where: { organizationId: org, partnerId: dup.id, deletedAt: { not: null } },
    })).toBe(0);
    // 겹쳐서 삭제 처리된 10/1 사본과 원래 삭제돼 있던 10/3이 남길 쪽에 붙어 있다
    expect(await prisma.performanceRecord.count({
      where: { organizationId: org, partnerId: keep.id, deletedAt: { not: null } },
    })).toBe(2);

    await expect(partners.getPartner(org, dup.id)).rejects.toMatchObject({ status: 404 });
    // 연결도 CASCADE로 사라졌다
    expect(await prisma.partnerOrganizationType.count({ where: { organizationId: org, partnerId: dup.id } })).toBe(0);
  });

  it('다른 기관 단체와는 합칠 수 없다', async () => {
    const mine = await partners.createPartner(org, { name: '우리단체', partnerTypeIds: [tShop], isActive: true });
    const theirType = await prisma.partnerType.findFirstOrThrow({ where: { organizationId: orgB, id: tOther } });
    const theirs = await partners.createPartner(orgB, { name: '남의단체', partnerTypeIds: [theirType.id], isActive: true });

    await expect(merge.mergePartners(org, mine.id, theirs.id)).rejects.toMatchObject({ status: 404 });
  });
});
