// 내보내기 라우트(routes/exports.ts) 입력 검증·조직 격리 단위 테스트
import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    performanceRecord: { findMany: vi.fn(), count: vi.fn() },
    category: { findFirst: vi.fn(), findMany: vi.fn() },
    user: { findUnique: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));

import router from '../routes/exports.js';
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
  app.use('/api/exports', router);
  app.use(errorHandler);
  return app;
}

const adminApp = makeApp({ role: 'admin', uid: 'admin-uid', organizationId: 'org1' });

/** 기간은 필수라 스코프 테스트에도 붙인다. */
const RANGE = { from: '2026-01-01', to: '2026-12-31' };

beforeEach(() => {
  vi.mocked(prisma.performanceRecord.findMany).mockReset().mockResolvedValue([] as never);
  vi.mocked(prisma.performanceRecord.count).mockReset().mockResolvedValue(0 as never);
  vi.mocked(prisma.category.findFirst).mockReset();
  vi.mocked(prisma.category.findMany).mockReset().mockResolvedValue([] as never);
  vi.mocked(prisma.user.findUnique).mockReset().mockResolvedValue({ teamId: null } as never);
  vi.mocked(prisma.auditLog.create).mockReset().mockResolvedValue({ id: 'a1' } as never);
});

describe('GET /api/exports/performance.csv — 입력 검증', () => {
  it('organizationId 없으면 403', async () => {
    const app = makeApp({ role: 'admin', uid: 'x', organizationId: null });
    const res = await request(app).get('/api/exports/performance.csv');
    expect(res.status).toBe(403);
  });

  it('from이 잘못된 날짜 형식이면 400 (findMany 미호출)', async () => {
    const res = await request(adminApp)
      .get('/api/exports/performance.csv')
      .query({ from: 'garbage' });
    expect(res.status).toBe(400);
    expect(vi.mocked(prisma.performanceRecord.findMany)).not.toHaveBeenCalled();
  });

  it('to가 YYYY-MM-DD가 아니면 400', async () => {
    const res = await request(adminApp)
      .get('/api/exports/performance.csv')
      .query({ to: '2026/01/01' });
    expect(res.status).toBe(400);
  });

  // 기간이 없으면 기관 전체 기간의 실적을 include 5개와 함께 통째로 메모리에 올렸다.
  // 이 라우트가 저장소에서 가장 큰 단일 조회 위험이었다.
  it('기간(from·to)이 없으면 400 — findMany 미호출', async () => {
    const res = await request(adminApp).get('/api/exports/performance.csv');
    expect(res.status).toBe(400);
    expect(vi.mocked(prisma.performanceRecord.findMany)).not.toHaveBeenCalled();
  });

  it('from만 있고 to가 없으면 400', async () => {
    const res = await request(adminApp)
      .get('/api/exports/performance.csv')
      .query({ from: '2026-01-01' });
    expect(res.status).toBe(400);
  });

  it('기간을 주면 200 + CSV 헤더 + organizationId 격리', async () => {
    const res = await request(adminApp)
      .get('/api/exports/performance.csv')
      .query({ from: '2026-01-01', to: '2026-12-31' });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    const arg = vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]?.[0] as {
      where: { organizationId: string };
    };
    expect(arg.where.organizationId).toBe('org1');
  });

  it('내보낼 건수가 상한을 넘으면 400 — 조회 전에 막는다', async () => {
    vi.mocked(prisma.performanceRecord.count).mockResolvedValueOnce(50_001 as never);

    const res = await request(adminApp)
      .get('/api/exports/performance.csv')
      .query({ from: '2020-01-01', to: '2030-12-31' });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('50,001');
    expect(vi.mocked(prisma.performanceRecord.findMany)).not.toHaveBeenCalled();
  });

  it('상한 이하면 그대로 통과한다', async () => {
    vi.mocked(prisma.performanceRecord.count).mockResolvedValueOnce(50_000 as never);

    const res = await request(adminApp)
      .get('/api/exports/performance.csv')
      .query({ from: '2026-01-01', to: '2026-12-31' });

    expect(res.status).toBe(200);
  });

  it('건수 세기는 실제 조회와 같은 where를 쓴다', async () => {
    await request(adminApp)
      .get('/api/exports/performance.csv')
      .query({ from: '2026-01-01', to: '2026-12-31' });

    const countWhere = vi.mocked(prisma.performanceRecord.count).mock.calls[0]?.[0]?.where;
    const findWhere = (vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]?.[0] as { where: unknown }).where;
    expect(countWhere).toEqual(findWhere);
  });

  it('유효한 날짜 범위는 200', async () => {
    const res = await request(adminApp)
      .get('/api/exports/performance.csv')
      .query({ from: '2026-01-01', to: '2026-12-31' });
    expect(res.status).toBe(200);
  });

  it('없는 사업 id면 404 — 기관 전체 실적을 내보내지 않는다', async () => {
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(null as never);

    const res = await request(adminApp)
      .get('/api/exports/performance.csv')
      .query({ from: '2026-01-01', to: '2026-12-31', categoryId: 'missing' });

    expect(res.status).toBe(404);
    expect(res.body.error).toContain('사업');
    expect(vi.mocked(prisma.performanceRecord.findMany)).not.toHaveBeenCalled();
  });
});

describe('GET /api/exports/performance.csv — 역할 스코프(기관 내 권한 경계)', () => {
  it('instructor 내보내기는 담당 사업(categoryId)으로 스코프된다', async () => {
    // scopeCategoriesForRole 내부: 담당 leaf 조회(category.findMany) + teamId 조회(user.findUnique)
    vi.mocked(prisma.category.findMany).mockResolvedValue([
      { id: 'c1', path: '/svc1', fiscalYear: 2026 },
    ] as never);

    const app = makeApp({ role: 'instructor', uid: 'inst1', organizationId: 'org1', teamId: null });
    const res = await request(app).get('/api/exports/performance.csv').query(RANGE);
    expect(res.status).toBe(200);

    const arg = vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]?.[0] as {
      where: { organizationId: string; categoryId?: { in: string[] } };
    };
    // 스코프 미적용 시 categoryId 필터가 없어 담당 밖 전체 기관 실적이 유출된다 → 회귀 방지
    expect(arg.where.categoryId).toEqual({ in: ['c1'] });
  });

  it('담당 사업이 하나도 없는 instructor는 빈 스코프(어떤 실적도 안 나감)', async () => {
    vi.mocked(prisma.category.findMany).mockResolvedValue([] as never);
    const app = makeApp({ role: 'instructor', uid: 'inst2', organizationId: 'org1', teamId: null });
    const res = await request(app).get('/api/exports/performance.csv').query(RANGE);
    expect(res.status).toBe(200);
    const arg = vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]?.[0] as {
      where: { categoryId?: { in: string[] } };
    };
    expect(arg.where.categoryId).toEqual({ in: [] });
  });

  it('admin은 스코프 없이 전체 실적을 내보낸다', async () => {
    const res = await request(adminApp).get('/api/exports/performance.csv').query(RANGE);
    expect(res.status).toBe(200);
    const arg = vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]?.[0] as {
      where: { categoryId?: unknown };
    };
    expect(arg.where.categoryId).toBeUndefined();
  });
});

/** CSV 한 행을 만드는 최소 실적 모양. */
function rec(overrides: Record<string, unknown> = {}) {
  return {
    date: new Date('2026-03-02T00:00:00Z'),
    session: 1,
    recordType: 'INDIVIDUAL',
    isPaid: false,
    note: '',
    headCount: null,
    category: { path: '/a/b', name: '사업' },
    client: { name: '홍길동', clientNumber: 'C-001' },
    participant: null,
    partner: null,
    createdBy: { name: '작성자' },
    ...overrides,
  };
}

describe('GET /api/exports/performance.csv — CSV 수식 주입 방어', () => {
  // 엑셀은 =·+·-·@로 시작하는 셀을 수식으로 실행한다. 비고(note)는 직원이 자유롭게
  // 적는 칸이라 =HYPERLINK(...) 같은 값이 그대로 나가면 받은 사람의 PC에서 실행된다.
  it.each([
    ['=HYPERLINK("http://evil","클릭")'],
    ['+1+1'],
    ['-2+3'],
    ['@SUM(A1)'],
    ['\t=1'],
  ])('비고가 %s로 시작하면 앞에 작은따옴표를 붙여 텍스트로 만든다', async (note) => {
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([rec({ note })] as never);

    const res = await request(adminApp).get('/api/exports/performance.csv').query(RANGE);

    expect(res.status).toBe(200);
    const row = res.text.trim().split('\n')[1]!;
    // 쉼표·따옴표가 든 값은 CSV 따옴표로 감싸지므로 앞 네 글자만 본다
    expect(row).toContain(`'${note.slice(0, 4)}`);
  });

  it('이용자 이름처럼 다른 칸도 같은 규칙을 적용한다', async () => {
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce(
      [rec({ client: { name: '=cmd', clientNumber: 'C-1' } })] as never,
    );
    const res = await request(adminApp).get('/api/exports/performance.csv').query(RANGE);
    expect(res.text).toContain("'=cmd(C-1)");
  });

  it('빈 값 자리표시(-)와 평범한 값은 건드리지 않는다', async () => {
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce(
      [rec({ recordType: 'STAFF', participant: null, note: '보통 메모' })] as never,
    );
    const res = await request(adminApp).get('/api/exports/performance.csv').query(RANGE);
    const row = res.text.trim().split('\n')[1]!;
    expect(row).toContain(',-,-,');
    expect(row.endsWith(',보통 메모')).toBe(true);
    expect(row).not.toContain("'");
  });
});

describe('GET /api/exports/performance.csv — 집계 인원 표기', () => {
  const counts = { recordType: 'AGGREGATE', client: null, freeMaleCount: 1, freeFemaleCount: 2, paidMaleCount: 3, paidFemaleCount: 4 };

  it('성별 미상은 적은 실적에만 붙인다', async () => {
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce(
      [rec({ ...counts, freeUnknownCount: 30, paidUnknownCount: 0 }), rec({ ...counts, freeUnknownCount: null, paidUnknownCount: null })] as never,
    );
    const res = await request(adminApp).get('/api/exports/performance.csv').query(RANGE);
    const rows = res.text.trim().split('\n');
    expect(rows[1]).toContain('무료(남:1/여:2/미상:30), 유료(남:3/여:4)');
    expect(rows[2]).toContain('무료(남:1/여:2), 유료(남:3/여:4)');
  });
});

describe('GET /api/exports/performance.csv — 감사 로그', () => {
  // 이용자 실명·이용자번호가 나가는 경로다. 같은 데이터를 내보내는 POST
  // /performance-records/export 는 이미 PERFORMANCE_EXPORT 를 남긴다.
  it('내보내기에 성공하면 PERFORMANCE_EXPORT 를 남기고 metadata 에 PII 를 넣지 않는다', async () => {
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([rec(), rec()] as never);

    const res = await request(adminApp).get('/api/exports/performance.csv').query(RANGE);

    expect(res.status).toBe(200);
    const audit = vi.mocked(prisma.auditLog.create).mock.calls[0]![0] as { data: Record<string, unknown> };
    expect(audit.data).toMatchObject({
      action: 'PERFORMANCE_EXPORT',
      organizationId: 'org1',
      actorUid: 'admin-uid',
      targetCount: 2,
    });
    expect(audit.data.metadata).toMatchObject({ format: 'csv', from: RANGE.from, to: RANGE.to, scope: 'all' });
    expect(JSON.stringify(audit.data.metadata)).not.toContain('홍길동');
  });

  it('입력이 잘못돼 내보내지 않았으면 남기지 않는다', async () => {
    await request(adminApp).get('/api/exports/performance.csv');
    expect(vi.mocked(prisma.auditLog.create)).not.toHaveBeenCalled();
  });

  it('감사 기록이 실패해도 내보내기는 된다', async () => {
    vi.mocked(prisma.auditLog.create).mockRejectedValueOnce(new Error('DB 연결 끊김'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const res = await request(adminApp).get('/api/exports/performance.csv').query(RANGE);

    expect(res.status).toBe(200);
    spy.mockRestore();
  });
});
