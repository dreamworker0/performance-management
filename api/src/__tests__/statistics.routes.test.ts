import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    category: { findFirst: vi.fn(), findMany: vi.fn(), findUnique: vi.fn() },
    client: { findFirst: vi.fn(), findMany: vi.fn() },
    performanceRecord: { findMany: vi.fn(), findFirst: vi.fn(), count: vi.fn(), groupBy: vi.fn() },
    programEnrollment: { findFirst: vi.fn() },
    organization: { findUnique: vi.fn() },
    user: { findUnique: vi.fn() },
  },
}));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));

import router from '../routes/statistics.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';
import { resolveRolePermissions } from '../lib/pagePermissions.js';
import type { AdminPagePermissions } from '../lib/pagePermissions.js';
import type { Role } from '../middleware/auth.js';

function makeApp(opts: {
  role: Role; uid: string; organizationId: string | null; teamId?: string | null;
  pagePermissions?: AdminPagePermissions;
}) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    // authenticate와 동일하게 역할 기본 권한을 해석해 주입 (라우터의 페이지 게이트가 이를 읽는다)
    const pagePermissions = opts.pagePermissions ?? resolveRolePermissions(opts.role, null, null);
    Object.assign(req, { ...opts, teamId: opts.teamId ?? null, pagePermissions });
    next();
  });
  app.use('/api/statistics', router);
  app.use(errorHandler);
  return app;
}

const adminApp = makeApp({ role: 'admin', uid: 'admin-uid', organizationId: 'org1' });

/**
 * by-category 는 groupBy 로 집계한다(2026-09-25). 원시 실적 행을 그대로 적어 두고
 * groupBy·client.findMany(성별) 응답을 여기서 만들어 준다 — 테스트가 "어떤 행이 있을 때
 * 무엇이 나와야 하는가"를 계속 원시 행으로 말할 수 있게 한다.
 * 옛 구현과 같은 값인지는 통합 테스트(statisticsEquivalence)가 실제 DB 로 본다.
 */
type RawRecord = {
  categoryId: string; recordType: string; date: Date; session: number;
  clientId?: string | null; partnerId?: string | null; isPaid?: boolean | null; headCount?: number | null;
  freeMaleCount?: number | null; freeFemaleCount?: number | null; paidMaleCount?: number | null; paidFemaleCount?: number | null;
  gender?: 'male' | 'female' | 'other' | null;
};

function mockGroupByFrom(records: RawRecord[]) {
  vi.mocked(prisma.performanceRecord.groupBy).mockImplementation((async (args: {
    by: string[];
    where: { recordType?: string | { in: string[] } };
    _count?: unknown;
    _sum?: Record<string, boolean>;
  }) => {
    const rt = args.where.recordType;
    const matches = (r: RawRecord) =>
      rt === undefined || (typeof rt === 'string' ? r.recordType === rt : rt.in.includes(r.recordType));
    const groups = new Map<string, { key: Record<string, unknown>; rows: RawRecord[] }>();
    for (const r of records.filter(matches)) {
      const key = Object.fromEntries(args.by.map((k) => [k, (r as Record<string, unknown>)[k] ?? null]));
      const id = JSON.stringify(key);
      const g = groups.get(id) ?? { key, rows: [] };
      g.rows.push(r);
      groups.set(id, g);
    }
    return [...groups.values()].map(({ key, rows }) => ({
      ...key,
      ...(args._count ? { _count: { _all: rows.length } } : {}),
      ...(args._sum
        ? {
            _sum: Object.fromEntries(
              Object.keys(args._sum).map((f) => {
                const vals = rows.map((r) => (r as Record<string, unknown>)[f] as number | null | undefined);
                return [f, vals.some((v) => v != null) ? vals.reduce<number>((s, v) => s + (v ?? 0), 0) : null];
              }),
            ),
          }
        : {}),
    }));
  }) as never);

  const genders = new Map<string, RawRecord['gender']>();
  for (const r of records) if (r.clientId) genders.set(r.clientId, r.gender ?? null);
  vi.mocked(prisma.client.findMany).mockResolvedValueOnce(
    [...genders].map(([id, gender]) => ({ id, profile: gender ? { gender } : null })) as never,
  );
}

beforeEach(() => {
  vi.mocked(prisma.category.findFirst).mockReset();
  vi.mocked(prisma.category.findMany).mockReset();
  vi.mocked(prisma.client.findFirst).mockReset();
  vi.mocked(prisma.client.findMany).mockReset();
  vi.mocked(prisma.performanceRecord.findMany).mockReset();
  vi.mocked(prisma.performanceRecord.findFirst).mockReset();
  vi.mocked(prisma.performanceRecord.groupBy).mockReset().mockResolvedValue([] as never);
  // 통계 규모 가드(lib/statsGuard.ts)가 집계 전에 건수를 센다 — 기본은 임계값 이내.
  vi.mocked(prisma.performanceRecord.count).mockReset();
  vi.mocked(prisma.performanceRecord.count).mockResolvedValue(0 as never);
  vi.mocked(prisma.programEnrollment.findFirst).mockReset();
  vi.mocked(prisma.user.findUnique).mockReset();
  vi.mocked(prisma.organization.findUnique).mockReset();
});

describe('GET /api/statistics/by-category', () => {
  it('organizationId 없으면 403', async () => {
    const app = makeApp({ role: 'admin', uid: 'x', organizationId: null });
    const res = await request(app).get('/api/statistics/by-category?from=2026-01-01&to=2026-12-31');
    expect(res.status).toBe(403);
  });

  it('from/to 누락 시 400', async () => {
    const res = await request(adminApp).get('/api/statistics/by-category');
    expect(res.status).toBe(400);
  });

  it('categoryIds 다중 지정 시 노드별 findFirst 루프 없이 배치 조회한다 (N+1 방지)', async () => {
    vi.mocked(prisma.category.findMany)
      // 1) 지정 노드 일괄 조회: leaf 1개 + branch 1개
      .mockResolvedValueOnce([
        { id: 'leaf1', path: '/A/leaf1', isLeaf: true, fiscalYear: 2026 },
        { id: 'branchA', path: '/A', isLeaf: false, fiscalYear: 2026 },
      ] as never)
      // 2) leaf로 지정된 노드 (scope 통과분) 일괄 조회
      .mockResolvedValueOnce([
        { id: 'leaf1', path: '/A/leaf1', name: 'leaf1', targetCount: null, targetUniquePeople: null, targetTotalPeople: null },
      ] as never)
      // 3) branch 하위 leaf 일괄 조회
      .mockResolvedValueOnce([
        { id: 'leaf2', path: '/A/leaf2', name: 'leaf2', targetCount: null, targetUniquePeople: null, targetTotalPeople: null },
      ] as never);
    mockGroupByFrom([]);

    const res = await request(adminApp).get(
      '/api/statistics/by-category?from=2026-01-01&to=2026-12-31&categoryIds=leaf1,branchA',
    );

    expect(res.status).toBe(200);
    // N+1 제거: 노드마다 findFirst를 돌리지 않아야 한다
    expect(prisma.category.findFirst).not.toHaveBeenCalled();
    // 배치: 노드 조회 + leaf 조회 + branch 하위 조회 = 3회 고정 (지정 개수와 무관)
    expect(vi.mocked(prisma.category.findMany)).toHaveBeenCalledTimes(3);
    const ids = res.body.rows.map((r: { categoryId: string }) => r.categoryId).sort();
    expect(ids).toEqual(['leaf1', 'leaf2']);
  });

  it('5유형 집계 규칙을 적용하여 rows를 반환한다', async () => {
    vi.mocked(prisma.category.findMany).mockResolvedValueOnce([
      { id: 'leaf1', path: '/A/leaf1', name: 'leaf1', targetCount: 10, targetUniquePeople: 5, targetTotalPeople: 100 },
    ] as never);
    mockGroupByFrom([
      // INDIVIDUAL: 같은 클라이언트 2번 → 실인원 1, 연인원 2
      { categoryId: 'leaf1', recordType: 'INDIVIDUAL', date: new Date('2026-03-01'), session: 1, clientId: 'c1', isPaid: true, gender: 'male' },
      { categoryId: 'leaf1', recordType: 'INDIVIDUAL', date: new Date('2026-03-02'), session: 1, clientId: 'c1', isPaid: true, gender: 'male' },
      // ATTENDANCE: 여자 무료 1명
      { categoryId: 'leaf1', recordType: 'ATTENDANCE', date: new Date('2026-03-01'), session: 1, clientId: 'c2', isPaid: false, gender: 'female' },
      // AGGREGATE: 4칸
      { categoryId: 'leaf1', recordType: 'AGGREGATE', date: new Date('2026-04-01'), session: 1, freeMaleCount: 3, freeFemaleCount: 2, paidMaleCount: 1, paidFemaleCount: 4 },
      // PARTNER: 단체 1, headCount 20
      { categoryId: 'leaf1', recordType: 'PARTNER', date: new Date('2026-05-01'), session: 1, partnerId: 'p1', headCount: 20 },
      // STAFF: 직원 1회
      { categoryId: 'leaf1', recordType: 'STAFF', date: new Date('2026-06-01'), session: 1 },
    ]);

    const res = await request(adminApp).get('/api/statistics/by-category?from=2026-01-01&to=2026-12-31');
    expect(res.status).toBe(200);
    const row = res.body.rows[0];
    expect(row.categoryId).toBe('leaf1');
    expect(row.uniquePaidMale).toBe(1); // c1
    expect(row.totalPaidMale).toBe(2 + 1); // INDIVIDUAL 2 + AGGREGATE 1
    expect(row.uniqueFreeFemale).toBe(1); // c2
    expect(row.totalFreeFemale).toBe(1 + 2); // ATTENDANCE 1 + AGGREGATE 2
    expect(row.totalFreeMale).toBe(3); // AGGREGATE
    expect(row.totalPaidFemale).toBe(4); // AGGREGATE
    expect(row.partnerCount).toBe(1);
    expect(row.partnerHead).toBe(20);
    expect(row.staffSessions).toBe(1);
    expect(row.staffCount).toBe(1);
    expect(row.target).toEqual({ count: 10, uniquePeople: 5, totalPeople: 100 });
  });
});

describe('by-category — groupBy 이관의 함정', () => {
  // 관계 필터(some) 안은 lib/prisma.ts 의 soft delete 확장이 닿지 않는다. 빠뜨리면
  // 삭제된 실적만 있는 이용자의 성별을 읽어 오게 된다(집계 자체는 groupBy 가 거르지만 조회가 샌다).
  it('성별 조회는 기관으로 묶고 관계 필터 안에서 deletedAt 을 직접 건다', async () => {
    vi.mocked(prisma.category.findMany).mockResolvedValueOnce([
      { id: 'leaf1', path: '/A/leaf1', name: 'leaf1', targetCount: null, targetUniquePeople: null, targetTotalPeople: null },
    ] as never);
    mockGroupByFrom([
      { categoryId: 'leaf1', recordType: 'INDIVIDUAL', date: new Date('2026-03-01'), session: 1, clientId: 'c1', isPaid: true, gender: 'male' },
    ]);

    await request(adminApp).get('/api/statistics/by-category?from=2026-01-01&to=2026-12-31');

    const args = vi.mocked(prisma.client.findMany).mock.calls[0]![0] as {
      where: { organizationId: string; performanceRecords: { some: { deletedAt: null; organizationId: string } } };
    };
    expect(args.where.organizationId).toBe('org1');
    expect(args.where.performanceRecords.some).toMatchObject({ deletedAt: null, organizationId: 'org1' });
  });

  it('모든 groupBy 에 기관 조건이 들어간다', async () => {
    vi.mocked(prisma.category.findMany).mockResolvedValueOnce([
      { id: 'leaf1', path: '/A/leaf1', name: 'leaf1', targetCount: null, targetUniquePeople: null, targetTotalPeople: null },
    ] as never);
    mockGroupByFrom([]);

    await request(adminApp).get('/api/statistics/by-category?from=2026-01-01&to=2026-12-31');

    const calls = vi.mocked(prisma.performanceRecord.groupBy).mock.calls;
    expect(calls).toHaveLength(5);
    for (const [a] of calls) expect((a as { where: { organizationId: string } }).where.organizationId).toBe('org1');
  });
});

describe('GET /api/statistics/by-client/:clientId', () => {
  it('이용자 없으면 404', async () => {
    vi.mocked(prisma.client.findFirst).mockResolvedValueOnce(null);
    const res = await request(adminApp).get('/api/statistics/by-client/missing?from=2026-01-01&to=2026-12-31');
    expect(res.status).toBe(404);
  });

  it('프로그램별 횟수와 날짜별 목록을 집계한다', async () => {
    vi.mocked(prisma.client.findFirst).mockResolvedValueOnce({
      id: 'c1',
      clientNumber: 'K8M3-A2D9',
      name: '김은희',
      status: 'active',
      profile: {
        gender: 'female',
        birthDate: new Date('1973-01-11'),
        phone: '010',
        address: '강서구',
        adminDistrict: null,
        incomeBracket: null,
      },
    } as never);
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([
      { date: new Date('2026-01-10'), session: 1, categoryId: 'cat1', category: { id: 'cat1', name: '집단슈퍼비전', path: '/A/B/cat1' } },
      { date: new Date('2026-01-16'), session: 1, categoryId: 'cat1', category: { id: 'cat1', name: '집단슈퍼비전', path: '/A/B/cat1' } },
      { date: new Date('2026-01-24'), session: 1, categoryId: 'cat2', category: { id: 'cat2', name: '임원진 간담회', path: '/A/B/cat2' } },
    ] as never);

    const res = await request(adminApp).get('/api/statistics/by-client/c1?from=2026-01-01&to=2026-12-31');
    expect(res.status).toBe(200);
    expect(res.body.client.name).toBe('김은희');
    expect(res.body.byCategory).toHaveLength(2);
    expect(res.body.byCategory[0]).toEqual({ categoryId: 'cat1', name: '집단슈퍼비전', path: '/A/B/cat1', sessions: 2 });
    expect(res.body.timeline).toHaveLength(3);
  });

  it('instructor가 팀 스코프 밖 이용자 조회 시 403 (PII 복호화 전에 차단)', async () => {
    // scopeCategoriesForRole: 담당 leaf 존재
    vi.mocked(prisma.category.findMany).mockResolvedValue([
      { id: 'cat1', path: '/svc1', fiscalYear: 2026 },
    ] as never);
    // isClientInTeamScope: 해당 이용자는 담당 사업에 실적·명단 없음 → 스코프 밖
    vi.mocked(prisma.performanceRecord.findFirst).mockResolvedValue(null as never);
    vi.mocked(prisma.programEnrollment.findFirst).mockResolvedValue(null as never);

    const app = makeApp({ role: 'instructor', uid: 'inst1', organizationId: 'org1', teamId: null });
    const res = await request(app).get('/api/statistics/by-client/cX?from=2026-01-01&to=2026-12-31');
    expect(res.status).toBe(403);
    // 권한 검증이 이용자 상세 조회(연락처·주소 복호화)보다 먼저여야 한다
    expect(vi.mocked(prisma.client.findFirst)).not.toHaveBeenCalled();
  });

  it('instructor가 담당 사업에 연결된 이용자 조회는 200', async () => {
    vi.mocked(prisma.category.findMany).mockResolvedValue([
      { id: 'cat1', path: '/svc1', fiscalYear: 2026 },
    ] as never);
    // isClientInTeamScope: 담당 사업에 실적 있음 → 스코프 안
    vi.mocked(prisma.performanceRecord.findFirst).mockResolvedValue({ id: 'r1' } as never);
    vi.mocked(prisma.programEnrollment.findFirst).mockResolvedValue(null as never);
    vi.mocked(prisma.client.findFirst).mockResolvedValueOnce({
      id: 'c1', clientNumber: 'K', name: '홍길동', status: 'active', profile: null,
    } as never);
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([] as never);

    // 이 테스트가 보는 것은 담당 스코프 판정이다. by-client는 통계 화면 전용이라
    // progress 권한을 요구하는데 instructor 기본값에는 없으므로 명시로 열어 준다
    // (권한 없는 경우의 403은 pagePermissionGates.routes.test.ts가 덮는다).
    const app = makeApp({
      role: 'instructor', uid: 'inst1', organizationId: 'org1', teamId: null,
      pagePermissions: { progress: 'read' },
    });
    const res = await request(app).get('/api/statistics/by-client/c1?from=2026-01-01&to=2026-12-31');
    expect(res.status).toBe(200);
    expect(res.body.client.name).toBe('홍길동');
  });
});

describe('GET /api/statistics/by-age', () => {
  it('10년 구간으로 이용자를 분류한다', async () => {
    vi.mocked(prisma.category.findMany).mockResolvedValueOnce([
      { id: 'leaf1', path: '/A/leaf1', name: 'leaf1', targetCount: null, targetUniquePeople: null, targetTotalPeople: null },
    ] as never);
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([
      // 50대 여자 유료
      { categoryId: 'leaf1', clientId: 'c1', isPaid: true, client: { id: 'c1', profile: { gender: 'female', birthDate: new Date('1973-01-11') } } },
      // 같은 c1 한 번 더 → 실인원 1, 연인원 2
      { categoryId: 'leaf1', clientId: 'c1', isPaid: true, client: { id: 'c1', profile: { gender: 'female', birthDate: new Date('1973-01-11') } } },
      // 70대 남자 무료
      { categoryId: 'leaf1', clientId: 'c2', isPaid: false, client: { id: 'c2', profile: { gender: 'male', birthDate: new Date('1954-05-10') } } },
    ] as never);

    const res = await request(adminApp).get('/api/statistics/by-age?from=2026-01-01&to=2026-12-31');
    expect(res.status).toBe(200);
    const rows = res.body.rows as Array<{ ageBand: string; uniquePaidFemale: number; totalPaidFemale: number; uniqueFreeMale: number; totalFreeMale: number }>;
    const band50 = rows.find((r) => r.ageBand === '50대')!;
    expect(band50.uniquePaidFemale).toBe(1);
    expect(band50.totalPaidFemale).toBe(2);
    const band70 = rows.find((r) => r.ageBand === '70대')!;
    expect(band70.uniqueFreeMale).toBe(1);
    expect(band70.totalFreeMale).toBe(1);
  });
});

describe('통계 이용자 서비스 조회 규모 가드', () => {
  // 이 두 경로만 assertStatsScope 가드가 빠져 있었다.
  it('by-client는 집계 전에 건수를 세고 상한을 넘으면 400', async () => {
    vi.mocked(prisma.client.findFirst).mockResolvedValueOnce({
      id: 'c1', clientNumber: 'K', name: '홍길동', status: 'active', profile: null,
    } as never);
    vi.mocked(prisma.performanceRecord.count).mockResolvedValueOnce(300_001 as never);

    const res = await request(adminApp).get('/api/statistics/by-client/c1?from=2020-01-01&to=2030-12-31');

    expect(res.status).toBe(400);
    expect(vi.mocked(prisma.performanceRecord.findMany)).not.toHaveBeenCalled();
  });

  it('members는 이용자 수가 상한을 넘으면 잘라내지 않고 400', async () => {
    vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce({ clientExtraFieldsDef: null } as never);
    // 상한 + 1건을 돌려주면(초과 감지용 여유분) 잘린 숫자를 내보내지 않고 거절해야 한다
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce(
      Array.from({ length: 50_001 }, (_, i) => ({ id: `c${i}`, profile: null })) as never,
    );

    const res = await request(adminApp).get('/api/statistics/members');

    expect(res.status).toBe(400);
  });

  it('members는 상한 이하면 정상 집계한다', async () => {
    vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce({ clientExtraFieldsDef: null } as never);
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([{ id: 'c1', profile: null }] as never);

    const res = await request(adminApp).get('/api/statistics/members');

    expect(res.status).toBe(200);
    // 초과 감지를 위해 상한보다 1건 더 요청한다
    expect(vi.mocked(prisma.client.findMany).mock.calls[0]?.[0]).toMatchObject({ take: 50_001 });
  });
});

describe('GET /api/statistics/members (기관 추가 필드 집계)', () => {
  it('analyze 켜진 select/number 필드만 분포로 집계하고 옵션/구간 순서로 정렬한다', async () => {
    vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce({
      clientExtraFieldsDef: [
        { key: 'living', label: '독거여부', type: 'select', options: ['예', '아니오'], analyze: true },
        { key: 'note', label: '비고', type: 'text' }, // analyze 없음 → 통계 제외
        { key: 'hcount', label: '가구원수', type: 'number', bucketSize: 2, analyze: true },
      ],
    } as never);
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([
      { id: 'c1', profile: { gender: 'female', birthDate: null, incomeBracket: null, adminDistrict: null, extraValues: { living: '예', hcount: 1, note: '자유텍스트' } } },
      { id: 'c2', profile: { gender: 'male', birthDate: null, incomeBracket: null, adminDistrict: null, extraValues: { living: '예', hcount: 3 } } },
      { id: 'c3', profile: { gender: 'female', birthDate: null, incomeBracket: null, adminDistrict: null, extraValues: { living: '아니오' } } },
      { id: 'c4', profile: null },
    ] as never);

    const res = await request(adminApp).get('/api/statistics/members');
    expect(res.status).toBe(200);

    const extra = res.body.extra as Array<{ key: string; label: string; items: Array<{ value: string; total: number; male: number; female: number }> }>;
    // analyze=false인 text 필드는 빠진다 → living, hcount 2개
    expect(extra.map((e) => e.key)).toEqual(['living', 'hcount']);

    const living = extra.find((e) => e.key === 'living')!;
    expect(living.label).toBe('독거여부');
    expect(living.items.map((i) => i.value)).toEqual(['예', '아니오']); // options 순서
    const yes = living.items.find((i) => i.value === '예')!;
    expect(yes.total).toBe(2);
    expect(yes.female).toBe(1);
    expect(yes.male).toBe(1);

    const hcount = extra.find((e) => e.key === 'hcount')!;
    // bucketSize 2 → 1→'0~1', 3→'2~3', 숫자 시작값 순 정렬
    expect(hcount.items.map((i) => i.value)).toEqual(['0~1', '2~3']);
    expect(hcount.items.every((i) => i.total === 1)).toBe(true);
  });
});

describe('단일 categoryId 파라미터', () => {
  // parseCategoryIds는 값이 없을 때 null이 아니라 **빈 배열**을 준다. 빈 배열은 truthy라
  // `parseCategoryIds(ids) || (categoryId ? [categoryId] : [])`로 이으면 오른쪽이 영영
  // 평가되지 않는다 — categoryId 하나만 넘긴 호출이 필터 없이 기관 전체를 집계했다.
  const LEAF1_DETAIL = { id: 'leaf1', path: '/A/leaf1', name: 'leaf1', targetCount: null, targetUniquePeople: null, targetTotalPeople: null };
  const LEAF2_DETAIL = { id: 'leaf2', path: '/A/leaf2', name: 'leaf2', targetCount: null, targetUniquePeople: null, targetTotalPeople: null };

  // resolveLeafCategories의 두 경로를 where로 갈라 답한다.
  // id 필터가 있으면 "지정 노드" 경로(1회차 노드 조회 → 2회차 leaf 상세),
  // 없으면 "기관 전체 leaf" 경로(leaf1+leaf2)다. 필터가 무시되면 leaf2가 딸려 온다.
  function mockCategoryLookup() {
    let idScopedCall = 0;
    vi.mocked(prisma.category.findMany).mockImplementation(((args: { where?: { id?: { in?: string[] } } }) => {
      if (args?.where?.id?.in) {
        idScopedCall += 1;
        return Promise.resolve(
          idScopedCall === 1
            ? [{ id: 'leaf1', path: '/A/leaf1', isLeaf: true, fiscalYear: 2026 }]
            : [LEAF1_DETAIL],
        );
      }
      return Promise.resolve([LEAF1_DETAIL, LEAF2_DETAIL]);
    }) as never);
  }

  function recordWhereOf(callIndex = 0) {
    const args = vi.mocked(prisma.performanceRecord.findMany).mock.calls[callIndex]?.[0] as
      | { where?: { categoryId?: { in?: string[] } } }
      | undefined;
    return args?.where?.categoryId?.in;
  }

  it('by-category: categoryId 하나만 넘기면 그 leaf만 집계한다', async () => {
    mockCategoryLookup();
    mockGroupByFrom([]);

    const res = await request(adminApp).get('/api/statistics/by-category?from=2026-01-01&to=2026-12-31&categoryId=leaf1');

    expect(res.status).toBe(200);
    // 집계 쿼리(groupBy) 전부가 그 leaf 로만 좁혀져 있다
    const groupByLeafIds = vi.mocked(prisma.performanceRecord.groupBy).mock.calls.map(
      (c) => (c[0] as { where: { categoryId: { in: string[] } } }).where.categoryId.in,
    );
    expect(groupByLeafIds.length).toBeGreaterThan(0);
    for (const ids of groupByLeafIds) expect(ids).toEqual(['leaf1']);
    expect(res.body.rows.map((r: { categoryId: string }) => r.categoryId)).toEqual(['leaf1']);
  });

  it('by-age: categoryId 하나만 넘기면 그 leaf만 집계한다', async () => {
    mockCategoryLookup();
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([] as never);

    const res = await request(adminApp).get('/api/statistics/by-age?from=2026-01-01&to=2026-12-31&categoryId=leaf1');

    expect(res.status).toBe(200);
    expect(recordWhereOf()).toEqual(['leaf1']);
    const ids = new Set((res.body.rows as Array<{ categoryId: string }>).map((r) => r.categoryId));
    expect([...ids]).toEqual(['leaf1']);
  });

  it('performance-overview: categoryId 하나만 넘기면 그 leaf만 집계한다', async () => {
    mockCategoryLookup();
    vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce({ clientExtraFieldsDef: null } as never);
    // leaf2 실적이 섞여 있어도 지정한 leaf1만 세야 한다.
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([
      { categoryId: 'leaf1', recordType: 'INDIVIDUAL', clientId: 'c1', partnerId: null, headCount: null, isPaid: true, freeMaleCount: null, freeFemaleCount: null, paidMaleCount: null, paidFemaleCount: null, client: { id: 'c1', profile: { gender: 'male', birthDate: null, incomeBracket: null } } },
      { categoryId: 'leaf2', recordType: 'INDIVIDUAL', clientId: 'c2', partnerId: null, headCount: null, isPaid: true, freeMaleCount: null, freeFemaleCount: null, paidMaleCount: null, paidFemaleCount: null, client: { id: 'c2', profile: { gender: 'male', birthDate: null, incomeBracket: null } } },
    ] as never);

    const res = await request(adminApp).get('/api/statistics/performance-overview?from=2026-01-01&to=2026-12-31&categoryId=leaf1');

    expect(res.status).toBe(200);
    expect(recordWhereOf()).toEqual(['leaf1']);
    expect(res.body.byCategory.map((c: { name: string }) => c.name)).toEqual(['leaf1']);
    expect(res.body.individualTotal).toBe(1);
  });
});
