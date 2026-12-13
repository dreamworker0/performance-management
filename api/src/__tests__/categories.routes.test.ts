import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

// 1. prisma 모킹
vi.mock('../lib/prisma.js', () => ({
  prisma: {
    category: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      updateMany: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      createMany: vi.fn(),
      deleteMany: vi.fn(),
      findUnique: vi.fn(),
      groupBy: vi.fn(),
    },
    user: { findUnique: vi.fn(), findMany: vi.fn() },
    team: { findMany: vi.fn() },
    categoryYearPolicy: { findUnique: vi.fn() },
    programEnrollment: { findMany: vi.fn(), groupBy: vi.fn(), count: vi.fn() },
    performanceRecord: { findMany: vi.fn(), groupBy: vi.fn(), count: vi.fn(), deleteMany: vi.fn() },
    performanceChangeLog: { create: vi.fn(), deleteMany: vi.fn() },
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
import { resolveRolePermissions } from '../lib/pagePermissions.js';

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
  vi.mocked(prisma.category.createMany).mockReset();
  vi.mocked(prisma.category.deleteMany).mockReset();
  vi.mocked(prisma.category.groupBy).mockReset();
  vi.mocked(prisma.categoryYearPolicy.findUnique).mockReset();
  vi.mocked(prisma.user.findUnique).mockReset();
  // 담당자 기관 검증 — 기본은 'foreign-' 로 시작하는 id 만 다른 기관 소속으로 본다.
  const sameOrgOnly = (args: { where: { id: { in: string[] } } }) =>
    Promise.resolve(args.where.id.in.filter((id) => !id.startsWith('foreign-')).map((id) => ({ id })));
  vi.mocked(prisma.user.findMany).mockReset().mockImplementation(sameOrgOnly as never);
  vi.mocked(prisma.team.findMany).mockReset().mockImplementation(sameOrgOnly as never);
  vi.mocked(prisma.$transaction).mockReset();
  vi.mocked(prisma.$executeRaw).mockReset();
  vi.mocked(prisma.programEnrollment.findMany).mockReset();
  vi.mocked(prisma.programEnrollment.groupBy).mockReset();
  vi.mocked(prisma.programEnrollment.count).mockReset();
  vi.mocked(prisma.performanceRecord.findMany).mockReset();
  vi.mocked(prisma.performanceRecord.groupBy).mockReset();
  vi.mocked(prisma.performanceRecord.count).mockReset();
  vi.mocked(prisma.performanceRecord.deleteMany).mockReset();
  vi.mocked(computeProgress).mockReset();
  // 사업 삭제는 영구 정리한 (이미 삭제된) 실적 수를 변경 이력에 남긴다 — 기본은 0건.
  vi.mocked(prisma.performanceRecord.deleteMany).mockResolvedValue({ count: 0 } as never);
  vi.mocked(prisma.performanceRecord.groupBy).mockResolvedValue([] as never);
  vi.mocked(prisma.performanceChangeLog.create).mockReset().mockResolvedValue({} as never);
  vi.mocked(prisma.performanceChangeLog.deleteMany).mockReset().mockResolvedValue({ count: 0 } as never);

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

describe('GET /api/categories?myScope=true (담당 기준 조회)', () => {
  it('관리자는 배정과 무관하게 전체를 본다', async () => {
    vi.mocked(prisma.category.findMany).mockResolvedValueOnce([
      { id: 'cat1', name: '사업1', path: '/사업1', level: 1 } as never,
    ]);

    const res = await request(adminApp).get('/api/categories?year=2026&myScope=true');

    expect(res.status).toBe(200);
    // 스코프 선행 쿼리 없이 메인 쿼리 1번만 — 배정 필터를 걸지 않는다는 뜻
    expect(vi.mocked(prisma.category.findMany)).toHaveBeenCalledTimes(1);
    const where = vi.mocked(prisma.category.findMany).mock.calls[0]![0]!.where as Record<string, unknown>;
    // 회귀 지점: 예전에는 myScope면 역할을 instructor로 강등해, 남에게 배정한 사업이
    // 관리자 본인의 실적 입력 목록에서 사라졌다(쓰기는 허용되는데 고를 수 없었다).
    expect(where.id).toBeUndefined();
    expect(where).toMatchObject({ organizationId: 'org1', fiscalYear: 2026 });
  });

  it('instructor는 myScope에서도 담당·미지정만 본다', async () => {
    vi.mocked(prisma.category.findMany)
      .mockResolvedValueOnce([{ id: 'leaf-A', path: '/사업1/leaf-A', fiscalYear: 2026 }] as never)
      .mockResolvedValueOnce([{ id: 'anc-1' }] as never)
      .mockResolvedValueOnce([{ id: 'anc-1' }, { id: 'leaf-A' }] as never);

    const res = await request(instructorApp).get('/api/categories?year=2026&myScope=true');

    expect(res.status).toBe(200);
    expect(vi.mocked(prisma.category.findMany)).toHaveBeenCalledTimes(3);
    const where = vi.mocked(prisma.category.findMany).mock.calls[2]![0]!.where as Record<string, unknown>;
    expect(where.id).toEqual({ in: ['leaf-A', 'anc-1'] });
  });

  it('팀장은 myScope에서 팀 범위를 유지한다', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ teamId: 'team-1' } as never);
    vi.mocked(prisma.category.findMany)
      .mockResolvedValueOnce([{ id: 'leaf-A', path: '/사업1/leaf-A', fiscalYear: 2026 }] as never)
      .mockResolvedValueOnce([{ id: 'anc-1' }] as never)
      .mockResolvedValueOnce([{ id: 'anc-1' }, { id: 'leaf-A' }] as never);

    const res = await request(teamLeaderApp).get('/api/categories?year=2026&myScope=true');

    expect(res.status).toBe(200);
    // 관리자만 넓힌다 — 팀장은 그대로 좁은 스코프
    expect(vi.mocked(prisma.category.findMany)).toHaveBeenCalledTimes(3);
    const where = vi.mocked(prisma.category.findMany).mock.calls[2]![0]!.where as Record<string, unknown>;
    expect(where.id).toEqual({ in: ['leaf-A', 'anc-1'] });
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
    expect(res.body.error).toContain('같은 상위 항목 아래에 같은 이름의 사업 단위가 이미 있습니다');
  });

  it('관리자는 성공적으로 카테고리를 생성할 수 있다', async () => {
    vi.mocked(prisma.categoryYearPolicy.findUnique).mockResolvedValueOnce({ levelLabels: ['1','2','3','4'] } as never);
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(null); // 중복 없음
    vi.mocked(prisma.category.create).mockResolvedValueOnce({ id: 'new-cat', name: '새사업' } as never);

    const res = await request(adminApp).post('/api/categories').send({ name: '새사업', year: 2026 });
    expect(res.status).toBe(201);
    expect(res.body.id).toBe('new-cat');
  });

  it('중복 검사를 같은 부모(parentId) 안으로만 한정한다', async () => {
    // 부모/계층이 달라도 같은 이름(예: 여러 사업의 "간식비")을 쓸 수 있어야 한다.
    vi.mocked(prisma.categoryYearPolicy.findUnique).mockResolvedValueOnce({ levelLabels: ['관','항','목','세목'] } as never);
    vi.mocked(prisma.category.findFirst)
      .mockResolvedValueOnce({ id: 'p1', organizationId: 'org1', fiscalYear: 2026, level: 3, path: '/관/항/목', isLeaf: true } as never) // 부모 조회
      .mockResolvedValueOnce(null); // 같은 부모 아래엔 동일 이름 없음
    vi.mocked(prisma.category.create).mockResolvedValueOnce({ id: 'new-leaf', name: '간식비' } as never);

    const res = await request(adminApp)
      .post('/api/categories')
      .send({ name: '간식비', parentId: 'p1', year: 2026 });

    expect(res.status).toBe(201);
    // 중복 검사 쿼리(2번째 findFirst)가 parentId로 스코프됐는지 검증 — 완화의 핵심.
    const dupCall = vi.mocked(prisma.category.findFirst).mock.calls[1];
    expect(dupCall?.[0]).toMatchObject({
      where: { organizationId: 'org1', fiscalYear: 2026, isLeaf: true, name: '간식비', parentId: 'p1' },
    });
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

  it('이름에 _ % 가 있어도 후손 경로는 와일드카드 없이 정확한 접두어로만 고른다', async () => {
    // 'a_b' 를 LIKE 'a_b/%' 로 찾으면 '_' 가 아무 글자나 맞춰 형제 'axb' 의 후손까지 바뀐다.
    vi.mocked(prisma.category.findFirst)
      .mockResolvedValueOnce(leaf({ name: '50%_사업', path: '/2026/관/항/50%_사업' }))
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(leaf({ name: '새이름', path: '/2026/관/항/새이름' }));
    vi.mocked(prisma.category.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.$executeRaw).mockResolvedValue(1 as never);

    const res = await request(adminApp)
      .patch('/api/categories/cat-1')
      .send({ name: '새이름' });

    expect(res.status).toBe(200);
    const rawCall = vi.mocked(prisma.$executeRaw).mock.calls[0];
    const sql = (rawCall?.[0] as unknown as string[]).join('?');
    expect(sql).not.toMatch(/\bLIKE\b/);
    expect(sql).toContain('LEFT(path, ');
    // 접두어는 와일드카드 없이 '경로 + /' 그대로 바인딩된다.
    expect(rawCall?.slice(1)).toContain('/2026/관/항/50%_사업/');
  });

  it('이름 변경 중복 검사도 같은 부모 안에서만 한다', async () => {
    vi.mocked(prisma.category.findFirst)
      .mockResolvedValueOnce(leaf())   // existing (parentId 'p1')
      .mockResolvedValueOnce(null)     // 같은 부모 아래 중복 없음
      .mockResolvedValueOnce(leaf({ name: '새이름', path: '/2026/관/항/새이름' }));
    vi.mocked(prisma.category.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.$executeRaw).mockResolvedValue(1 as never);

    const res = await request(adminApp)
      .patch('/api/categories/cat-1')
      .send({ name: '새이름' });

    expect(res.status).toBe(200);
    const dupCall = vi.mocked(prisma.category.findFirst).mock.calls[1];
    expect(dupCall?.[0]).toMatchObject({
      where: { organizationId: 'org1', fiscalYear: 2026, isLeaf: true, name: '새이름', parentId: 'p1', NOT: { id: 'cat-1' } },
    });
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

  it('등록된 실적이 있으면 삭제를 거부한다 (409)', async () => {
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({ id: 'cat1', organizationId: 'org1' } as never);
    vi.mocked(prisma.category.count).mockResolvedValueOnce(0); // childCount
    vi.mocked(prisma.performanceRecord.count).mockResolvedValueOnce(3);
    vi.mocked(prisma.programEnrollment.count).mockResolvedValueOnce(0);

    const res = await request(adminApp).delete('/api/categories/cat1');
    expect(res.status).toBe(409);
    expect(res.body.error).toContain('실적');
    expect(vi.mocked(prisma.category.deleteMany)).not.toHaveBeenCalled();
  });

  it('출석부 등록 명단이 있으면 삭제를 거부한다 (409)', async () => {
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({ id: 'cat1', organizationId: 'org1' } as never);
    vi.mocked(prisma.category.count).mockResolvedValueOnce(0); // childCount
    vi.mocked(prisma.performanceRecord.count).mockResolvedValueOnce(0);
    vi.mocked(prisma.programEnrollment.count).mockResolvedValueOnce(5);

    const res = await request(adminApp).delete('/api/categories/cat1');
    expect(res.status).toBe(409);
    expect(res.body.error).toContain('출석부 등록 명단');
    expect(vi.mocked(prisma.category.deleteMany)).not.toHaveBeenCalled();
  });

  it('검사 통과 후 FK 위반(P2003)이 나면 500이 아니라 409로 돌려준다', async () => {
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({ id: 'cat1', organizationId: 'org1' } as never);
    vi.mocked(prisma.category.count).mockResolvedValueOnce(0); // childCount
    vi.mocked(prisma.performanceRecord.count).mockResolvedValueOnce(0);
    vi.mocked(prisma.programEnrollment.count).mockResolvedValueOnce(0);
    vi.mocked(prisma.$transaction).mockRejectedValueOnce(
      Object.assign(new Error('Foreign key constraint violated: `program_enrollments_categoryId_fkey`'), {
        code: 'P2003',
      }) as never,
    );

    const res = await request(adminApp).delete('/api/categories/cat1');
    expect(res.status).toBe(409);
    expect(res.body.error).toContain('다시 시도해 주세요');
  });

  it('관리자는 성공적으로 삭제할 수 있다', async () => {
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({ id: 'cat1', organizationId: 'org1', parentId: 'parent-id' } as never);
    vi.mocked(prisma.category.count).mockResolvedValueOnce(0); // childCount
    vi.mocked(prisma.performanceRecord.count).mockResolvedValueOnce(0);
    vi.mocked(prisma.programEnrollment.count).mockResolvedValueOnce(0);
    vi.mocked(prisma.category.count).mockResolvedValueOnce(0); // siblings

    const res = await request(adminApp).delete('/api/categories/cat1');
    expect(res.status).toBe(204);
    // soft delete로 남은 실적 행은 FK를 잡으므로 같은 트랜잭션에서 하드 삭제한다
    expect(vi.mocked(prisma.performanceRecord.deleteMany)).toHaveBeenCalledWith({
      where: { organizationId: 'org1', categoryId: 'cat1' }
    });
    expect(vi.mocked(prisma.category.deleteMany)).toHaveBeenCalledWith({
      where: { id: 'cat1', organizationId: 'org1' }
    });
    expect(vi.mocked(prisma.category.updateMany)).toHaveBeenCalledWith({
      where: { id: 'parent-id', organizationId: 'org1' },
      data: { isLeaf: true }
    });
  });
});

describe('POST /api/categories/bulk-delete (일괄 삭제)', () => {
  it('팀장은 일괄 삭제가 차단된다 (403)', async () => {
    const res = await request(teamLeaderApp)
      .post('/api/categories/bulk-delete')
      .send({ ids: ['cat-1'] });
    expect(res.status).toBe(403);
  });

  it('ids가 비어 있으면 400 (Zod)', async () => {
    const res = await request(adminApp)
      .post('/api/categories/bulk-delete')
      .send({ ids: [] });
    expect(res.status).toBe(400);
  });

  it('실적·출석부·하위 항목이 걸린 사업은 건너뛰고, 나머지만 삭제한다', async () => {
    // 대상 4개: a(삭제 가능), b(하위 있음), c(실적 있음), d(출석부 있음)
    vi.mocked(prisma.category.findMany).mockResolvedValueOnce([
      { id: 'a', name: 'A', parentId: 'pa' },
      { id: 'b', name: 'B', parentId: 'pb' },
      { id: 'c', name: 'C', parentId: 'pc' },
      { id: 'd', name: 'D', parentId: 'pd' },
    ] as never);

    // groupBy 호출 순서: (1) 자식 판정, (2) 실적 판정, (3) 출석부 판정, (4) 삭제 후 부모 잔여 자식
    vi.mocked(prisma.category.groupBy)
      .mockResolvedValueOnce([{ parentId: 'b' }] as never)     // b는 하위 있음
      .mockResolvedValueOnce([] as never);                      // 삭제 후 부모(pa)에 잔여 자식 없음
    vi.mocked(prisma.performanceRecord.groupBy).mockResolvedValueOnce([{ categoryId: 'c' }] as never);
    vi.mocked(prisma.programEnrollment.groupBy).mockResolvedValueOnce([{ categoryId: 'd' }] as never);

    vi.mocked(prisma.category.deleteMany).mockResolvedValueOnce({ count: 1 } as never);
    vi.mocked(prisma.category.updateMany).mockResolvedValueOnce({ count: 1 } as never);

    const res = await request(adminApp)
      .post('/api/categories/bulk-delete')
      .send({ ids: ['a', 'b', 'c', 'd'] });

    expect(res.status).toBe(200);
    expect(res.body.deletedCount).toBe(1);
    expect(res.body.deleted).toEqual(['a']);
    expect(res.body.skippedCount).toBe(3);

    // a만 삭제
    expect(vi.mocked(prisma.category.deleteMany)).toHaveBeenCalledWith({
      where: { id: { in: ['a'] }, organizationId: 'org1' },
    });
    // soft delete로 남은 실적 행은 FK를 잡으므로 같은 트랜잭션에서 하드 삭제한다
    expect(vi.mocked(prisma.performanceRecord.deleteMany)).toHaveBeenCalledWith({
      where: { organizationId: 'org1', categoryId: { in: ['a'] } },
    });
    // 자식이 모두 사라진 부모 pa는 isLeaf=true로 재계산
    expect(vi.mocked(prisma.category.updateMany)).toHaveBeenCalledWith({
      where: { id: { in: ['pa'] }, organizationId: 'org1' },
      data: { isLeaf: true },
    });

    const reasons = Object.fromEntries(
      (res.body.skipped as Array<{ id: string; reason: string }>).map((s) => [s.id, s.reason]),
    );
    expect(reasons.b).toContain('하위 항목');
    expect(reasons.c).toContain('실적');
    expect(reasons.d).toContain('출석부');
  });

  it('삭제 대상이 하나도 없으면 deleteMany를 호출하지 않는다', async () => {
    vi.mocked(prisma.category.findMany).mockResolvedValueOnce([
      { id: 'c', name: 'C', parentId: 'pc' },
    ] as never);
    vi.mocked(prisma.category.groupBy).mockResolvedValueOnce([] as never); // 자식 없음
    vi.mocked(prisma.performanceRecord.groupBy).mockResolvedValueOnce([{ categoryId: 'c' }] as never); // 실적 있음
    vi.mocked(prisma.programEnrollment.groupBy).mockResolvedValueOnce([] as never);

    const res = await request(adminApp)
      .post('/api/categories/bulk-delete')
      .send({ ids: ['c'] });

    expect(res.status).toBe(200);
    expect(res.body.deletedCount).toBe(0);
    expect(res.body.skippedCount).toBe(1);
    expect(vi.mocked(prisma.category.deleteMany)).not.toHaveBeenCalled();
    expect(vi.mocked(prisma.$transaction)).not.toHaveBeenCalled();
  });
});

describe('POST /api/categories/bulk (upsert 모드 — 추경 일괄 수정)', () => {
  it('mode=upsert면 기존 leaf의 목표치·무료유료를 덮어쓴다', async () => {
    // 단계 정책 (maxLevel 4)
    vi.mocked(prisma.categoryYearPolicy.findUnique).mockResolvedValueOnce({
      levelLabels: ['팀명', '기능', '사업명', '세부'],
    } as never);
    // 기존 트리: leaf '/교육/평생/한글'이 이미 존재
    vi.mocked(prisma.category.findMany).mockResolvedValueOnce([
      { id: 'leaf-x', path: '/교육/평생/한글', name: '한글', isLeaf: true },
    ] as never);
    vi.mocked(prisma.category.updateMany).mockResolvedValue({ count: 1 } as never);

    const res = await request(adminApp)
      .post('/api/categories/bulk')
      .send({
        mode: 'upsert',
        year: 2026,
        rows: [{ names: ['교육', '평생', '한글'], isPaid: true, targetCount: 100 }],
      });

    expect(res.status).toBe(200);
    expect(res.body.updatedCount).toBe(1);
    expect(res.body.success[0].action).toBe('update');
    expect(vi.mocked(prisma.category.updateMany)).toHaveBeenCalledWith({
      where: { id: 'leaf-x', organizationId: 'org1' },
      data: { isPaid: true, targetCount: 100 },
    });
  });

  it('기본(create) 모드면 기존 경로는 건너뛴다 (덮어쓰기 안 함)', async () => {
    vi.mocked(prisma.categoryYearPolicy.findUnique).mockResolvedValueOnce({
      levelLabels: ['팀명', '기능', '사업명', '세부'],
    } as never);
    vi.mocked(prisma.category.findMany).mockResolvedValueOnce([
      { id: 'leaf-x', path: '/교육/평생/한글', name: '한글', isLeaf: true },
    ] as never);

    const res = await request(adminApp)
      .post('/api/categories/bulk')
      .send({
        year: 2026,
        rows: [{ names: ['교육', '평생', '한글'], isPaid: true, targetCount: 100 }],
      });

    expect(res.status).toBe(200);
    expect(res.body.updatedCount).toBe(0);
    expect(res.body.skippedCount).toBe(1);
    expect(res.body.success[0].action).toBe('skip');
    expect(vi.mocked(prisma.category.updateMany)).not.toHaveBeenCalled();
  });
});

describe('POST /api/categories/bulk — 담당 지정', () => {
  it('신규 leaf에만 담당 팀·담당자를 붙인다 (경로 중간 노드는 비워 둔다)', async () => {
    vi.mocked(prisma.categoryYearPolicy.findUnique).mockResolvedValueOnce({
      levelLabels: ['팀명', '기능', '사업명'],
    } as never);
    vi.mocked(prisma.category.findMany).mockResolvedValueOnce([] as never);
    vi.mocked(prisma.category.createMany).mockResolvedValue({ count: 3 } as never);

    const res = await request(adminApp)
      .post('/api/categories/bulk')
      .send({
        year: 2026,
        rows: [
          {
            names: ['교육사업', '평생교육', '한글교실'],
            assignedTeamIds: ['team-1'],
            assignedUserIds: ['user-1'],
          },
        ],
      });

    expect(res.status).toBe(200);
    expect(res.body.failedCount).toBe(0);

    const created = vi.mocked(prisma.category.createMany).mock.calls[0]?.[0] as {
      data: Array<{ name: string; isLeaf: boolean; assignedTeamIds: string[]; assignedUserIds: string[] }>;
    };
    const leaf = created.data.find((c) => c.isLeaf);
    const middle = created.data.filter((c) => !c.isLeaf);
    expect(leaf?.assignedTeamIds).toEqual(['team-1']);
    expect(leaf?.assignedUserIds).toEqual(['user-1']);
    expect(middle.every((c) => c.assignedTeamIds.length === 0 && c.assignedUserIds.length === 0)).toBe(true);
  });

  it('upsert 모드에서는 기존 leaf의 담당도 덮어쓴다', async () => {
    vi.mocked(prisma.categoryYearPolicy.findUnique).mockResolvedValueOnce({
      levelLabels: ['팀명', '기능', '사업명'],
    } as never);
    vi.mocked(prisma.category.findMany).mockResolvedValueOnce([
      { id: 'leaf-x', path: '/교육사업/평생교육/한글교실', name: '한글교실', isLeaf: true },
    ] as never);
    vi.mocked(prisma.category.updateMany).mockResolvedValue({ count: 1 } as never);

    const res = await request(adminApp)
      .post('/api/categories/bulk')
      .send({
        mode: 'upsert',
        year: 2026,
        rows: [{ names: ['교육사업', '평생교육', '한글교실'], assignedTeamIds: ['team-2'] }],
      });

    expect(res.status).toBe(200);
    expect(res.body.updatedCount).toBe(1);
    expect(vi.mocked(prisma.category.updateMany)).toHaveBeenCalledWith({
      where: { id: 'leaf-x', organizationId: 'org1' },
      data: { assignedTeamIds: ['team-2'] },
    });
  });
});

describe('POST /api/categories/bulk — 부모가 다른 동일 이름 허용', () => {
  it('서로 다른 상위 아래라면 같은 이름의 세목을 모두 생성한다', async () => {
    vi.mocked(prisma.categoryYearPolicy.findUnique).mockResolvedValueOnce({
      levelLabels: ['관', '항', '목', '세목'],
    } as never);
    vi.mocked(prisma.category.findMany).mockResolvedValueOnce([] as never); // 기존 트리 없음
    vi.mocked(prisma.category.createMany).mockResolvedValue({ count: 4 } as never);

    const res = await request(adminApp)
      .post('/api/categories/bulk')
      .send({
        year: 2026,
        rows: [
          { names: ['교육', '평생', '간식비'] },
          { names: ['문화', '여가', '간식비'] },
        ],
      });

    expect(res.status).toBe(200);
    expect(res.body.failedCount).toBe(0);
    expect(res.body.successCount).toBe(2);
    expect((res.body.success as Array<{ action: string }>).every((s) => s.action === 'create')).toBe(true);
  });
});

describe('POST /api/categories/bulk-update (일괄 수정)', () => {
  it('팀장은 일괄 수정이 차단된다 (403)', async () => {
    const res = await request(teamLeaderApp)
      .post('/api/categories/bulk-update')
      .send({ ids: ['a'], patch: { isActive: false } });
    expect(res.status).toBe(403);
  });

  it('patch가 비어 있으면 400 (Zod refine)', async () => {
    const res = await request(adminApp)
      .post('/api/categories/bulk-update')
      .send({ ids: ['a'], patch: {} });
    expect(res.status).toBe(400);
  });

  it('선택한 leaf들에 지정한 필드만 updateMany로 일괄 적용한다', async () => {
    vi.mocked(prisma.category.updateMany).mockResolvedValueOnce({ count: 3 } as never);

    const res = await request(adminApp)
      .post('/api/categories/bulk-update')
      .send({
        ids: ['a', 'b', 'c'],
        patch: { isPaid: true, targetCount: 50, targetUniquePeople: null },
      });

    expect(res.status).toBe(200);
    expect(res.body.updatedCount).toBe(3);
    // isLeaf·organizationId 가드 + 지정 필드만 반영
    expect(vi.mocked(prisma.category.updateMany)).toHaveBeenCalledWith({
      where: { id: { in: ['a', 'b', 'c'] }, organizationId: 'org1', isLeaf: true },
      data: { isPaid: true, targetCount: 50, targetUniquePeople: null },
    });
  });

  it('활성/비활성 전환도 반영된다', async () => {
    vi.mocked(prisma.category.updateMany).mockResolvedValueOnce({ count: 2 } as never);

    const res = await request(adminApp)
      .post('/api/categories/bulk-update')
      .send({ ids: ['a', 'b'], patch: { isActive: false } });

    expect(res.status).toBe(200);
    expect(vi.mocked(prisma.category.updateMany)).toHaveBeenCalledWith({
      where: { id: { in: ['a', 'b'] }, organizationId: 'org1', isLeaf: true },
      data: { isActive: false },
    });
  });

  // 담당자 일괄 지정 — 사업마다 상세로 들어가 지정하던 것을 한 번에 끝낸다.
  describe('담당자 일괄 지정', () => {
    it('replace는 선택한 담당자로 덮어쓴다', async () => {
      vi.mocked(prisma.category.updateMany).mockResolvedValueOnce({ count: 2 } as never);

      const res = await request(adminApp)
        .post('/api/categories/bulk-update')
        .send({
          ids: ['a', 'b'],
          patch: {
            assigneeMode: 'replace',
            assignedUserIds: ['u1', 'u2'],
            assignedTeamIds: ['t1'],
          },
        });

      expect(res.status).toBe(200);
      expect(vi.mocked(prisma.category.updateMany)).toHaveBeenCalledWith({
        where: { id: { in: ['a', 'b'] }, organizationId: 'org1', isLeaf: true },
        data: {
          assignedUserIds: ['u1', 'u2'],
          assignedTeamIds: ['t1'],
          instructorUserIds: [],
        },
      });
    });

    it('clear는 담당자를 모두 비운다', async () => {
      vi.mocked(prisma.category.updateMany).mockResolvedValueOnce({ count: 5 } as never);

      const res = await request(adminApp)
        .post('/api/categories/bulk-update')
        .send({ ids: ['a'], patch: { assigneeMode: 'clear' } });

      expect(res.status).toBe(200);
      expect(vi.mocked(prisma.category.updateMany)).toHaveBeenCalledWith({
        where: { id: { in: ['a'] }, organizationId: 'org1', isLeaf: true },
        data: { assignedUserIds: [], assignedTeamIds: [], instructorUserIds: [] },
      });
    });

    it('add는 기존 담당자를 지우지 않도록 배열 합집합 한 번으로 처리한다', async () => {
      vi.mocked(prisma.$executeRaw).mockResolvedValueOnce(3 as never);

      const res = await request(adminApp)
        .post('/api/categories/bulk-update')
        .send({
          ids: ['a', 'b', 'c'],
          patch: { assigneeMode: 'add', assignedUserIds: ['u1'] },
        });

      expect(res.status).toBe(200);
      expect(res.body.updatedCount).toBe(3);
      // 사업 수만큼 UPDATE를 보내면 DB 왕복이 그만큼 늘어난다 — 한 번으로 끝내야 한다.
      expect(vi.mocked(prisma.$executeRaw)).toHaveBeenCalledTimes(1);
      expect(vi.mocked(prisma.category.updateMany)).not.toHaveBeenCalled();
    });

    it('add와 다른 항목을 함께 바꾸면 나머지도 반영된다', async () => {
      vi.mocked(prisma.$executeRaw).mockResolvedValueOnce(2 as never);
      vi.mocked(prisma.category.updateMany).mockResolvedValueOnce({ count: 2 } as never);

      const res = await request(adminApp)
        .post('/api/categories/bulk-update')
        .send({
          ids: ['a', 'b'],
          patch: { assigneeMode: 'add', assignedTeamIds: ['t1'], isActive: false },
        });

      expect(res.status).toBe(200);
      expect(vi.mocked(prisma.category.updateMany)).toHaveBeenCalledWith({
        where: { id: { in: ['a', 'b'] }, organizationId: 'org1', isLeaf: true },
        data: { isActive: false },
      });
    });

    it('지정할 담당자가 하나도 없으면 400 — clear와 구분한다', async () => {
      const res = await request(adminApp)
        .post('/api/categories/bulk-update')
        .send({ ids: ['a'], patch: { assigneeMode: 'replace', assignedUserIds: [] } });

      expect(res.status).toBe(400);
    });

    it('팀장은 담당자 일괄 지정도 차단된다 (403)', async () => {
      const res = await request(teamLeaderApp)
        .post('/api/categories/bulk-update')
        .send({ ids: ['a'], patch: { assigneeMode: 'clear' } });

      expect(res.status).toBe(403);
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

// 사업 삭제는 그 사업의 이미 삭제된 실적을 DB에서 영구 정리한다. 활성 실적이 있으면
// 삭제가 막히므로 정리되는 것은 삭제분뿐이지만, "사업이 언제 누구에 의해 없어졌나"와
// 정리된 건수는 실적 변경 이력에 남아야 한다(0건이어도 남긴다).
describe('사업 삭제 — 실적 변경 이력', () => {
  function changeData(callIndex = 0) {
    return (vi.mocked(prisma.performanceChangeLog.create).mock.calls[callIndex]![0] as { data: Record<string, unknown> }).data;
  }

  it('단건 삭제는 사업 이름과 영구 정리한 실적 수를 남긴다', async () => {
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({ id: 'cat1', name: '경로식당', organizationId: 'org1', parentId: null } as never);
    vi.mocked(prisma.category.count).mockResolvedValueOnce(0);
    vi.mocked(prisma.performanceRecord.count).mockResolvedValueOnce(0);
    vi.mocked(prisma.programEnrollment.count).mockResolvedValueOnce(0);
    vi.mocked(prisma.performanceRecord.deleteMany).mockResolvedValueOnce({ count: 12 } as never);

    const res = await request(adminApp).delete('/api/categories/cat1');

    expect(res.status).toBe(204);
    expect(changeData()).toMatchObject({
      organizationId: 'org1',
      action: 'DELETE',
      source: 'category-delete',
      actorUid: 'admin-uid',
      recordId: null,
      recordCount: 12,
      categoryId: 'cat1',
      changes: { categoryName: '경로식당' },
    });
  });

  it('정리한 실적이 0건이어도 남긴다', async () => {
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({ id: 'cat1', name: '경로식당', organizationId: 'org1', parentId: null } as never);
    vi.mocked(prisma.category.count).mockResolvedValueOnce(0);
    vi.mocked(prisma.performanceRecord.count).mockResolvedValueOnce(0);
    vi.mocked(prisma.programEnrollment.count).mockResolvedValueOnce(0);

    await request(adminApp).delete('/api/categories/cat1');

    expect(prisma.performanceChangeLog.create).toHaveBeenCalledTimes(1);
    expect(changeData()).toMatchObject({ recordCount: 0, source: 'category-delete' });
  });

  it('삭제가 막히면(실적 있음) 남기지 않는다', async () => {
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({ id: 'cat1', name: '경로식당', organizationId: 'org1', parentId: null } as never);
    vi.mocked(prisma.category.count).mockResolvedValueOnce(0);
    vi.mocked(prisma.performanceRecord.count).mockResolvedValueOnce(3);
    vi.mocked(prisma.programEnrollment.count).mockResolvedValueOnce(0);

    const res = await request(adminApp).delete('/api/categories/cat1');

    expect(res.status).toBe(409);
    expect(prisma.performanceChangeLog.create).not.toHaveBeenCalled();
  });

  it('일괄 삭제는 실제로 지운 사업마다 한 줄씩, 사업별 정리 건수로 남긴다', async () => {
    vi.mocked(prisma.category.findMany).mockResolvedValueOnce([
      { id: 'a', name: '경로식당', parentId: null },
      { id: 'b', name: '밑반찬', parentId: null },
      { id: 'c', name: '실적있음', parentId: null },
    ] as never);
    vi.mocked(prisma.category.groupBy).mockResolvedValueOnce([] as never); // 자식 판정
    vi.mocked(prisma.performanceRecord.groupBy)
      .mockResolvedValueOnce([{ categoryId: 'c' }] as never)                         // 활성 실적 판정
      .mockResolvedValueOnce([{ categoryId: 'a', _count: { _all: 5 } }] as never);  // 영구 정리분
    vi.mocked(prisma.programEnrollment.groupBy).mockResolvedValueOnce([] as never);

    const res = await request(adminApp).post('/api/categories/bulk-delete').send({ ids: ['a', 'b', 'c'] });

    expect(res.status).toBe(200);
    // 영구 정리분 집계는 삭제분만 센다 — deletedAt 을 명시해야 soft delete 확장이 덮어쓰지 않는다.
    const purgeWhere = (vi.mocked(prisma.performanceRecord.groupBy).mock.calls[1]![0] as { where: Record<string, unknown> }).where;
    expect(purgeWhere).toMatchObject({ organizationId: 'org1', deletedAt: { not: null } });

    expect(prisma.performanceChangeLog.create).toHaveBeenCalledTimes(2);
    expect(changeData(0)).toMatchObject({ categoryId: 'a', recordCount: 5, changes: { categoryName: '경로식당' } });
    expect(changeData(1)).toMatchObject({ categoryId: 'b', recordCount: 0, changes: { categoryName: '밑반찬' } });
  });
});

describe('사업 담당자 배열은 같은 기관 직원·팀만 받는다', () => {
  // 2026-10-17 권한 감사 #7 — 다른 기관 직원 id 를 담당자로 넣으면 그 직원의 담당 범위
  // (scopeCategoriesForRole)에 남의 기관 사업이 섞일 수 있었다.

  it('PATCH 에 다른 기관 직원을 담당자로 넣으면 400 이고 쓰지 않는다', async () => {
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(leaf());

    const res = await request(adminApp)
      .patch('/api/categories/cat-1')
      .send({ assignedUserIds: ['user-1', 'foreign-user'] });

    expect(res.status).toBe(400);
    expect(prisma.category.updateMany).not.toHaveBeenCalled();
    expect(prisma.user.findMany).toHaveBeenCalledWith({
      where: { id: { in: ['user-1', 'foreign-user'] }, organizationId: 'org1' },
      select: { id: true },
    });
  });

  it('PATCH 에 다른 기관 팀·강사를 넣어도 400', async () => {
    for (const body of [{ assignedTeamIds: ['foreign-team'] }, { instructorUserIds: ['foreign-inst'] }]) {
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(leaf());
      const res = await request(adminApp).patch('/api/categories/cat-1').send(body);
      expect(res.status).toBe(400);
    }
    expect(prisma.category.updateMany).not.toHaveBeenCalled();
  });

  it('팀장이 자기 사업 강사로 다른 기관 직원을 넣으면 400', async () => {
    vi.mocked(prisma.category.findFirst)
      .mockResolvedValueOnce(leaf()) // existing
      .mockResolvedValueOnce(leaf()); // checkCategoryAccess
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ teamId: 'team-1' } as never);

    const res = await request(teamLeaderApp)
      .patch('/api/categories/cat-1')
      .send({ instructorUserIds: ['foreign-inst'] });

    expect(res.status).toBe(400);
    expect(prisma.category.updateMany).not.toHaveBeenCalled();
  });

  it('같은 기관 담당자는 그대로 저장된다(회귀)', async () => {
    vi.mocked(prisma.category.findFirst)
      .mockResolvedValueOnce(leaf())
      .mockResolvedValueOnce(leaf({ assignedUserIds: ['user-1'] }));
    vi.mocked(prisma.category.updateMany).mockResolvedValueOnce({ count: 1 } as never);

    const res = await request(adminApp)
      .patch('/api/categories/cat-1')
      .send({ assignedUserIds: ['user-1', 'user-1'], assignedTeamIds: [] });

    expect(res.status).toBe(200);
    // 빈 배열은 조회하지 않는다
    expect(prisma.team.findMany).not.toHaveBeenCalled();
  });

  it('일괄 등록(POST /bulk) 행에 다른 기관 담당자가 있으면 400 이고 아무것도 만들지 않는다', async () => {
    vi.mocked(prisma.categoryYearPolicy.findUnique).mockResolvedValueOnce({
      levelLabels: ['팀명', '기능', '사업명'],
    } as never);
    vi.mocked(prisma.category.findMany).mockResolvedValueOnce([] as never);

    const res = await request(adminApp)
      .post('/api/categories/bulk')
      .send({
        year: 2026,
        rows: [
          { names: ['교육사업', '평생교육', '한글교실'], assignedUserIds: ['user-1'] },
          { names: ['교육사업', '평생교육', '컴퓨터'], assignedTeamIds: ['foreign-team'] },
        ],
      });

    expect(res.status).toBe(400);
    expect(prisma.category.createMany).not.toHaveBeenCalled();
    expect(prisma.category.updateMany).not.toHaveBeenCalled();
  });

  it.each(['replace', 'add'] as const)('일괄 수정(bulk-update %s)에 다른 기관 담당자가 있으면 400', async (assigneeMode) => {
    const res = await request(adminApp)
      .post('/api/categories/bulk-update')
      .send({ ids: ['a', 'b'], patch: { assigneeMode, assignedUserIds: ['u1'], instructorUserIds: ['foreign-inst'] } });

    expect(res.status).toBe(400);
    expect(prisma.category.updateMany).not.toHaveBeenCalled();
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
  });
});

describe('GET /api/categories/:id/attendance-matrix — 페이지 권한 게이트', () => {
  // 2026-10-17 권한 감사 — 명단(GET /enrollments)과 같은 기준(enrollments:read 또는 records:read).
  // 기본 권한이 dashboard 뿐인 영양사가 아무 사업의 출석 명단을 받아 가던 경로다.
  function appWithPages(role: Role, uid: string) {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      Object.assign(req, { role, uid, organizationId: 'org1', teamId: null, pagePermissions: resolveRolePermissions(role, null, null) });
      next();
    });
    app.use('/api/categories', router);
    app.use(errorHandler);
    return app;
  }

  it('기본 권한의 영양사는 403 이고 사업을 조회하지 않는다', async () => {
    const res = await request(appWithPages('nutritionist', 'nut-uid'))
      .get('/api/categories/cat-1/attendance-matrix')
      .query({ year: 2026, month: 3 });

    expect(res.status).toBe(403);
    expect(prisma.category.findFirst).not.toHaveBeenCalled();
  });

  it('records 권한이 있는 직원은 게이트를 지난다(회귀 — 없는 사업이면 404)', async () => {
    vi.mocked(prisma.category.findFirst).mockResolvedValue(null);

    const res = await request(appWithPages('employee', 'emp-uid'))
      .get('/api/categories/cat-1/attendance-matrix')
      .query({ year: 2026, month: 3 });

    expect(res.status).toBe(404);
    expect(prisma.category.findFirst).toHaveBeenCalled();
  });
});
