/**
 * 기관 영구 삭제(파기) 통합 테스트 — 실제 PostgreSQL 필요.
 *
 * 파기는 되돌릴 수 없다. 단위 테스트(organizationPurge.test.ts)는 Prisma 를 모킹하므로
 * 아래 두 가지는 여기서만 검증된다.
 *   1. FK(대부분 RESTRICT)가 실제로 이 순서를 허용하는가 — 순서가 틀리면 트랜잭션이 깨진다.
 *   2. **다른 기관의 데이터는 1행도 줄지 않는가** — 가장 중요한 안전장치.
 *
 * Firestore·Storage 는 이 환경에 없으므로 모킹한다(외부 정리는 단위 테스트가 본다).
 * TEST_DATABASE_URL 미설정 시 전부 skip. 실행 방법은 README.md 참고.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { SKIP_DB_TESTS, makeTestPrisma, fixtureId } from './setup.js';

vi.mock('firebase-admin/firestore', () => ({
  getFirestore: () => ({
    recursiveDelete: async () => undefined,
    collection: () => ({
      doc: () => ({}),
      where: () => ({ limit: () => ({ get: async () => ({ empty: true, docs: [] }) }) }),
    }),
    batch: () => ({ delete: () => undefined, commit: async () => undefined }),
  }),
}));
vi.mock('firebase-admin/storage', () => ({
  getStorage: () => ({ bucket: () => ({ deleteFiles: async () => undefined }) }),
}));

type Prisma = Awaited<ReturnType<typeof makeTestPrisma>>;

interface Fixture {
  org: string;
  user: string;
  client: string;
  payment: string;
}

describe.skipIf(SKIP_DB_TESTS)('기관 영구 삭제 — 실제 DB', () => {
  let prisma: Prisma;
  const A = makeIds('A');
  const B = makeIds('B');

  function makeIds(label: string): Fixture {
    return { org: fixtureId(`purgeOrg${label}`), user: fixtureId(`purgeUser${label}`), client: fixtureId(`purgeClient${label}`), payment: fixtureId(`purgePay${label}`) };
  }

  /** 기관 하나에 파기 대상 표를 전부 한 행 이상 채운다. */
  async function seed(f: Fixture, status: 'approved' | 'deleted') {
    await prisma.organization.create({
      data: {
        id: f.org, name: `파기테스트 ${f.org}`, code: f.org.slice(0, 20), status,
        applicantEmail: 'applicant@test.local', applicantName: '신청자', applicantPhone: '010-0000-0000',
        representativeName: '대표자', address: '서울시', phone: '02-000-0000', inviteCode: f.org.slice(-8),
      },
    });
    const team = await prisma.team.create({ data: { organizationId: f.org, name: '1팀' } });
    await prisma.user.create({
      data: { id: f.user, email: `${f.user}@test.local`, name: '직원', role: 'admin', organizationId: f.org, teamId: team.id },
    });
    const district = await prisma.adminDistrict.create({ data: { organizationId: f.org, name: '행정동' } });
    const bracket = await prisma.incomeBracket.create({ data: { organizationId: f.org, name: '기초' } });
    await prisma.categoryYearPolicy.create({ data: { organizationId: f.org, fiscalYear: 2026, levelLabels: [] } });
    const parent = await prisma.category.create({
      data: { organizationId: f.org, level: 1, path: `/${f.org}`, name: '상위', isLeaf: false, fiscalYear: 2026, assignedUserIds: [], sessionLabels: [], assignedTeamIds: [] },
    });
    const leaf = await prisma.category.create({
      data: { organizationId: f.org, parentId: parent.id, level: 2, path: `/${f.org}/leaf`, name: '세부', isLeaf: true, fiscalYear: 2026, assignedUserIds: [f.user], sessionLabels: [], assignedTeamIds: [] },
    });
    await prisma.client.create({ data: { id: f.client, organizationId: f.org, clientNumber: `C-${f.client.slice(-6)}`, name: '이용자' } });
    await prisma.clientProfile.create({
      data: { clientId: f.client, birthDate: new Date('1950-01-01'), phone: '010-1111-2222', address: '주소', adminDistrictId: district.id, incomeBracketId: bracket.id },
    });
    await prisma.clientStatusChange.create({ data: { clientId: f.client, organizationId: f.org, action: 'close', reason: '사유', userId: f.user } });
    const ptype = await prisma.partnerType.create({ data: { organizationId: f.org, name: '학교' } });
    const partner = await prisma.partnerOrganization.create({ data: { organizationId: f.org, partnerTypeId: ptype.id, name: '단체', contactName: '담당', phone: '010' } });
    await prisma.programEnrollment.create({ data: { organizationId: f.org, categoryId: leaf.id, clientId: f.client, registeredById: f.user } });
    await prisma.counselingRecord.create({
      data: { organizationId: f.org, userId: f.user, clientId: f.client, date: new Date('2026-05-01'), type: 'INDIVIDUAL', method: 'PHONE', content: '상담 내용' },
    });
    const base = { categoryId: leaf.id, date: new Date('2026-05-01'), createdById: f.user, organizationId: f.org };
    await prisma.performanceRecord.create({ data: { ...base, recordType: 'INDIVIDUAL', session: 1, clientId: f.client } });
    await prisma.performanceRecord.create({ data: { ...base, recordType: 'PARTNER', session: 1, partnerId: partner.id, headCount: 5 } });
    // soft delete 된 실적 — 파기는 이것까지 지워야 한다.
    await prisma.performanceRecord.create({ data: { ...base, recordType: 'INDIVIDUAL', session: 2, clientId: f.client, deletedAt: new Date() } });
    await prisma.performanceChangeLog.create({ data: { organizationId: f.org, action: 'CREATE', source: 'single', actorUid: f.user } });
    await prisma.payment.create({
      data: { id: f.payment, organizationId: f.org, uid: f.user, paymentKey: f.payment, orderId: f.payment, totalAmount: 1000, method: '카드', status: 'DONE' },
    });
  }

  /** 기관의 표별 행 수. soft delete 된 실적도 센다. */
  async function countAll(orgId: string, clientId: string) {
    const where = { organizationId: orgId };
    return {
      // 활성분(확장이 deletedAt: null 을 넣는다) + 삭제분(deletedAt 을 명시하면 덮어쓰지 않는다)
      performanceRecords: await prisma.performanceRecord.count({ where })
        + await prisma.performanceRecord.count({ where: { organizationId: orgId, deletedAt: { not: null } } }),
      counselingRecords: await prisma.counselingRecord.count({ where }),
      programEnrollments: await prisma.programEnrollment.count({ where }),
      clientStatusChanges: await prisma.clientStatusChange.count({ where }),
      clients: await prisma.client.count({ where }),
      clientProfiles: await prisma.clientProfile.count({ where: { clientId } }),
      categories: await prisma.category.count({ where }),
      categoryYearPolicies: await prisma.categoryYearPolicy.count({ where }),
      partnerOrganizations: await prisma.partnerOrganization.count({ where }),
      partnerTypes: await prisma.partnerType.count({ where }),
      adminDistricts: await prisma.adminDistrict.count({ where }),
      incomeBrackets: await prisma.incomeBracket.count({ where }),
      teams: await prisma.team.count({ where }),
      performanceChangeLogs: await prisma.performanceChangeLog.count({ where }),
      payments: await prisma.payment.count({ where }),
    };
  }

  /** 파기에 쓰는 소속 해제 — Firebase 클레임 대신 PG 부분만 한다. */
  const detach = (uid: string) =>
    prisma.user.update({ where: { id: uid }, data: { organizationId: null, teamId: null } });

  beforeAll(async () => {
    prisma = await makeTestPrisma();
    await seed(A, 'deleted');
    await seed(B, 'approved');
  });

  afterAll(async () => {
    if (!prisma) return;
    const orgs = [A.org, B.org];
    const where = { organizationId: { in: orgs } };
    await prisma.performanceRecord.deleteMany({ where });
    await prisma.counselingRecord.deleteMany({ where });
    await prisma.programEnrollment.deleteMany({ where });
    await prisma.client.deleteMany({ where });
    await prisma.category.deleteMany({ where });
    await prisma.categoryYearPolicy.deleteMany({ where });
    await prisma.partnerOrganization.deleteMany({ where });
    await prisma.partnerType.deleteMany({ where });
    await prisma.adminDistrict.deleteMany({ where });
    await prisma.incomeBracket.deleteMany({ where });
    await prisma.user.deleteMany({ where: { id: { in: [A.user, B.user] } } });
    await prisma.team.deleteMany({ where });
    await prisma.performanceChangeLog.deleteMany({ where });
    await prisma.payment.deleteMany({ where });
    await prisma.auditLog.deleteMany({ where: { targetId: { in: orgs } } });
    await prisma.organization.deleteMany({ where: { id: { in: orgs } } });
    await prisma.$disconnect();
  });

  it('승인된 기관은 파기를 거부하고 아무것도 지우지 않는다', async () => {
    const { purgeOrganizationData } = await import('../../services/organizationPurgeService.js');
    const before = await countAll(B.org, B.client);

    await expect(purgeOrganizationData(B.org, detach, 'sa-it')).rejects.toMatchObject({ status: 409 });

    expect(await countAll(B.org, B.client)).toEqual(before);
  });

  it('삭제(유예) 기관을 파기하면 그 기관 데이터는 0행, 다른 기관은 1행도 줄지 않는다', async () => {
    const { purgeOrganizationData } = await import('../../services/organizationPurgeService.js');
    const beforeA = await countAll(A.org, A.client);
    const beforeB = await countAll(B.org, B.client);
    // 픽스처가 정말 모든 표를 채웠는지 — 비어 있으면 "0행"이 아무것도 증명하지 못한다.
    for (const [k, v] of Object.entries(beforeA)) expect(v, `seed ${k}`).toBeGreaterThan(0);

    const res = await purgeOrganizationData(A.org, detach, 'sa-it');

    expect(res.ok).toBe(true);
    const afterA = await countAll(A.org, A.client);
    const { payments, ...purged } = afterA;
    for (const [k, v] of Object.entries(purged)) expect(v, `A.${k}`).toBe(0);
    // 결제 기록은 세법상 보관(결정 D1).
    expect(payments).toBe(beforeA.payments);

    // 가장 중요한 단언 — 다른 기관은 그대로다.
    expect(await countAll(B.org, B.client)).toEqual(beforeB);
  });

  it('기관 행은 이름만 남은 묘비, 직원 계정은 남고 소속만 풀린다, 감사 로그가 남는다', async () => {
    const org = await prisma.organization.findUnique({ where: { id: A.org } });
    expect(org).toMatchObject({
      name: `파기테스트 ${A.org}`,
      status: 'deleted',
      applicantEmail: null, applicantName: null, applicantPhone: null,
      representativeName: null, address: null, phone: null, inviteCode: null,
    });
    expect(org!.purgedAt).toBeInstanceOf(Date);

    const user = await prisma.user.findUnique({ where: { id: A.user } });
    expect(user).toMatchObject({ organizationId: null, teamId: null });

    const audit = await prisma.auditLog.findFirst({ where: { targetId: A.org, action: 'ORGANIZATION_PURGE' } });
    expect(audit?.actorUid).toBe('sa-it');
    expect((audit?.metadata as { deleted: { clients: number } }).deleted.clients).toBe(1);
  });

  it('이미 파기된 기관에 다시 부르면 실패하지 않는다(멱등)', async () => {
    const { purgeOrganizationData } = await import('../../services/organizationPurgeService.js');
    const res = await purgeOrganizationData(A.org, detach, 'sa-it');
    expect(res.ok).toBe(true);
    expect(Object.values(res.deleted).every((n) => n === 0)).toBe(true);
  });
});
