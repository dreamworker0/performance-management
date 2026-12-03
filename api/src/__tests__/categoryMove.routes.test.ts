/**
 * 사업 분류 이동 — POST /api/categories/:id/move
 *
 * 장안종합사회복지관(2026-12): 실적이 입력된 사업을 다른 분류 밑으로 옮기고 싶다는 요청.
 * 결정: 이동을 허용하고 실적은 사업에 붙은 채 함께 옮긴다(실적은 categoryId 만 들고 있어
 * 경로를 다시 쓸 필요가 없다). 대신 미리보기(dryRun)로 함께 옮겨질 실적 건수를 먼저 보여 주고,
 * 트리가 깨지는 이동(자기 하위로, 단계 초과, 같은 이름, 실적 있는 사업 아래로)은 막는다.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    category: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      updateMany: vi.fn(),
      count: vi.fn(),
    },
    categoryYearPolicy: { findUnique: vi.fn() },
    programEnrollment: { count: vi.fn() },
    performanceRecord: { count: vi.fn() },
    performanceChangeLog: { create: vi.fn() },
    $transaction: vi.fn(),
    $executeRaw: vi.fn(),
  },
}));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));
vi.mock('../lib/computeProgress.js', () => ({ computeProgress: vi.fn() }));

import router from '../routes/categories.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';
import type { Role } from '../middleware/auth.js';

function makeApp(role: Role) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, { role, uid: `${role}-uid`, organizationId: 'org1' });
    next();
  });
  app.use('/api/categories', router);
  app.use(errorHandler);
  return app;
}
const adminApp = makeApp('admin');

interface Node {
  id: string;
  organizationId: string;
  fiscalYear: number;
  parentId: string | null;
  level: number;
  path: string;
  name: string;
  isLeaf: boolean;
}

function node(id: string, path: string, isLeaf: boolean, over: Partial<Node> = {}): Node {
  const parts = path.split('/').filter(Boolean);
  return {
    id,
    organizationId: 'org1',
    fiscalYear: 2026,
    parentId: null,
    level: parts.length,
    path,
    name: parts[parts.length - 1]!,
    isLeaf,
    ...over,
  };
}

let world: Node[];
// 활성 실적·출석부 명단 건수(사업 id 별)
let records: Record<string, number>;
let enrollments: Record<string, number>;

function matches(n: Node, where: Record<string, unknown>): boolean {
  if (where.organizationId !== undefined && n.organizationId !== where.organizationId) return false;
  if (where.id !== undefined && n.id !== where.id) return false;
  if (where.fiscalYear !== undefined && n.fiscalYear !== where.fiscalYear) return false;
  if (where.parentId !== undefined && n.parentId !== where.parentId) return false;
  const not = where.NOT as { id?: string } | undefined;
  if (not?.id !== undefined && n.id === not.id) return false;
  if (where.path !== undefined) {
    const p = where.path as string | { startsWith: string };
    if (typeof p === 'string' ? n.path !== p : !n.path.startsWith(p.startsWith)) return false;
  }
  return true;
}

function countBy(map: Record<string, number>, where: { categoryId: string | { in: string[] } }): number {
  const ids = typeof where.categoryId === 'string' ? [where.categoryId] : where.categoryId.in;
  return ids.reduce((sum, id) => sum + (map[id] ?? 0), 0);
}

beforeEach(() => {
  world = [
    node('d1', '/답십리', false),
    node('d2', '/답십리/공간개방', false, { parentId: 'd1' }),
    node('s1', '/서비스', false),
    node('s2', '/서비스/가정지원', false, { parentId: 's1' }),
    node('s3', '/서비스/가정지원/꿈지원금', true, { parentId: 's2' }),
    node('s4', '/서비스/단독', false, { parentId: 's1' }),
    node('s5', '/서비스/단독/혼자', true, { parentId: 's4' }),
    node('t1', '/총무', false),
    node('t2', '/총무/역량', true, { parentId: 't1' }),
    node('t3', '/총무/빈사업', true, { parentId: 't1' }),
    node('t4', '/총무/가정지원', true, { parentId: 't1' }),
    node('y1', '/작년분류', false, { fiscalYear: 2025 }),
    node('o1', '/남의기관', false, { organizationId: 'org2' }),
  ];
  records = { s3: 12, t2: 5 };
  enrollments = { s3: 3 };

  vi.mocked(prisma.category.findFirst).mockReset().mockImplementation((async (args: { where: Record<string, unknown> }) =>
    // 실제 Prisma 처럼 사본을 돌려준다 — 같은 객체를 주면 이후 쓰기가 읽어 둔 값까지 바꾼다.
    { const hit = world.find((n) => matches(n, args.where)); return hit ? { ...hit } : null; }) as never);
  vi.mocked(prisma.category.findMany).mockReset().mockImplementation((async (args: { where: Record<string, unknown> }) =>
    world.filter((n) => matches(n, args.where)).map((n) => ({ ...n }))) as never);
  vi.mocked(prisma.category.count).mockReset().mockImplementation((async (args: { where: Record<string, unknown> }) =>
    world.filter((n) => matches(n, args.where)).length) as never);
  // 쓰기는 실제로 world 를 바꿔 이어지는 조회(남은 형제 수 등)가 바뀐 트리를 보게 한다.
  vi.mocked(prisma.category.updateMany).mockReset().mockImplementation((async (args: { where: Record<string, unknown>; data: Partial<Node> }) => {
    const hit = world.filter((n) => matches(n, args.where));
    hit.forEach((n) => Object.assign(n, args.data));
    return { count: hit.length };
  }) as never);
  vi.mocked(prisma.$executeRaw).mockReset().mockResolvedValue(1 as never);
  vi.mocked(prisma.categoryYearPolicy.findUnique).mockReset().mockResolvedValue(null as never);
  vi.mocked(prisma.performanceRecord.count).mockReset().mockImplementation((async (args: { where: { categoryId: string | { in: string[] } } }) =>
    countBy(records, args.where)) as never);
  vi.mocked(prisma.programEnrollment.count).mockReset().mockImplementation((async (args: { where: { categoryId: string | { in: string[] } } }) =>
    countBy(enrollments, args.where)) as never);
  vi.mocked(prisma.performanceChangeLog.create).mockReset().mockResolvedValue({} as never);
  vi.mocked(prisma.$transaction).mockReset().mockImplementation((cb: never) =>
    (cb as unknown as (tx: typeof prisma) => unknown)(prisma) as never);
});

const byId = (id: string) => world.find((n) => n.id === id)!;

/** $executeRaw 태그드 템플릿 호출에서 바인딩 값만 꺼낸다. */
function rawValues(): unknown[] {
  const call = vi.mocked(prisma.$executeRaw).mock.calls[0];
  return call ? call.slice(1) : [];
}

describe('POST /api/categories/:id/move — 이동', () => {
  it('사업을 다른 중분류 아래로 옮기면 부모·경로·단계가 바뀌고 실적 건수를 알려 준다', async () => {
    const res = await request(adminApp).post('/api/categories/s3/move').send({ parentId: 'd2' });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      dryRun: false,
      fromPath: '/서비스/가정지원/꿈지원금',
      toPath: '/답십리/공간개방/꿈지원금',
      recordCount: 12,
      enrollmentCount: 3,
    });
    expect(byId('s3')).toMatchObject({ parentId: 'd2', path: '/답십리/공간개방/꿈지원금', level: 3 });
    // 실적은 categoryId 로만 묶여 있어 건드리지 않는다 — 사업과 함께 따라간다.
    expect(res.body.category).toMatchObject({ id: 's3', path: '/답십리/공간개방/꿈지원금' });
  });

  it('dryRun 은 아무것도 바꾸지 않고 옮겨질 실적·명단 건수만 알려 준다', async () => {
    const res = await request(adminApp).post('/api/categories/s3/move').send({ parentId: 'd2', dryRun: true });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      dryRun: true,
      toPath: '/답십리/공간개방/꿈지원금',
      recordCount: 12,
      enrollmentCount: 3,
      category: null,
    });
    expect(prisma.category.updateMany).not.toHaveBeenCalled();
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
    expect(prisma.performanceChangeLog.create).not.toHaveBeenCalled();
  });

  it('하위 항목이 있는 분류를 옮기면 하위 경로·단계도 함께 바뀌고, 하위 사업의 실적까지 센다', async () => {
    const res = await request(adminApp).post('/api/categories/s2/move').send({ parentId: 'd2' });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ toPath: '/답십리/공간개방/가정지원', recordCount: 12, movedNodeCount: 2 });
    expect(byId('s2')).toMatchObject({ parentId: 'd2', level: 3 });
    // 후손은 한 번의 UPDATE 로: 새 경로 접두어와 단계 차이(+1)를 넘긴다.
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
    expect(rawValues()).toEqual(expect.arrayContaining(['/답십리/공간개방/가정지원', 1, 'org1', 2026, '/서비스/가정지원/']));
  });

  it('하위가 없으면 후손 UPDATE 를 돌리지 않는다', async () => {
    await request(adminApp).post('/api/categories/s3/move').send({ parentId: 'd2' });
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
  });

  it('옮긴 뒤 비게 된 원래 상위 항목은 사업 단위(leaf)로 돌아가고, 미리보기에서도 알려 준다', async () => {
    const preview = await request(adminApp).post('/api/categories/s5/move').send({ parentId: 'd2', dryRun: true });
    expect(preview.body.emptiedParent).toEqual({ id: 's4', name: '단독' });

    const res = await request(adminApp).post('/api/categories/s5/move').send({ parentId: 'd2' });
    expect(res.status).toBe(200);
    expect(byId('s4').isLeaf).toBe(true);
  });

  it('형제가 남아 있으면 원래 상위 항목은 그대로다', async () => {
    world.push(node('s6', '/서비스/가정지원/다른사업', true, { parentId: 's2' }));
    const res = await request(adminApp).post('/api/categories/s3/move').send({ parentId: 'd2' });
    expect(res.status).toBe(200);
    expect(res.body.emptiedParent).toBeNull();
    expect(byId('s2').isLeaf).toBe(false);
  });

  it('실적이 없는 사업 아래로 옮기면 그 사업은 상위 항목이 된다', async () => {
    const preview = await request(adminApp).post('/api/categories/s3/move').send({ parentId: 't3', dryRun: true });
    expect(preview.body.targetWasLeaf).toBe(true);

    const res = await request(adminApp).post('/api/categories/s3/move').send({ parentId: 't3' });
    expect(res.status).toBe(200);
    expect(byId('t3').isLeaf).toBe(false);
    expect(byId('s3')).toMatchObject({ path: '/총무/빈사업/꿈지원금', level: 3 });
  });

  it('맨 위(대분류 자리)로도 옮길 수 있다', async () => {
    const res = await request(adminApp).post('/api/categories/s2/move').send({ parentId: null });
    expect(res.status).toBe(200);
    expect(byId('s2')).toMatchObject({ parentId: null, path: '/가정지원', level: 1 });
    expect(rawValues()).toEqual(expect.arrayContaining(['/가정지원', -1]));
  });
});

describe('POST /api/categories/:id/move — 막는 경우', () => {
  it('실적이 있는 사업 아래로는 옮기지 못한다 — 그 실적이 상위 항목에 남게 된다', async () => {
    const res = await request(adminApp).post('/api/categories/s3/move').send({ parentId: 't2' });
    expect(res.status).toBe(409);
    expect(res.body.error).toContain('역량');
    expect(prisma.category.updateMany).not.toHaveBeenCalled();
  });

  it('출석부 명단이 있는 사업 아래로도 옮기지 못한다', async () => {
    enrollments.t3 = 2;
    const res = await request(adminApp).post('/api/categories/s3/move').send({ parentId: 't3' });
    expect(res.status).toBe(409);
    expect(prisma.category.updateMany).not.toHaveBeenCalled();
  });

  it('자기 자신이나 자기 하위 항목 아래로는 옮기지 못한다', async () => {
    const self = await request(adminApp).post('/api/categories/s2/move').send({ parentId: 's2' });
    const child = await request(adminApp).post('/api/categories/s2/move').send({ parentId: 's3' });
    expect(self.status).toBe(400);
    expect(child.status).toBe(400);
    expect(prisma.category.updateMany).not.toHaveBeenCalled();
  });

  it('지금 있는 자리로 옮기려 하면 400', async () => {
    const res = await request(adminApp).post('/api/categories/s3/move').send({ parentId: 's2' });
    expect(res.status).toBe(400);
  });

  it('기관이 정한 단계 수를 넘게 되면 막는다', async () => {
    vi.mocked(prisma.categoryYearPolicy.findUnique).mockResolvedValue({ levelLabels: ['대', '중', '소'] } as never);
    // s2(2단계, 하위 s3 3단계)를 d2(2단계) 아래로 → 하위가 4단계가 된다.
    const res = await request(adminApp).post('/api/categories/s2/move').send({ parentId: 'd2' });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('3단계');
    expect(prisma.category.updateMany).not.toHaveBeenCalled();
  });

  it('옮길 곳에 같은 이름이 이미 있으면 409', async () => {
    const res = await request(adminApp).post('/api/categories/s2/move').send({ parentId: 't1' });
    expect(res.status).toBe(409);
    expect(res.body.error).toContain('/총무/가정지원');
  });

  it('다른 회계연도 항목 아래로는 옮기지 못한다', async () => {
    const res = await request(adminApp).post('/api/categories/s3/move').send({ parentId: 'y1' });
    expect(res.status).toBe(400);
  });

  it('다른 기관 항목은 찾지 못한다(404)', async () => {
    const target = await request(adminApp).post('/api/categories/s3/move').send({ parentId: 'o1' });
    const self = await request(adminApp).post('/api/categories/o1/move').send({ parentId: 'd1' });
    expect(target.status).toBe(404);
    expect(self.status).toBe(404);
  });

  it('검사와 저장 사이에 같은 경로가 생기면(P2002) 409 로 돌려준다', async () => {
    vi.mocked(prisma.$transaction).mockRejectedValueOnce(Object.assign(new Error('unique'), { code: 'P2002' }));
    const res = await request(adminApp).post('/api/categories/s3/move').send({ parentId: 'd2' });
    expect(res.status).toBe(409);
  });

  it.each(['teamLeader', 'instructor'] as Role[])('%s 는 분류를 옮기지 못한다(403)', async (role) => {
    const res = await request(makeApp(role)).post('/api/categories/s3/move').send({ parentId: 'd2' });
    expect(res.status).toBe(403);
    expect(prisma.category.updateMany).not.toHaveBeenCalled();
  });

  it('parentId 가 빠지면 400', async () => {
    const res = await request(adminApp).post('/api/categories/s3/move').send({});
    expect(res.status).toBe(400);
  });
});

describe('POST /api/categories/:id/move — 실적 변경 이력', () => {
  it('누가 어디서 어디로 옮겼는지, 실적 몇 건이 함께 옮겨졌는지 남긴다', async () => {
    await request(adminApp).post('/api/categories/s3/move').send({ parentId: 'd2' });

    expect(prisma.performanceChangeLog.create).toHaveBeenCalledTimes(1);
    const data = vi.mocked(prisma.performanceChangeLog.create).mock.calls[0]![0].data;
    expect(data).toMatchObject({
      organizationId: 'org1',
      action: 'UPDATE',
      source: 'category-move',
      actorUid: 'admin-uid',
      categoryId: 's3',
      recordCount: 12,
      changes: { path: { from: '/서비스/가정지원/꿈지원금', to: '/답십리/공간개방/꿈지원금' } },
    });
  });

  it('실적이 없는 사업을 옮겨도 이력은 남긴다', async () => {
    await request(adminApp).post('/api/categories/s5/move').send({ parentId: 'd2' });
    expect(prisma.performanceChangeLog.create).toHaveBeenCalledTimes(1);
  });
});
