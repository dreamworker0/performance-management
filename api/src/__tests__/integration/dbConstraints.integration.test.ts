/**
 * DB 계층 안전장치 통합 테스트 — 실제 PostgreSQL 필요.
 *
 * 라우트 단위 테스트는 전부 Prisma를 모킹하므로 아래 항목은 한 줄도 실행되지 않는다.
 * 여기서만 검증된다:
 *   1. 부분 UNIQUE 인덱스가 soft delete된 행을 제외하는가 (재입력 정정 가능 여부)
 *   2. perf_type_fields_check CHECK 제약이 유형별 필수 필드를 강제하는가
 *   3. 복합 테넌트 FK가 타 기관 참조를 거부하는가
 *   4. lib/prisma.ts 확장이 soft delete를 자동 제외하는가
 *   5. lib/prisma.ts 확장이 PII를 암호화해 저장하고 읽을 때 복호화하는가
 *
 * TEST_DATABASE_URL 미설정 시 전부 skip. 실행 방법은 README.md 참고.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { SKIP_DB_TESTS, makeTestPrisma, fixtureId } from './setup.js';

type Prisma = Awaited<ReturnType<typeof makeTestPrisma>>;

describe.skipIf(SKIP_DB_TESTS)('DB 제약·확장 통합 검증', () => {
  let prisma: Prisma;

  // 기관 2개(교차 기관 검증용) + 사용자·사업·이용자
  const orgA = fixtureId('orgA');
  const orgB = fixtureId('orgB');
  const userA = fixtureId('userA');
  const catA = fixtureId('catA');
  const clientA = fixtureId('clientA');
  const clientB = fixtureId('clientB');

  beforeAll(async () => {
    prisma = await makeTestPrisma();

    await prisma.organization.createMany({
      data: [
        { id: orgA, name: '통합테스트 기관A', code: orgA.slice(0, 20) },
        { id: orgB, name: '통합테스트 기관B', code: orgB.slice(0, 20) },
      ],
    });
    await prisma.user.create({
      data: { id: userA, email: `${userA}@test.local`, name: '테스트 직원', role: 'admin', organizationId: orgA },
    });
    await prisma.category.create({
      data: {
        id: catA, organizationId: orgA, level: 1, path: `/${catA}`, name: '통합테스트 사업',
        isLeaf: true, fiscalYear: 2026, assignedUserIds: [], sessionLabels: [], assignedTeamIds: [],
      },
    });
    await prisma.client.createMany({
      data: [
        { id: clientA, organizationId: orgA, clientNumber: 'IT-A-001', name: '기관A 이용자' },
        { id: clientB, organizationId: orgB, clientNumber: 'IT-B-001', name: '기관B 이용자' },
      ],
    });
  });

  afterAll(async () => {
    if (!prisma) return;
    // 자식 → 부모 순서로 정리. deleteMany는 soft delete 확장 대상이 아니라 실제로 지워진다.
    await prisma.performanceRecord.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } });
    await prisma.programEnrollment.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } });
    await prisma.clientProfile.deleteMany({ where: { clientId: { in: [clientA, clientB] } } });
    await prisma.client.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } });
    await prisma.category.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } });
    await prisma.user.deleteMany({ where: { id: userA } });
    await prisma.organization.deleteMany({ where: { id: { in: [orgA, orgB] } } });
    await prisma.$disconnect();
  });

  // ── 1. soft delete와 부분 UNIQUE 인덱스 ──────────────────────────
  describe('부분 UNIQUE 인덱스 × soft delete', () => {
    const base = {
      recordType: 'INDIVIDUAL' as const,
      date: new Date('2026-05-01'),
      session: 1,
    };

    it('활성 상태에서 같은 (이용자·사업·날짜·회차) 중복 입력은 거부한다', async () => {
      const first = await prisma.performanceRecord.create({
        data: { ...base, organizationId: orgA, categoryId: catA, clientId: clientA, createdById: userA },
      });
      expect(first.id).toBeTruthy();

      await expect(
        prisma.performanceRecord.create({
          data: { ...base, organizationId: orgA, categoryId: catA, clientId: clientA, createdById: userA },
        }),
      ).rejects.toMatchObject({ code: 'P2002' });

      await prisma.performanceRecord.deleteMany({ where: { id: first.id } });
    });

    it('삭제(soft delete) 후 같은 조건으로 다시 입력할 수 있다', async () => {
      // 실수로 넣은 실적을 지우고 올바른 값으로 다시 넣는, 가장 흔한 정정 작업.
      // 인덱스가 deletedAt을 제외하지 않으면 여기서 P2002로 막힌다.
      const created = await prisma.performanceRecord.create({
        data: { ...base, organizationId: orgA, categoryId: catA, clientId: clientA, createdById: userA, note: '오타' },
      });

      await prisma.performanceRecord.update({
        where: { id: created.id },
        data: { deletedAt: new Date() },
      });

      const reentered = await prisma.performanceRecord.create({
        data: { ...base, organizationId: orgA, categoryId: catA, clientId: clientA, createdById: userA, note: '정정' },
      });
      expect(reentered.id).not.toBe(created.id);
      expect(reentered.note).toBe('정정');

      await prisma.performanceRecord.deleteMany({ where: { id: { in: [created.id, reentered.id] } } });
    });

    it('같은 조건을 두 번 지우고 세 번째로 입력해도 막히지 않는다', async () => {
      // 삭제분이 여러 개 쌓여도 활성 행이 하나면 유일성을 만족해야 한다.
      const ids: string[] = [];
      for (const note of ['1차', '2차']) {
        const r = await prisma.performanceRecord.create({
          data: { ...base, organizationId: orgA, categoryId: catA, clientId: clientA, createdById: userA, note },
        });
        await prisma.performanceRecord.update({ where: { id: r.id }, data: { deletedAt: new Date() } });
        ids.push(r.id);
      }

      const final = await prisma.performanceRecord.create({
        data: { ...base, organizationId: orgA, categoryId: catA, clientId: clientA, createdById: userA, note: '최종' },
      });
      expect(final.note).toBe('최종');

      await prisma.performanceRecord.deleteMany({ where: { id: { in: [...ids, final.id] } } });
    });
  });

  // ── 2. CHECK 제약 ────────────────────────────────────────────────
  describe('perf_type_fields_check CHECK 제약', () => {
    it('INDIVIDUAL에 clientId가 없으면 거부한다', async () => {
      await expect(
        prisma.performanceRecord.create({
          data: {
            organizationId: orgA, categoryId: catA, date: new Date('2026-05-02'), session: 1,
            recordType: 'INDIVIDUAL', createdById: userA,
          },
        }),
      ).rejects.toThrow();
    });

    it('AGGREGATE에 clientId가 붙으면 거부한다', async () => {
      await expect(
        prisma.performanceRecord.create({
          data: {
            organizationId: orgA, categoryId: catA, date: new Date('2026-05-03'), session: 1,
            recordType: 'AGGREGATE', clientId: clientA, createdById: userA,
          },
        }),
      ).rejects.toThrow();
    });

    it('PARTNER에 headCount가 없으면 거부한다', async () => {
      await expect(
        prisma.performanceRecord.create({
          data: {
            organizationId: orgA, categoryId: catA, date: new Date('2026-05-04'), session: 1,
            recordType: 'PARTNER', partnerId: null, createdById: userA,
          },
        }),
      ).rejects.toThrow();
    });
  });

  // ── 3. 복합 테넌트 FK ────────────────────────────────────────────
  describe('복합 테넌트 외래키', () => {
    it('타 기관 이용자를 참조하는 실적은 DB가 거부한다', async () => {
      // 애플리케이션의 assertSameOrgReferences가 먼저 막지만, 그게 뚫려도
      // DB가 최후 방어선이 되는지 확인한다. (organizationId 격리)
      await expect(
        prisma.performanceRecord.create({
          data: {
            organizationId: orgA, categoryId: catA, date: new Date('2026-05-05'), session: 1,
            recordType: 'INDIVIDUAL', clientId: clientB, createdById: userA,
          },
        }),
      ).rejects.toThrow();
    });

    it('타 기관 이용자를 명단에 등록하려 하면 DB가 거부한다', async () => {
      await expect(
        prisma.programEnrollment.create({
          data: { organizationId: orgA, categoryId: catA, clientId: clientB, registeredById: userA },
        }),
      ).rejects.toThrow();
    });
  });

  // ── 4. soft delete 읽기 확장 ─────────────────────────────────────
  describe('lib/prisma.ts soft delete 확장', () => {
    it('삭제된 실적은 findMany·count에서 자동 제외된다', async () => {
      const alive = await prisma.performanceRecord.create({
        data: {
          organizationId: orgA, categoryId: catA, date: new Date('2026-06-01'), session: 1,
          recordType: 'INDIVIDUAL', clientId: clientA, createdById: userA,
        },
      });
      const dead = await prisma.performanceRecord.create({
        data: {
          organizationId: orgA, categoryId: catA, date: new Date('2026-06-02'), session: 1,
          recordType: 'INDIVIDUAL', clientId: clientA, createdById: userA,
        },
      });
      await prisma.performanceRecord.update({ where: { id: dead.id }, data: { deletedAt: new Date() } });

      const rows = await prisma.performanceRecord.findMany({
        where: { organizationId: orgA, date: { gte: new Date('2026-06-01'), lte: new Date('2026-06-02') } },
        select: { id: true },
      });
      expect(rows.map((r) => r.id)).toEqual([alive.id]);

      const count = await prisma.performanceRecord.count({
        where: { organizationId: orgA, date: { gte: new Date('2026-06-01'), lte: new Date('2026-06-02') } },
      });
      expect(count).toBe(1);

      // escape hatch — deletedAt을 명시하면 삭제분도 조회된다
      const withDeleted = await prisma.performanceRecord.findMany({
        where: { organizationId: orgA, deletedAt: { not: null }, date: { gte: new Date('2026-06-01') } },
        select: { id: true },
      });
      expect(withDeleted.map((r) => r.id)).toContain(dead.id);

      await prisma.performanceRecord.deleteMany({ where: { id: { in: [alive.id, dead.id] } } });
    });
  });

  // ── 5. PII 투명 암·복호화 ────────────────────────────────────────
  describe('lib/prisma.ts PII 확장', () => {
    it('연락처·주소는 암호문으로 저장되고 조회 시 복호화된다', async () => {
      if (!process.env.PII_ENCRYPTION_KEY) {
        // 키가 없으면 확장이 no-op이라 검증 의미가 없다 (lib/pii.ts 설계).
        return;
      }
      const phone = '010-1234-5678';
      const address = '서울특별시 종로구 세종대로 1';

      await prisma.clientProfile.create({
        // enum Gender는 소문자다(schema.prisma). 'MALE'을 넘기면
        // PrismaClientValidationError — 이 테스트가 한 번도 실행된 적이 없어 묻혀 있었다.
        data: { clientId: clientA, phone, address, gender: 'male' },
      });

      // 확장을 거친 조회 — 평문으로 돌아와야 한다
      const read = await prisma.clientProfile.findFirst({ where: { clientId: clientA } });
      expect(read?.phone).toBe(phone);
      expect(read?.address).toBe(address);

      // 중첩(relation) 경유 조회에서도 복호화되는지 — 결과 후처리 방식의 핵심 보장
      const viaClient = await prisma.client.findFirst({
        where: { id: clientA },
        include: { profile: true },
      });
      expect(viaClient?.profile?.phone).toBe(phone);

      // 실제 저장값은 암호문이어야 한다 (확장을 우회한 raw 조회)
      const raw = await prisma.$queryRawUnsafe<{ phone: string | null }[]>(
        'SELECT phone FROM client_profiles WHERE "clientId" = $1',
        clientA,
      );
      expect(raw[0]?.phone).toMatch(/^enc:v1:/);

      await prisma.clientProfile.deleteMany({ where: { clientId: clientA } });
    });
  });
});
