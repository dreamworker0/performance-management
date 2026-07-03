import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import type { Request, Response, NextFunction } from 'express';

// 1. prisma 모킹
vi.mock('../lib/prisma.js', () => ({
  prisma: {
    category: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      updateMany: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      deleteMany: vi.fn(),
      findUnique: vi.fn(),
      groupBy: vi.fn(),
    },
    user: { findUnique: vi.fn() },
    categoryYearPolicy: { findUnique: vi.fn() },
    programEnrollment: { findMany: vi.fn() },
    performanceRecord: { findMany: vi.fn() },
    $transaction: vi.fn(),
    $executeRaw: vi.fn(),
  },
}));

// 2. firebase-admin 모킹
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));

// 3. 외부 서비스 함수 모킹
vi.mock('../lib/computeProgress.js', () => ({
  computeProgress: vi.fn(),
}));

import router from '../routes/categories.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';
import type { Role } from '../middleware/auth.js';
import { computeProgress } from '../lib/computeProgress.js';

function makeApp(opts: { role: Role; uid: string; organizationId: string | null; teamId?: string | null }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, opts);
    next();
  });
  app.use('/api/categories', router);
  app.use(errorHandler);
  return app;
}

const adminApp = makeApp({ role: 'admin', uid: 'admin-uid', organizationId: 'org1' });
const teamLeaderApp = makeApp({ role: 'teamLeader', uid: 'tl-uid', organizationId: 'org1', teamId: 'team-1' });
const instructorApp = makeApp({ role: 'instructor', uid: 'inst-uid', organizationId: 'org1' });
const noOrgApp = makeApp({ role: 'admin', uid: 'admin-uid', organizationId: null });

// leaf 카테고리 픽스처
function leaf(over: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'cat-1',
    organizationId: 'org1',
    fiscalYear: 2026,
    parentId: 'p1',
    level: 4,
    path: '/2026/관/항/세목',
    name: '세목',
    isLeaf: true,
    isActive: true,
    assignedUserIds: [],
    assignedTeamIds: ['team-1'],
    instructorUserIds: [],
    targetCount: 0,
    ...over,
  } as never;
}

beforeEach(() => {
  vi.mocked(prisma.category.findFirst).mockReset();
  vi.mocked(prisma.category.findMany).mockReset();
  vi.mocked(prisma.category.findUnique).mockReset();
  vi.mocked(prisma.category.updateMany).mockReset();
  vi.mocked(prisma.category.count).mockReset();
  vi.mocked(prisma.category.create).mockReset();
  vi.mocked(prisma.category.deleteMany).mockReset();
  vi.mocked(prisma.categoryYearPolicy.findUnique).mockReset();
  vi.mocked(prisma.user.findUnique).mockReset();
  vi.mocked(prisma.$transaction).mockReset();
  vi.mocked(prisma.$executeRaw).mockReset();
  vi.mocked(prisma.programEnrollment.findMany).mockReset();
  vi.mocked(prisma.performanceRecord.findMany).mockReset();
  vi.mocked(computeProgress).mockReset();

  // 트랜잭션은 콜백을 동일 prisma mock으로 실행
  vi.mocked(prisma.$transaction).mockImplementation((cb: never) =>
    (cb as unknown as (tx: typeof prisma) => unknown)(prisma) as never,
  );
});

describe('GET /api/categories (전체 트리 조회)', () => {
  it('organizationId가 없으면 403을 반환한다', async () => {
    const res = await request(noOrgApp).get('/api/categories');
    expect(res.status).toBe(403);
  });

  it('관리자는 전체 사업 트리를 조회할 수 있다', async () => {
    vi.mocked(prisma.category.findMany).mockResolvedValueOnce([
      { id: 'cat1', name: '사업1', path: '/사업1', level: 1 } as never,
    ]);

    const res = await request(adminApp).get('/api/categories?year=2026');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(vi.mocked(prisma.category.findMany)).toHaveBeenCalledTimes(1);
  });

  it('instructor는 담당 사업 및 미지정 사업만 조회할 수 있다 (2단 쿼리)', async () => {
    vi.mocked(prisma.category.findMany)
      .mockResolvedValueOnce([{ id: 'leaf-A', path: '/사업1/leaf-A', fiscalYear: 2026 }] as never) // scopeCategoriesForRole 1 (leaves)
      .mockResolvedValueOnce([{ id: 'anc-1' }] as never) // scopeCategoriesForRole 2 (ancestors)
      .mockResolvedValueOnce([{ id: 'anc-1' }, { id: 'leaf-A' }] as never); // 라우터 메인 쿼리

    const res = await request(instructorApp).get('/api/categories?year=2026');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
  });
});

describe('GET /api/categories/:id/progress', () => {
  it('정상 접근 시 진척률을 반환한다', async () => {
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(leaf());
    vi.mocked(computeProgress).mockResolvedValueOnce({
      total: 100, completed: 50, percent: 50, recordsCount: 5
    } as never);

    const res = await request(adminApp).get('/api/categories/cat-1/progress');
    expect(res.status).toBe(200);
    expect(res.body.percent).toBe(50);
    expect(vi.mocked(computeProgress)).toHaveBeenCalledWith('org1', 'cat-1', 2026);
  });

  it('타 기관 리소스 접근 시 404를 반환한다 (checkCategoryAccess)', async () => {
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(null);
    const res = await request(adminApp).get('/api/categories/other-cat/progress');
    expect(res.status).toBe(404);
  });
});

describe('POST /api/categories', () => {
  it('Zod 검증 실패 시 400을 반환한다 (이름에 / 포함)', async () => {
    const res = await request(adminApp).post('/api/categories').send({ name: '새/사업' });
    expect(res.status).toBe(400);
  });

  it('중복된 leaf 이름 생성 시 409를 반환한다', async () => {
    vi.mocked(prisma.categoryYearPolicy.findUnique).mockResolvedValueOnce({ levelLabels: ['1','2','3','4'] } as never);
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({ path: '/기존사업' } as never); // dupLeaf

    const res = await request(adminApp).post('/api/categories').send({ name: '기존사업', year: 2026 });
    expect(res.status).toBe(409);
    expect(res.body.error).toContain('이미 같은 이름의 사업 단위가 있습니다');
  });

  it('관리자는 성공적으로 카테고리를 생성할 수 있다', async () => {
    vi.mocked(prisma.categoryYearPolicy.findUnique).mockResolvedValueOnce({ levelLabels: ['1','2','3','4'] } as never);
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(null); // 중복 없음
    vi.mocked(prisma.category.create).mockResolvedValueOnce({ id: 'new-cat', name: '새사업' } as never);

    const res = await request(adminApp).post('/api/categories').send({ name: '새사업', year: 2026 });
    expect(res.status).toBe(201);
    expect(res.body.id).toBe('new-cat');
  });
});

describe('PATCH /api/categories/:id — 팀장 메타 수정 권한', () => {
  it('팀장이 자기 팀 leaf 사업의 targetCount를 수정하면 200', async () => {
    vi.mocked(prisma.category.findFirst)
      .mockResolvedValueOnce(leaf()) // existing
      .mockResolvedValueOnce(leaf()) // checkCategoryAccess: category
      .mockResolvedValueOnce(leaf({ targetCount: 50 })); // 갱신 후
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ teamId: 'team-1' } as never);
    vi.mocked(prisma.category.updateMany).mockResolvedValueOnce({ count: 1 } as never);

    const res = await request(teamLeaderApp)
      .patch('/api/categories/cat-1')
      .send({ targetCount: 50 });

    expect(res.status).toBe(200);
    expect(res.body.targetCount).toBe(50);
    expect(vi.mocked(prisma.$transaction)).not.toHaveBeenCalled();
  });

  it('팀장이 타 팀 사업을 수정하려 하면 403', async () => {
    const other = leaf({ assignedTeamIds: ['team-2'] });
    vi.mocked(prisma.category.findFirst)
      .mockResolvedValueOnce(other)
      .mockResolvedValueOnce(other);
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ teamId: 'team-1' } as never);

    const res = await request(teamLeaderApp)
      .patch('/api/categories/cat-1')
      .send({ targetCount: 50 });

    expect(res.status).toBe(403);
    expect(res.body.error).toContain('담당 사업이 아닙니다');
  });

  it('팀장이 name 변경을 포함하면 403 (관리자 전용 필드)', async () => {
    vi.mocked(prisma.category.findFirst)
      .mockResolvedValueOnce(leaf())
      .mockResolvedValueOnce(leaf());
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ teamId: 'team-1' } as never);

    const res = await request(teamLeaderApp)
      .patch('/api/categories/cat-1')
      .send({ name: '바뀐이름' });

    expect(res.status).toBe(403);
    expect(res.body.error).toContain('이름 변경·팀 배정은 관리자만');
  });

  it('팀장이 assignedTeamIds 변경을 포함하면 403 (관리자 전용 필드)', async () => {
    vi.mocked(prisma.category.findFirst)
      .mockResolvedValueOnce(leaf())
      .mockResolvedValueOnce(leaf());
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ teamId: 'team-1' } as never);

    const res = await request(teamLeaderApp)
      .patch('/api/categories/cat-1')
      .send({ assignedTeamIds: ['team-1', 'team-2'] });

    expect(res.status).toBe(403);
  });

  it('팀장이 non-leaf(상위 항목)를 수정하려 하면 403', async () => {
    const branch = leaf({ id: 'cat-branch', isLeaf: false, assignedTeamIds: [] });
    vi.mocked(prisma.category.findFirst)
      .mockResolvedValueOnce(branch)
      .mockResolvedValueOnce(branch);

    const res = await request(teamLeaderApp)
      .patch('/api/categories/cat-branch')
      .send({ targetCount: 10 });

    expect(res.status).toBe(403);
    expect(res.body.error).toContain('사업 단위(leaf)만');
  });

  it('관리자는 이름 변경 + path 일괄 갱신이 정상 동작 (회귀 없음)', async () => {
    vi.mocked(prisma.category.findFirst)
      .mockResolvedValueOnce(leaf())
      .mockResolvedValueOnce(null) // 이름 중복 없음
      .mockResolvedValueOnce(leaf({ name: '새이름', path: '/2026/관/항/새이름' })); 
    vi.mocked(prisma.category.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.$executeRaw).mockResolvedValue(1 as never);

    const res = await request(adminApp)
      .patch('/api/categories/cat-1')
      .send({ name: '새이름' });

    expect(res.status).toBe(200);
    expect(res.body.name).toBe('새이름');
    expect(vi.mocked(prisma.$transaction)).toHaveBeenCalled();

    // 후손 path 갱신 raw SQL은 substring 오프셋을 ::int로 캐스트해야 한다.
    // (없으면 Prisma가 bigint로 바인딩 → Postgres 42883: substring(varchar,bigint) 없음)
    const rawCall = vi.mocked(prisma.$executeRaw).mock.calls[0];
    const sql = (rawCall?.[0] as unknown as string[]).join('?');
    expect(sql).toContain('SUBSTRING(path FROM ');
    expect(sql).toContain('::int');
  });
});

describe('DELETE /api/categories/:id', () => {
  it('하위 항목이 있는 경우 삭제를 거부한다 (409)', async () => {
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({ id: 'cat1', organizationId: 'org1' } as never);
    vi.mocked(prisma.category.count).mockResolvedValueOnce(2); // childCount

    const res = await request(adminApp).delete('/api/categories/cat1');
    expect(res.status).toBe(409);
    expect(res.body.error).toContain('하위 항목이 있어 삭제할 수 없습니다');
  });

  it('관리자는 성공적으로 삭제할 수 있다', async () => {
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({ id: 'cat1', organizationId: 'org1', parentId: 'parent-id' } as never);
    vi.mocked(prisma.category.count).mockResolvedValueOnce(0); // childCount
    vi.mocked(prisma.category.count).mockResolvedValueOnce(0); // siblings

    const res = await request(adminApp).delete('/api/categories/cat1');
    expect(res.status).toBe(204);
    expect(vi.mocked(prisma.category.deleteMany)).toHaveBeenCalledWith({
      where: { id: 'cat1', organizationId: 'org1' }
    });
    expect(vi.mocked(prisma.category.updateMany)).toHaveBeenCalledWith({
      where: { id: 'parent-id', organizationId: 'org1' },
      data: { isLeaf: true }
    });
  });
});

describe('카테고리 트리 골격 변경 — 팀장 차단', () => {
  it('팀장이 사업 생성(POST)을 시도하면 403', async () => {
    const res = await request(teamLeaderApp)
      .post('/api/categories')
      .send({ name: '신규사업' });
    expect(res.status).toBe(403);
  });

  it('팀장이 사업 삭제(DELETE)를 시도하면 403', async () => {
    const res = await request(teamLeaderApp).delete('/api/categories/cat-1');
    expect(res.status).toBe(403);
  });
});
