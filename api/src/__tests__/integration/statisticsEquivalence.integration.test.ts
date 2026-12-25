/**
 * 통계 집계 동등성 — SQL 이관 전에 현재 결과를 못박는 기준선.
 *
 * statisticsPerformanceService의 세 함수는 기간 내 실적을 전부 메모리로 올려 Set으로
 * 실인원을 센다. groupBy 호출은 0회다. lib/statsGuard.ts가 30만 건 상한으로 막고 있고,
 * 그 주석이 "동등성 통합 테스트를 갖춘 뒤" 이관하라고 명시한다(2026-09-03 전수 감사,
 * 쿼리 성능 5.0/10). 이 파일이 그 전제다.
 *
 * ## 이 테스트는 집계 로직을 한 줄도 바꾸지 않는다
 * 기대값은 스냅샷이 아니라 **손으로 계산한 명시값**이다. 스냅샷은 구현이 틀린 채로도
 * 통과하므로 이관 검증에 쓸 수 없다. 아래 픽스처는 그 계산을 사람이 따라갈 수 있을
 * 만큼 작게 잡았다 — 이용자를 30명 늘려도 분기 커버리지는 그대로이고 기대값을 잘못
 * 적을 위험만 커진다.
 *
 * ## 픽스처가 덮는 것
 *   · 5유형 전부 (INDIVIDUAL·ATTENDANCE·AGGREGATE·PARTNER·STAFF)
 *   · 같은 이용자 중복 참여 (실인원 ≠ 연인원)
 *   · 같은 (날짜, 회차)를 공유하는 두 행 (회차 중복 제거)
 *   · soft delete된 행 제외
 *   · 기간 밖 행 제외
 *   · 타 기관 행 제외
 *   · 성별 미상 이용자
 *   · leaf가 둘 — 하나는 실적이 없다
 *
 * TEST_DATABASE_URL 미설정 시 전부 skip. 실행 방법은 README.md 참고.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { SKIP_DB_TESTS, makeTestPrisma, fixtureId } from './setup.js';

type Prisma = Awaited<ReturnType<typeof makeTestPrisma>>;

// 서비스를 최상단에서 import하면 그 안의 lib/prisma.ts가 DATABASE_URL을 읽어 버린다 —
// makeTestPrisma()가 TEST_DATABASE_URL로 바꾸기 전이라 운영/미설정 URL로 초기화된다.
// setup.ts가 같은 이유로 동적 import를 쓴다.
type StatsService = typeof import('../../services/statisticsPerformanceService.js');
let stats: StatsService;

const FROM = new Date('2026-03-01T00:00:00Z');
const TO = new Date('2026-03-31T00:00:00Z');
const FISCAL_YEAR = 2026;

describe.skipIf(SKIP_DB_TESTS)('통계 집계 동등성 기준선', () => {
  let prisma: Prisma;

  const orgA = fixtureId('statsOrgA');
  const orgB = fixtureId('statsOrgB');
  const userA = fixtureId('statsUserA');
  const rootA = fixtureId('statsRootA');
  const midA = fixtureId('statsMidA');
  const leaf1 = fixtureId('statsLeaf1');
  const leaf2 = fixtureId('statsLeaf2');
  const leafB = fixtureId('statsLeafB');
  const ptype1 = fixtureId('statsPtype1');
  const partner1 = fixtureId('statsPartner1');

  // c1 남·1950년생(기준일 2026-03-31에 만 76세 → 70대)
  // c2 여·1980년생(만 46세 → 40대)
  // c3 성별·생년 미상(→ 미상)
  const c1 = fixtureId('statsC1');
  const c2 = fixtureId('statsC2');
  const c3 = fixtureId('statsC3');
  const cB = fixtureId('statsCB');

  beforeAll(async () => {
    prisma = await makeTestPrisma();
    stats = await import('../../services/statisticsPerformanceService.js');

    await prisma.organization.createMany({
      data: [
        { id: orgA, name: '통계 기관A', code: orgA.slice(0, 20) },
        { id: orgB, name: '통계 기관B', code: orgB.slice(0, 20) },
      ],
    });
    await prisma.user.create({
      data: { id: userA, email: `${userA}@test.local`, name: '통계 직원', role: 'admin', organizationId: orgA },
    });

    const cat = (id: string, orgId: string, parentId: string | null, level: number, path: string, name: string, isLeaf: boolean) => ({
      id, organizationId: orgId, parentId, level, path, name, isLeaf,
      fiscalYear: FISCAL_YEAR, assignedUserIds: [], assignedTeamIds: [], instructorUserIds: [], sessionLabels: [],
    });

    // 3단 트리: 루트 → 중간 → leaf 2개. leaf2는 실적이 없다(빈 결과 케이스).
    await prisma.category.createMany({
      data: [
        cat(rootA, orgA, null, 0, `/${rootA}`, '복지', false),
        cat(midA, orgA, rootA, 1, `/${rootA}/교육`, '교육', false),
        cat(leaf1, orgA, midA, 2, `/${rootA}/교육/한글`, '한글교실', true),
        cat(leaf2, orgA, midA, 2, `/${rootA}/교육/컴퓨터`, '컴퓨터교실', true),
        cat(leafB, orgB, null, 0, `/${leafB}`, '타기관 사업', true),
      ],
    });

    // clientNumber는 VarChar(20)이다. fixtureId가 이미 20자에 가까워 접미사를 붙이면 넘친다.
    // (organizationId, clientNumber) 유일성만 지키면 되므로 픽스처 id의 뒤 8자를 쓴다.
    const num = (id: string) => id.slice(-8);
    await prisma.client.createMany({
      data: [
        { id: c1, organizationId: orgA, clientNumber: num(c1), name: '남성이용자', status: 'active' },
        { id: c2, organizationId: orgA, clientNumber: num(c2), name: '여성이용자', status: 'active' },
        { id: c3, organizationId: orgA, clientNumber: num(c3), name: '미상이용자', status: 'active' },
        { id: cB, organizationId: orgB, clientNumber: num(cB), name: '타기관이용자', status: 'active' },
      ],
    });
    await prisma.clientProfile.createMany({
      data: [
        { clientId: c1, gender: 'male', birthDate: new Date('1950-01-01T00:00:00Z') },
        { clientId: c2, gender: 'female', birthDate: new Date('1980-01-01T00:00:00Z') },
        { clientId: c3 },
      ],
    });

    // PartnerOrganization.partnerTypeId는 필수다. 유형을 먼저 만든다.
    await prisma.partnerType.create({
      data: { id: ptype1, organizationId: orgA, name: '유관기관' },
    });
    await prisma.partnerOrganization.create({
      data: { id: partner1, organizationId: orgA, partnerTypeId: ptype1, name: '협력단체', isActive: true },
    });

    const base = { organizationId: orgA, categoryId: leaf1, createdById: userA };

    await prisma.performanceRecord.createMany({
      data: [
        // 같은 이용자가 두 번 — 실인원 1, 연인원 2
        { ...base, recordType: 'INDIVIDUAL', clientId: c1, isPaid: true, date: new Date('2026-03-02T00:00:00Z'), session: 1 },
        { ...base, recordType: 'INDIVIDUAL', clientId: c1, isPaid: true, date: new Date('2026-03-03T00:00:00Z'), session: 1 },
        // 위 첫 행과 같은 (날짜, 회차) — 회차 집합에서 하나로 합쳐져야 한다
        { ...base, recordType: 'ATTENDANCE', clientId: c2, isPaid: false, date: new Date('2026-03-02T00:00:00Z'), session: 1 },
        // 성별 미상
        { ...base, recordType: 'INDIVIDUAL', clientId: c3, isPaid: false, date: new Date('2026-03-04T00:00:00Z'), session: 1 },
        // 집계 4칸
        {
          ...base, recordType: 'AGGREGATE', date: new Date('2026-03-05T00:00:00Z'), session: 1,
          freeMaleCount: 3, freeFemaleCount: 2, paidMaleCount: 1, paidFemaleCount: 4,
        },
        // 단체
        { ...base, recordType: 'PARTNER', partnerId: partner1, headCount: 20, date: new Date('2026-03-06T00:00:00Z'), session: 1 },
        // 직원 — 회차 집합이 따로다
        { ...base, recordType: 'STAFF', participantUserId: userA, date: new Date('2026-03-07T00:00:00Z'), session: 1 },
        // 기간 밖 — 제외돼야 한다
        { ...base, recordType: 'INDIVIDUAL', clientId: c1, isPaid: true, date: new Date('2026-05-01T00:00:00Z'), session: 1 },
        // 타 기관 — 제외돼야 한다
        {
          organizationId: orgB, categoryId: leafB, createdById: userA,
          recordType: 'INDIVIDUAL', clientId: cB, isPaid: true,
          date: new Date('2026-03-10T00:00:00Z'), session: 1,
        },
      ],
    });

    // soft delete된 행 — 확장이 자동 제외해야 한다.
    // 확장이 읽기만 거르므로 생성 후 deletedAt을 직접 찍는다.
    const doomed = await prisma.performanceRecord.create({
      data: { ...base, recordType: 'INDIVIDUAL', clientId: c2, isPaid: true, date: new Date('2026-03-08T00:00:00Z'), session: 1 },
    });
    await prisma.performanceRecord.update({ where: { id: doomed.id }, data: { deletedAt: new Date() } });
  });

  afterAll(async () => {
    await prisma.performanceRecord.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } });
    await prisma.programEnrollment.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } });
    await prisma.partnerOrganization.deleteMany({ where: { organizationId: orgA } });
    await prisma.partnerType.deleteMany({ where: { organizationId: orgA } });
    await prisma.clientProfile.deleteMany({ where: { clientId: { in: [c1, c2, c3, cB] } } });
    await prisma.client.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } });
    await prisma.category.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } });
    await prisma.user.deleteMany({ where: { id: userA } });
    await prisma.organization.deleteMany({ where: { id: { in: [orgA, orgB] } } });
  });

  // ── 1. 사업 분류별 ────────────────────────────────────────────
  describe('getStatisticsByCategory', () => {
    async function run() {
      return stats.getStatisticsByCategory(orgA, 'admin', userA, null, FROM, TO);
    }

    it('leaf 두 개가 모두 행으로 나온다 — 실적이 없는 leaf도 0으로', async () => {
      const { rows } = await run();
      const ids = rows.map((r) => r.categoryId).sort();
      expect(ids).toEqual([leaf1, leaf2].sort());
    });

    it('회차는 (날짜, 회차) 조합으로 센다 — 같은 조합의 두 행은 하나다', async () => {
      const { rows } = await run();
      const row = rows.find((r) => r.categoryId === leaf1)!;
      // 03-02(개별+출석 합쳐 1) · 03-03 · 03-04 · 03-05(집계) · 03-06(단체) = 5
      // STAFF(03-07)는 staffSessions로 따로 센다.
      expect(row.sessions).toBe(5);
      expect(row.staffSessions).toBe(1);
      expect(row.staffCount).toBe(1);
    });

    it('실인원과 연인원이 갈린다 — 같은 이용자 2회 참여', async () => {
      const { rows } = await run();
      const row = rows.find((r) => r.categoryId === leaf1)!;
      expect(row.uniquePaidMale).toBe(1);   // c1
      expect(row.totalPaidMale).toBe(3);    // 개별 2회 + 집계 1
      expect(row.uniqueClientTotal).toBe(3); // c1, c2, c3
    });

    it('성별·유무료 4칸과 미상이 각각 맞는다', async () => {
      const { rows } = await run();
      const row = rows.find((r) => r.categoryId === leaf1)!;
      expect(row.uniqueFreeFemale).toBe(1);  // c2
      expect(row.totalFreeFemale).toBe(3);   // 출석 1 + 집계 2
      expect(row.uniqueFreeMale).toBe(0);
      expect(row.totalFreeMale).toBe(3);     // 집계만
      expect(row.uniquePaidFemale).toBe(0);
      expect(row.totalPaidFemale).toBe(4);   // 집계만
      expect(row.uniqueUnknown).toBe(1);     // c3
      expect(row.totalUnknown).toBe(1);
    });

    it('단체와 합계가 맞는다', async () => {
      const { rows } = await run();
      const row = rows.find((r) => r.categoryId === leaf1)!;
      expect(row.partnerCount).toBe(1);
      expect(row.partnerHead).toBe(20);
      expect(row.uniqueTotal).toBe(4);   // 이용자 3 + 단체 1
      expect(row.totalAll).toBe(34);     // 3+4+3+3+1+20
    });

    it('실적이 없는 leaf는 전부 0이다', async () => {
      const { rows } = await run();
      const row = rows.find((r) => r.categoryId === leaf2)!;
      expect(row.sessions).toBe(0);
      expect(row.totalAll).toBe(0);
      expect(row.uniqueClientTotal).toBe(0);
    });

    it('soft delete·기간 밖·타 기관 행은 세지 않는다', async () => {
      const { rows } = await run();
      const row = rows.find((r) => r.categoryId === leaf1)!;
      // 지워진 c2 유료 행이 살아 있었다면 uniquePaidFemale=1, totalPaidFemale=5가 된다.
      expect(row.uniquePaidFemale).toBe(0);
      expect(row.totalPaidFemale).toBe(4);
      // 기간 밖 c1 행이 셌다면 totalPaidMale=4가 된다.
      expect(row.totalPaidMale).toBe(3);
      // 타 기관 leaf는 애초에 행에 없다.
      expect(rows.some((r) => r.categoryId === leafB)).toBe(false);
    });

    it('기간을 좁히면 그만큼만 센다', async () => {
      const { rows } = await stats.getStatisticsByCategory(
        orgA, 'admin', userA, null,
        new Date('2026-03-02T00:00:00Z'), new Date('2026-03-03T00:00:00Z'),
      );
      const row = rows.find((r) => r.categoryId === leaf1)!;
      expect(row.sessions).toBe(2);        // 03-02, 03-03
      expect(row.totalPaidMale).toBe(2);   // 개별 2회만
      expect(row.partnerHead).toBe(0);
    });

    it('상위 노드를 지정하면 하위 leaf가 모두 포함된다', async () => {
      const { rows } = await stats.getStatisticsByCategory(orgA, 'admin', userA, null, FROM, TO, undefined, midA);
      expect(rows.map((r) => r.categoryId).sort()).toEqual([leaf1, leaf2].sort());
    });
  });

  // ── 2. 나이대별 ───────────────────────────────────────────────
  describe('getStatisticsByAge', () => {
    async function bandsOfLeaf1() {
      const { rows } = await stats.getStatisticsByAge(orgA, 'admin', userA, null, FROM, TO);
      return new Map(rows.filter((r) => r.categoryId === leaf1).map((r) => [r.ageBand, r]));
    }

    it('leaf마다 모든 연령대 행이 나온다 (0이어도)', async () => {
      const bands = await bandsOfLeaf1();
      // AGE_BAND_ORDER: 0대~90대 이상 + 미상 = 11
      expect(bands.size).toBe(11);
    });

    it('1950년생 남성은 70대에 들어간다 — 기준일은 조회 종료일', async () => {
      const bands = await bandsOfLeaf1();
      const row = bands.get('70대')!;
      expect(row.uniquePaidMale).toBe(1);
      expect(row.totalPaidMale).toBe(2);   // 집계는 이용자가 없어 나이대에 안 들어간다
      expect(row.total).toBe(2);
    });

    it('1980년생 여성은 40대에 들어간다', async () => {
      const bands = await bandsOfLeaf1();
      const row = bands.get('40대')!;
      expect(row.uniqueFreeFemale).toBe(1);
      expect(row.totalFreeFemale).toBe(1);
    });

    it('생년 미상은 미상 대역으로 간다', async () => {
      const bands = await bandsOfLeaf1();
      // c3는 성별도 미상이라 4칸 어디에도 들어가지 않는다 — 대역 행은 있어도 값은 0이다.
      const row = bands.get('미상')!;
      expect(row.total).toBe(0);
    });

    it('AGGREGATE·PARTNER·STAFF는 나이대 집계에 들어가지 않는다', async () => {
      const bands = await bandsOfLeaf1();
      const sum = [...bands.values()].reduce((acc, r) => acc + r.total, 0);
      // 개별/출석만: c1 2회 + c2 1회 = 3 (c3는 성별 미상이라 4칸에서 빠진다)
      expect(sum).toBe(3);
    });

    it('soft delete된 행은 나이대에서도 빠진다', async () => {
      const bands = await bandsOfLeaf1();
      // 지워진 c2 유료 행이 살아 있었다면 40대 uniquePaidFemale=1이 된다.
      expect(bands.get('40대')!.uniquePaidFemale).toBe(0);
    });
  });

  // ── 3. 실적 종합 ──────────────────────────────────────────────
  describe('getPerformanceOverview', () => {
    async function run() {
      return stats.getPerformanceOverview(orgA, 'admin', userA, null, FROM, TO);
    }

    it('실인원은 개별·출석에 등장한 이용자 수 + 참여한 단체 수다', async () => {
      const r = await run();
      // 2026-09-16 변경: 단체는 참여자 개인을 식별하지 않지만 단체 자체가 하나의 참여
      // 주체다. 사업 분류별 통계 탭(statisticsGrouping의 uniqueTotal)은 진작 그렇게
      // 세고 있었는데 현황판만 0으로 셌다. 이용자 3명 + 단체 1곳 = 4.
      expect(r.uniqueClients).toBe(4);
    });

    it('개별 연인원과 집계 인원이 따로 계산된다', async () => {
      const r = await run();
      expect(r.individualTotal).toBe(4);          // c1 2회 + c2 + c3
      // aggregateTotal은 이름과 달리 AGGREGATE 4칸 합에 PARTNER headCount까지 더한다
      // (statisticsPerformanceService의 AGGREGATE·PARTNER 두 case가 같은 변수에 누적).
      // 이관 시 이 합산 규칙이 바뀌면 화면 숫자가 달라진다 — 기준선으로 못박는다.
      expect(r.aggregateTotal).toBe((3 + 2 + 1 + 4) + 20);
    });

    it('성별·유무료 breakdown이 맞는다', async () => {
      const r = await run();
      expect(r.breakdown.paidMale).toBe(2);     // c1 2회
      expect(r.breakdown.freeFemale).toBe(1);   // c2
      expect(r.breakdown.freeUnknown).toBe(1);  // c3
      expect(r.breakdown.paidFemale).toBe(0);
      expect(r.breakdown.freeMale).toBe(0);
      expect(r.breakdown.paidUnknown).toBe(0);
    });

    it('사업별 집계는 실적 없는 leaf를 아예 빼고 준다', async () => {
      const r = await run();
      // byCategory 원소에는 categoryId가 없다(name·path·total·unique뿐). 이름으로 센다.
      const byName = new Map(r.byCategory.map((c) => [c.name, c]));
      // total·unique가 둘 다 0인 leaf는 filter로 떨어진다 — 실적 없는 컴퓨터교실은 없다.
      expect(byName.has('컴퓨터교실')).toBe(false);
      expect(byName.size).toBe(1);
      // 개별·출석 4 + 집계 10 + 단체 headCount 20
      expect(byName.get('한글교실')!.total).toBe(34);
      // 이용자 3명 + 단체 1곳(같은 단체가 여러 번 와도 1).
      expect(byName.get('한글교실')!.unique).toBe(4);
    });

    it('타 기관 실적은 섞이지 않는다', async () => {
      const r = await run();
      // 이 기관 것만: 이용자 3명 + 단체 1곳. 타 기관 이용자가 섞였다면 5가 된다.
      expect(r.uniqueClients).toBe(4);
    });

    it('연령 분포는 값이 있는 대역만 담는다', async () => {
      const r = await run();
      const byBand = new Map(r.age.map((a) => [a.band, a]));

      // c1(70대 남) 2회, c2(40대 여) 1회, c3(생년 미상) 1회 — 셋만 남는다.
      expect([...byBand.keys()].sort()).toEqual(['40대', '70대', '미상'].sort());
      expect(byBand.get('70대')!.male).toBe(2);
      expect(byBand.get('40대')!.female).toBe(1);
      expect(byBand.get('미상')!.unknown).toBe(1);
      // 나이대별 함수와 달리 여기는 성별 미상도 센다 — 두 함수의 total이 다른 이유다.
      expect(byBand.get('미상')!.total).toBe(1);
    });
  });

  // ── SQL 이관: 옛 구현과 나란히 비교 ────────────────────────────
  // 위 기준선은 손으로 계산한 값으로 "새 구현이 맞다"를 본다. 여기서는 무작위 픽스처(고정 시드)로
  // "새 구현이 옛 구현과 같다"를 본다 — 손 계산으로는 덮기 어려운 조합(같은 이용자의 유료·무료 혼재,
  // 여러 leaf 에 걸친 이용자의 합집합, null isPaid, 'other' 성별, 프로필 없는 이용자, soft delete,
  // 기간 경계)을 한꺼번에 흔든다.
  describe('groupBy 구현이 옛 JS 구현과 같다 (사업 분류별·나이대별·실적 종합)', () => {
    type Legacy = typeof import('./legacy/statisticsByCategoryLegacy.js');
    type LegacyOA = typeof import('./legacy/statisticsOverviewAgeLegacy.js');
    let legacy: Legacy;
    let legacyOA: LegacyOA;

    const orgR = fixtureId('statsOrgR');
    const userR = fixtureId('statsUserR');
    const userR2 = fixtureId('statsUserR2');
    const rootR = fixtureId('statsRootR');
    const midX = fixtureId('statsMidX');
    const midY = fixtureId('statsMidY');
    const leafX1 = fixtureId('statsLeafX1');
    const leafX2 = fixtureId('statsLeafX2');
    const leafY1 = fixtureId('statsLeafY1');
    const leafY2 = fixtureId('statsLeafY2');
    const leafZ = fixtureId('statsLeafZ');
    const ptypeR = fixtureId('statsPtypeR');
    const partnersR = [1, 2, 3].map((i) => fixtureId(`statsPartnerR${i}`));
    const clientsR = Array.from({ length: 14 }, (_, i) => fixtureId(`statsCR${i}`));
    const bracketsR = [1, 2, 3].map((i) => fixtureId(`statsIncR${i}`));

    const RFROM = new Date('2026-04-03T00:00:00Z');
    const RTO = new Date('2026-04-17T00:00:00Z');

    // 결정적 난수 — 실패를 재현할 수 있어야 한다
    function mulberry32(seed: number) {
      let a = seed;
      return () => {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }

    beforeAll(async () => {
      legacy = await import('./legacy/statisticsByCategoryLegacy.js');
      legacyOA = await import('./legacy/statisticsOverviewAgeLegacy.js');
      const rnd = mulberry32(20260925);
      const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!;

      await prisma.organization.create({
        data: {
          id: orgR, name: '통계 기관R', code: orgR.slice(0, 20),
          // 실적 종합의 추가필드 분포 — select(옵션 순서 정렬)·number(구간) 둘 다 흔든다
          clientExtraFieldsDef: [
            { key: 'housing', label: '주거', type: 'select', options: ['자가', '전세', '월세'], analyze: true },
            { key: 'members', label: '가구원', type: 'number', bucketSize: 2, analyze: true },
          ],
        },
      });
      await prisma.incomeBracket.createMany({
        data: bracketsR.map((id, i) => ({ id, organizationId: orgR, name: ['기초', '차상위', '일반'][i]!, order: i })),
      });
      await prisma.user.createMany({
        data: [
          { id: userR, email: `${userR}@test.local`, name: '관리자R', role: 'admin', organizationId: orgR },
          { id: userR2, email: `${userR2}@test.local`, name: '강사R', role: 'instructor', organizationId: orgR },
        ],
      });

      const cat = (
        id: string, parentId: string | null, level: number, path: string, name: string, isLeaf: boolean,
        assigned: string[] = [],
      ) => ({
        id, organizationId: orgR, parentId, level, path, name, isLeaf,
        fiscalYear: FISCAL_YEAR, assignedUserIds: assigned, assignedTeamIds: [], instructorUserIds: [], sessionLabels: [],
      });
      // 깊이가 섞인 트리: leafZ 는 루트 바로 아래(2단), 나머지는 3단
      await prisma.category.createMany({
        data: [
          cat(rootR, null, 0, `/${rootR}`, '루트R', false),
          cat(midX, rootR, 1, `/${rootR}/X`, '중X', false),
          cat(midY, rootR, 1, `/${rootR}/Y`, '중Y', false),
          cat(leafX1, midX, 2, `/${rootR}/X/1`, 'X1', true, [userR2]),
          cat(leafX2, midX, 2, `/${rootR}/X/2`, 'X2', true, [userR]),
          cat(leafY1, midY, 2, `/${rootR}/Y/1`, 'Y1', true),
          cat(leafY2, midY, 2, `/${rootR}/Y/2`, 'Y2', true, [userR]),
          cat(leafZ, rootR, 1, `/${rootR}/Z`, 'Z', true),
        ],
      });

      await prisma.client.createMany({
        data: clientsR.map((id, i) => ({
          id, organizationId: orgR, clientNumber: `R${i}-${id.slice(-6)}`, name: `이용자R${i}`, status: 'active' as const,
        })),
      });
      // 성별 네 갈래: 남·여·기타·프로필 없음
      const genders = ['male', 'female', 'other', null] as const;
      const births = [
        new Date('1952-02-29T00:00:00Z'), // 윤일생 — 만 나이 경계
        new Date('1960-04-17T00:00:00Z'), // 조회 종료일(04-17)이 생일
        new Date('1975-12-31T00:00:00Z'),
        new Date('1988-01-01T00:00:00Z'),
        new Date('2001-06-15T00:00:00Z'),
        null,
      ];
      await prisma.clientProfile.createMany({
        data: clientsR.flatMap((clientId, i) => {
          const gender = genders[i % 4];
          if (!gender) return [];
          const r = rnd();
          return [{
            clientId,
            gender,
            birthDate: births[i % births.length] ?? null,
            incomeBracketId: r < 0.25 ? null : bracketsR[Math.floor(rnd() * bracketsR.length)]!,
            extraValues: rnd() < 0.2 ? undefined : {
              housing: pick(['자가', '전세', '월세', '기타'] as const),
              ...(rnd() < 0.7 ? { members: Math.floor(rnd() * 7) } : {}),
            },
          }];
        }),
      });

      await prisma.partnerType.create({ data: { id: ptypeR, organizationId: orgR, name: '유형R' } });
      await prisma.partnerOrganization.createMany({
        data: partnersR.map((id, i) => ({ id, organizationId: orgR, partnerTypeId: ptypeR, name: `단체R${i}`, isActive: true })),
      });

      const leavesR = [leafX1, leafX2, leafY1, leafY2, leafZ];
      const rows: Record<string, unknown>[] = [];
      // 기간 경계 바깥(04-01·04-02, 04-18~04-20)까지 만들어 제외가 같은지 본다
      for (const categoryId of leavesR) {
        for (let day = 1; day <= 20; day++) {
          const date = new Date(Date.UTC(2026, 3, day));
          for (let session = 1; session <= 2; session++) {
            const base = { organizationId: orgR, categoryId, createdById: userR, date, session };
            for (const clientId of clientsR) {
              if (rnd() >= 0.3) continue;
              rows.push({
                ...base,
                recordType: rnd() < 0.5 ? 'INDIVIDUAL' : 'ATTENDANCE',
                clientId,
                isPaid: pick([true, false, null] as const),
                // 10%는 soft delete — 유일성 인덱스는 활성 행만 보므로 함께 두어도 된다
                deletedAt: rnd() < 0.1 ? new Date() : null,
              });
            }
            if (rnd() < 0.25) {
              rows.push({
                ...base,
                recordType: 'AGGREGATE',
                freeMaleCount: rnd() < 0.2 ? null : Math.floor(rnd() * 5),
                freeFemaleCount: Math.floor(rnd() * 5),
                paidMaleCount: rnd() < 0.2 ? null : Math.floor(rnd() * 3),
                paidFemaleCount: Math.floor(rnd() * 3),
                deletedAt: rnd() < 0.1 ? new Date() : null,
              });
            }
            if (rnd() < 0.2) {
              rows.push({ ...base, recordType: 'PARTNER', partnerId: pick(partnersR), headCount: Math.floor(rnd() * 30) });
            }
            if (rnd() < 0.2) {
              rows.push({ ...base, recordType: 'STAFF', participantUserId: pick([userR, userR2] as const) });
            }
          }
        }
      }
      await prisma.performanceRecord.createMany({ data: rows as never });
    });

    afterAll(async () => {
      await prisma.performanceRecord.deleteMany({ where: { organizationId: orgR } });
      await prisma.partnerOrganization.deleteMany({ where: { organizationId: orgR } });
      await prisma.partnerType.deleteMany({ where: { organizationId: orgR } });
      await prisma.clientProfile.deleteMany({ where: { clientId: { in: clientsR } } });
      await prisma.incomeBracket.deleteMany({ where: { organizationId: orgR } });
      await prisma.client.deleteMany({ where: { organizationId: orgR } });
      await prisma.category.deleteMany({ where: { organizationId: orgR } });
      await prisma.user.deleteMany({ where: { id: { in: [userR, userR2] } } });
      await prisma.organization.deleteMany({ where: { id: orgR } });
    });

    it('기관 전체 기간 — 행·단계별 묶음·최대 깊이가 모두 같다', async () => {
      const next = await stats.getStatisticsByCategory(orgR, 'admin', userR, null, RFROM, RTO);
      const prev = await legacy.getStatisticsByCategoryLegacy(orgR, 'admin', userR, null, RFROM, RTO);
      // 픽스처가 비어 비교가 무의미해지지 않았는지 먼저 본다
      expect(next.rows).toHaveLength(5);
      expect(JSON.stringify(next.rows)).toMatch(/"uniqueTotal":[1-9]/);
      expect(next).toEqual(prev);
    });

    it('상위 노드(중X)를 지정해도 같다', async () => {
      const next = await stats.getStatisticsByCategory(orgR, 'admin', userR, null, RFROM, RTO, undefined, midX);
      const prev = await legacy.getStatisticsByCategoryLegacy(orgR, 'admin', userR, null, RFROM, RTO, undefined, midX);
      expect(next.rows).toHaveLength(2);
      expect(next).toEqual(prev);
    });

    it('강사 담당 범위로 좁혀도 같다', async () => {
      const next = await stats.getStatisticsByCategory(orgR, 'instructor', userR2, null, RFROM, RTO);
      const prev = await legacy.getStatisticsByCategoryLegacy(orgR, 'instructor', userR2, null, RFROM, RTO);
      expect(next).toEqual(prev);
    });

    // ── 나이대별 ──
    it('나이대별 — 기관 전체·상위 노드·강사 범위에서 같다', async () => {
      const cases = [
        ['admin', userR, undefined],
        ['admin', userR, midY],
        ['instructor', userR2, undefined],
      ] as const;
      for (const [role, uid, catId] of cases) {
        const next = await stats.getStatisticsByAge(orgR, role, uid, null, RFROM, RTO, undefined, catId);
        const prev = await legacyOA.getStatisticsByAgeLegacy(orgR, role, uid, null, RFROM, RTO, undefined, catId);
        expect(next, `${role}/${catId ?? '전체'}`).toEqual(prev);
      }
      const all = await stats.getStatisticsByAge(orgR, 'admin', userR, null, RFROM, RTO);
      expect(JSON.stringify(all.rows)).toMatch(/"totalPaidMale":[1-9]/);
    });

    // ── 실적 종합 ──
    // 소득 분포의 동률 순서만 예외다. 옛 구현은 DB 가 준 행 순서를 따라 동률끼리 순서가
    // 정해지지 않았고, 새 구현은 이름순으로 고정했다. 동률 순서를 같은 규칙으로 맞춘 뒤 비교한다.
    function normalizeIncome<T extends { income: Array<{ name: string; total: number }> }>(r: T): T {
      return { ...r, income: [...r.income].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name)) };
    }

    it('실적 종합 — 기관 전체·상위 노드·강사 범위에서 같다', async () => {
      const cases = [
        ['admin', userR, undefined],
        ['admin', userR, midX],
        ['instructor', userR2, undefined],
      ] as const;
      for (const [role, uid, catId] of cases) {
        // byDepth(그래프 표의 단계별 이름 합치기)와 unique(실인원 기준 분포), paidSplit(유료·무료·
        // 미지정)은 옛 구현에 없던 필드라 기준선 비교에서 뺀다.
        const { byDepth, unique, paidSplit, ...next } = await stats.getPerformanceOverview(orgR, role, uid, null, RFROM, RTO, undefined, catId);
        const prev = await legacyOA.getPerformanceOverviewLegacy(orgR, role, uid, null, RFROM, RTO, undefined, catId);
        expect(normalizeIncome(next), `${role}/${catId ?? '전체'}`).toEqual(normalizeIncome(prev));

        // paidSplit 은 전체 연인원을 빠짐없이, 겹치지 않게 나눈 것이다.
        expect(paidSplit.paid + paidSplit.free + paidSplit.unset, `${role}/${catId ?? '전체'} paidSplit`)
          .toBe(next.individualTotal + next.aggregateTotal);

        // 대신 byDepth 가 같은 데이터에서 나왔는지 본다 — 단계마다 연인원 합은 사업별 합과 같고,
        // 실인원(합집합)은 어느 행도 전체 실인원을 넘지 않는다.
        const leafTotal = next.byCategory.reduce((s, c) => s + c.total, 0);
        for (const [depth, rows] of Object.entries(byDepth)) {
          expect(rows.reduce((s, r) => s + r.total, 0), `${role}/${catId ?? '전체'} depth ${depth}`).toBe(leafTotal);
          for (const r of rows) expect(r.unique).toBeLessThanOrEqual(next.uniqueClients);
        }

        // unique 도 같은 데이터에서 나왔는지 본다 — 개인 실인원은 전체 실인원(단체 포함)을 넘지 않고,
        // 나이대·소득구분은 사람당 한 번이라 합이 개인 실인원과 같다. 어느 칸도 연인원보다 크지 않다.
        const label = `${role}/${catId ?? '전체'} unique`;
        expect(unique.persons, label).toBeLessThanOrEqual(next.uniqueClients);
        expect(unique.age.reduce((s, a) => s + a.total, 0), label).toBe(unique.persons);
        expect(unique.income.reduce((s, a) => s + a.total, 0), label).toBe(unique.persons);
        const totalIncome = new Map(next.income.map((r) => [r.name, r.total]));
        for (const r of unique.income) expect(r.total, `${label} ${r.name}`).toBeLessThanOrEqual(totalIncome.get(r.name) ?? 0);
      }
      // 픽스처가 분포를 실제로 채웠는지(빈 비교가 아닌지) 본다
      const all = await stats.getPerformanceOverview(orgR, 'admin', userR, null, RFROM, RTO);
      expect(all.individualTotal).toBeGreaterThan(50);
      expect(all.income.length).toBeGreaterThanOrEqual(3);
      expect(all.extra.map((e) => e.key).sort()).toEqual(['housing', 'members']);
    });
  });

});
