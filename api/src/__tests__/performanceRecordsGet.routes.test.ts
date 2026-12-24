import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    category: { findMany: vi.fn() },
    performanceRecord: { findMany: vi.fn(), groupBy: vi.fn() },
    $queryRaw: vi.fn(),
  },
}));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));

import router from '../routes/performanceRecords.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';
import { resolveRolePermissions } from '../lib/pagePermissions.js';
import type { AdminPagePermissions } from '../lib/pagePermissions.js';
import type { Role } from '../middleware/auth.js';

function makeApp(opts: {
  role: Role; uid: string; organizationId: string | null;
  pagePermissions?: AdminPagePermissions;
}) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    // authenticate와 동일하게 역할 기본 권한을 해석해 주입 (라우터의 페이지 게이트가 이를 읽는다)
    const pagePermissions = opts.pagePermissions ?? resolveRolePermissions(opts.role, null, null);
    Object.assign(req, { ...opts, pagePermissions });
    next();
  });
  app.use('/api/performance-records', router);
  app.use(errorHandler);
  return app;
}

const adminApp = makeApp({ role: 'admin', uid: 'admin-uid', organizationId: 'org1' });
const instructorApp = makeApp({ role: 'instructor', uid: 'inst-uid', organizationId: 'org1' });

type FindManyArg = {
  where: {
    organizationId?: string;
    categoryId?: string | { in: string[] };
    AND?: Array<{ categoryId: string | { in: string[] } }>;
    recordType?: string;
    date?: { gte?: Date; lte?: Date };
  };
  orderBy?: unknown;
  take?: number;
};

beforeEach(() => {
  vi.mocked(prisma.category.findMany).mockReset();
  vi.mocked(prisma.performanceRecord.findMany).mockReset();
  vi.mocked(prisma.performanceRecord.findMany).mockResolvedValue([] as never);
  vi.mocked(prisma.performanceRecord.groupBy).mockReset();
  vi.mocked(prisma.performanceRecord.groupBy).mockResolvedValue([] as never);
  vi.mocked(prisma.$queryRaw).mockReset();
  vi.mocked(prisma.$queryRaw).mockResolvedValue([] as never);
});

describe('GET /api/performance-records — 조회', () => {
  describe('인증/조직 격리', () => {
    it('organizationId 없으면 403', async () => {
      const app = makeApp({ role: 'admin', uid: 'x', organizationId: null });
      const res = await request(app).get('/api/performance-records');
      expect(res.status).toBe(403);
    });

    it('항상 본인 organizationId로 where 조건이 채워진다', async () => {
      await request(adminApp).get('/api/performance-records');

      const arg = vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]?.[0] as FindManyArg;
      expect(arg.where.organizationId).toBe('org1');
    });
  });

  describe('관리 역할 — 스코프 없음', () => {
    it('admin은 categoryId 필터 없이 전체 조회', async () => {
      await request(adminApp).get('/api/performance-records');

      const arg = vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]?.[0] as FindManyArg;
      // categoryId 키 자체가 존재하지 않거나 명시 쿼리만 반영
      expect(arg.where.categoryId).toBeUndefined();
      // scopeCategoriesForRole이 호출되지만 빈 객체를 반환하므로 category.findMany는 호출되지 않음
      expect(vi.mocked(prisma.category.findMany)).not.toHaveBeenCalled();
    });

    it('admin이 categoryId 쿼리를 주면 그 값으로 좁혀짐', async () => {
      await request(adminApp).get('/api/performance-records').query({ categoryId: 'cat-X' });

      const arg = vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]?.[0] as FindManyArg;
      expect(arg.where.categoryId).toBe('cat-X');
    });
  });

  describe('instructor 조회 스코프 격리', () => {
    it('담당 leaf만 조회 가능 — categoryId 필터가 자동 주입된다', async () => {
      // scopeCategoriesForRole 내부 — 1차: 담당 leaf, 2차: 조상
      vi.mocked(prisma.category.findMany).mockResolvedValueOnce([
        { id: 'leaf-A', path: '/2026/관/항/leaf-A', fiscalYear: 2026 },
      ] as never);
      vi.mocked(prisma.category.findMany).mockResolvedValueOnce([
        { id: 'anc-1' },
      ] as never);

      await request(instructorApp).get('/api/performance-records');

      const arg = vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]?.[0] as FindManyArg;
      // scope가 적용되어 categoryId가 id-list로 좁혀져 있다
      expect(arg.where.categoryId).toEqual({ in: ['leaf-A', 'anc-1'] });
    });

    it('담당 leaf가 0개면 빈 in 배열 — 어떤 실적도 보지 못함', async () => {
      vi.mocked(prisma.category.findMany).mockResolvedValueOnce([] as never);

      await request(instructorApp).get('/api/performance-records');

      const arg = vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]?.[0] as FindManyArg;
      expect(arg.where.categoryId).toEqual({ in: [] });
    });

    it('categoryId 쿼리가 있어도 담당 스코프를 덮어쓰지 않고 함께 적용한다', async () => {
      vi.mocked(prisma.category.findMany).mockResolvedValueOnce([
        { id: 'leaf-A', path: '/leaf-A', fiscalYear: 2026 },
      ] as never);

      await request(instructorApp)
        .get('/api/performance-records')
        .query({ categoryId: 'outside-leaf' });

      const arg = vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]?.[0] as FindManyArg;
      expect(arg.where.categoryId).toBeUndefined();
      expect(arg.where.AND).toEqual([
        { categoryId: { in: ['leaf-A'] } },
        { categoryId: 'outside-leaf' },
      ]);
    });
  });

  describe('쿼리 필터', () => {
    it('recordType 쿼리로 유형별 좁힘', async () => {
      await request(adminApp).get('/api/performance-records').query({ recordType: 'ATTENDANCE' });

      const arg = vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]?.[0] as FindManyArg;
      expect(arg.where.recordType).toBe('ATTENDANCE');
    });

    it('from/to 쿼리로 날짜 범위 적용', async () => {
      await request(adminApp)
        .get('/api/performance-records')
        .query({ from: '2026-01-01', to: '2026-03-31' });

      const arg = vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]?.[0] as FindManyArg;
      expect(arg.where.date?.gte).toEqual(new Date('2026-01-01'));
      expect(arg.where.date?.lte).toEqual(new Date('2026-03-31'));
    });

    it('from만 있고 to가 없으면 날짜 범위가 적용되지 않는다 (둘 다 있어야 활성)', async () => {
      await request(adminApp).get('/api/performance-records').query({ from: '2026-01-01' });

      const arg = vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]?.[0] as FindManyArg;
      expect(arg.where.date).toBeUndefined();
    });
  });

  describe('쿼리 파라미터 검증 — 잘못된 값이 Prisma까지 닿지 않는다', () => {
    it('연도가 4자리를 넘는 날짜는 400 (date 입력창 연도 오타)', async () => {
      // <input type="date">는 5자리 이상 연도도 유효값으로 허용한다(연도에 숫자를 하나 더 입력한 경우).
      // 검증이 없으면 new Date('202601-07-31')이 연도 202601 Date가 되어 Prisma가 500으로 터진다.
      const res = await request(adminApp)
        .get('/api/performance-records')
        .query({ from: '2026-07-01', to: '202601-07-31' });

      expect(res.status).toBe(400);
      expect(vi.mocked(prisma.performanceRecord.findMany)).not.toHaveBeenCalled();
    });

    it('형식은 맞지만 존재하지 않는 날짜는 400 (2026-02-30)', async () => {
      const res = await request(adminApp)
        .get('/api/performance-records')
        .query({ from: '2026-02-01', to: '2026-02-30' });

      expect(res.status).toBe(400);
      expect(vi.mocked(prisma.performanceRecord.findMany)).not.toHaveBeenCalled();
    });

    it('알 수 없는 recordType은 400', async () => {
      const res = await request(adminApp)
        .get('/api/performance-records')
        .query({ recordType: 'FOO' });

      expect(res.status).toBe(400);
      expect(vi.mocked(prisma.performanceRecord.findMany)).not.toHaveBeenCalled();
    });

    it('숫자가 아닌 limit은 400', async () => {
      const res = await request(adminApp)
        .get('/api/performance-records')
        .query({ limit: 'abc' });

      expect(res.status).toBe(400);
      expect(vi.mocked(prisma.performanceRecord.findMany)).not.toHaveBeenCalled();
    });

    it('빈 문자열 쿼리(?from=)는 기존처럼 미지정으로 취급한다', async () => {
      const res = await request(adminApp)
        .get('/api/performance-records')
        .query({ from: '', to: '', recordType: '', limit: '' });

      expect(res.status).toBe(200);
      const arg = vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]?.[0] as FindManyArg;
      expect(arg.where.date).toBeUndefined();
      expect(arg.where.recordType).toBeUndefined();
      expect(arg.take).toBe(1000);
    });
  });

  describe('정렬·페이지 제한', () => {
    it('1000건 take 제한이 적용된다', async () => {
      await request(adminApp).get('/api/performance-records');

      const arg = vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]?.[0] as FindManyArg;
      expect(arg.take).toBe(1000);
    });

    it('date desc + session asc 정렬', async () => {
      await request(adminApp).get('/api/performance-records');

      const arg = vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]?.[0] as FindManyArg;
      expect(arg.orderBy).toEqual([{ date: 'desc' }, { session: 'asc' }]);
    });
  });
});

// 목록은 1000건에서 잘린다. 검색까지 잘린 배열 안에서만 하면, 같은 사람 실적 2건 중
// 1건만 나오는 일이 실제로 있었다(9월 한 달이 1000건을 넘었다) — 검색은 DB가 한다.
describe('GET /api/performance-records — 검색', () => {
  type SearchArg = { where: { OR?: Array<Record<string, unknown>> } };

  it('검색어를 주면 이름·사업명·메모를 DB에서 찾는다', async () => {
    // 공백을 지운 이름으로 먼저 찾은 id들 — 이용자·단체·직원·사업 하나씩 걸렸다고 본다.
    vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([
      { kind: 'client', id: 'client-1' },
      { kind: 'partner', id: 'partner-1' },
      { kind: 'user', id: 'user-1' },
      { kind: 'category', id: 'cat-1' },
    ] as never);
    await request(adminApp).get('/api/performance-records').query({ search: '박창우' });

    const arg = vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]?.[0] as SearchArg;
    expect(arg.where.OR).toBeDefined();
    const json = JSON.stringify(arg.where.OR);
    expect(json).toContain('박창우');
    expect(json).toContain('client');
    expect(json).toContain('partner');
    expect(json).toContain('participant');
    expect(json).toContain('category');
    expect(json).toContain('note');
  });

  // 현장 요청(2026-10): 사업 관리는 띄어쓰기 없이 찾히는데 실적 입력은 띄어써야만 찾혔다.
  it('이름은 띄어쓰기와 상관없이 찾는다 — 공백을 지운 검색어로 id를 먼저 찾는다', async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([{ kind: 'category', id: 'cat-1' }] as never);

    await request(adminApp).get('/api/performance-records').query({ search: '1인가구 커뮤니티' });

    const raw = vi.mocked(prisma.$queryRaw).mock.calls[0] as unknown[];
    // 태그드 템플릿 인자: [strings, ...values] — 값에 기관 id와 공백 없는 패턴이 들어간다.
    expect(raw).toContain('org1');
    expect(raw).toContain('%1인가구커뮤니티%');

    const arg = vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]?.[0] as SearchArg;
    expect(arg.where.OR).toContainEqual({ categoryId: { in: ['cat-1'] } });
    // 메모는 검색어 그대로와 공백을 지운 것 둘 다로 찾는다.
    expect(arg.where.OR).toContainEqual({ note: { contains: '1인가구 커뮤니티', mode: 'insensitive' } });
    expect(arg.where.OR).toContainEqual({ note: { contains: '1인가구커뮤니티', mode: 'insensitive' } });
  });

  it('검색어가 없으면 OR 조건을 붙이지 않는다', async () => {
    await request(adminApp).get('/api/performance-records').query({ search: '' });

    const arg = vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]?.[0] as SearchArg;
    expect(arg.where.OR).toBeUndefined();
  });

  it('검색해도 organizationId 격리는 그대로다', async () => {
    await request(adminApp).get('/api/performance-records').query({ search: '박창우' });

    const arg = vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]?.[0] as {
      where: { organizationId?: string };
    };
    expect(arg.where.organizationId).toBe('org1');
  });
});

// 탭 뱃지가 "전체 1000 / 개별 250"처럼 어긋나 보이던 자리다 — 받아 온 배열을 세면
// 상한에 걸린 수가 그대로 뱃지가 된다. 세는 일은 DB가 한다.
describe('GET /api/performance-records/counts — 유형별 건수', () => {
  it('유형별로 집계해 돌려준다', async () => {
    vi.mocked(prisma.performanceRecord.groupBy).mockResolvedValue([
      { recordType: 'INDIVIDUAL', _count: { _all: 250 } },
      { recordType: 'ATTENDANCE', _count: { _all: 965 } },
    ] as never);

    const res = await request(adminApp).get('/api/performance-records/counts');

    expect(res.status).toBe(200);
    expect(res.body.total).toBe(1215);
    expect(res.body.byType.INDIVIDUAL).toBe(250);
    expect(res.body.byType.ATTENDANCE).toBe(965);
    expect(res.body.byType.PARTNER).toBe(0);
  });

  it('organizationId 없으면 403', async () => {
    const app = makeApp({ role: 'admin', uid: 'x', organizationId: null });
    const res = await request(app).get('/api/performance-records/counts');
    expect(res.status).toBe(403);
  });

  it('기간·사업·검색어를 목록과 같은 조건으로 센다', async () => {
    await request(adminApp)
      .get('/api/performance-records/counts')
      .query({ from: '2026-09-01', to: '2026-09-30', search: '박창우' });

    const arg = vi.mocked(prisma.performanceRecord.groupBy).mock.calls[0]?.[0] as {
      where: { organizationId?: string; date?: unknown; OR?: unknown };
    };
    expect(arg.where.organizationId).toBe('org1');
    expect(arg.where.date).toBeDefined();
    expect(arg.where.OR).toBeDefined();
  });
});

// "내 실적" 화면은 기관 전체 최근 1000건을 받아 화면에서 내 것만 골랐다. 실적이 많은 기관에서는
// 내가 입력한 예전 실적이 상한 밖으로 밀려 보이지 않았다(2026-12). 서버가 내 것만 돌려준다.
describe('GET /api/performance-records — 내가 입력한 것만(mine=1)', () => {
  it('mine=1이면 요청한 사람이 입력한 실적으로 좁힌다', async () => {
    await request(adminApp).get('/api/performance-records?mine=1&from=2026-12-01&to=2026-12-31');

    const arg = vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]?.[0] as FindManyArg & { where: { createdById?: string } };
    expect(arg.where.organizationId).toBe('org1');
    expect(arg.where.createdById).toBe('admin-uid');
    expect(arg.where.date).toBeDefined();
  });

  it('mine이 없으면 지금처럼 좁히지 않는다', async () => {
    await request(adminApp).get('/api/performance-records');

    const arg = vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]?.[0] as FindManyArg & { where: { createdById?: string } };
    expect(arg.where.createdById).toBeUndefined();
  });

  it('mine에 다른 값을 넣으면 400 — 남의 uid를 넣는 통로가 아니다', async () => {
    const res = await request(adminApp).get('/api/performance-records?mine=other-uid');
    expect(res.status).toBe(400);
    expect(prisma.performanceRecord.findMany).not.toHaveBeenCalled();
  });
});

describe('유료/무료 미지정만 보기 (paid=unset)', () => {
  const PAID_TYPES = ['INDIVIDUAL', 'ATTENDANCE', 'PARTNER'];
  const listWhere = () => vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]?.[0]?.where;

  it('유료/무료를 고르는 유형에서 비어 있는 것만, 본인 기관 안에서 찾는다', async () => {
    await request(adminApp).get('/api/performance-records').query({ paid: 'unset' });
    expect(listWhere()).toMatchObject({ organizationId: 'org1', isPaid: null, recordType: { in: PAID_TYPES } });
  });

  it('유형을 함께 고르면 그 유형만 본다', async () => {
    await request(adminApp).get('/api/performance-records').query({ paid: 'unset', recordType: 'PARTNER' });
    expect(listWhere()).toMatchObject({ isPaid: null, recordType: { in: ['PARTNER'] } });
  });

  it('구분이 없는 유형(인원·건수)은 미지정으로 치지 않는다', async () => {
    await request(adminApp).get('/api/performance-records').query({ paid: 'unset', recordType: 'AGGREGATE' });
    expect(listWhere()).toMatchObject({ recordType: { in: [] } });
  });

  it('건수도 같은 조건으로 센다', async () => {
    await request(adminApp).get('/api/performance-records/counts').query({ paid: 'unset' });
    const where = vi.mocked(prisma.performanceRecord.groupBy).mock.calls[0]?.[0]?.where;
    expect(where).toMatchObject({ organizationId: 'org1', isPaid: null, recordType: { in: PAID_TYPES } });
  });

  it('주지 않으면 거르지 않고, 모르는 값은 400', async () => {
    await request(adminApp).get('/api/performance-records');
    expect(listWhere()).not.toHaveProperty('isPaid');
    expect((await request(adminApp).get('/api/performance-records').query({ paid: 'x' })).status).toBe(400);
  });
});
