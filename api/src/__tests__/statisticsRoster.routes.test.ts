import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    category: { findFirst: vi.fn(), findMany: vi.fn(), findUnique: vi.fn() },
    client: { findFirst: vi.fn(), findMany: vi.fn() },
    performanceRecord: { findMany: vi.fn(), findFirst: vi.fn(), count: vi.fn() },
    programEnrollment: { findFirst: vi.fn() },
    organization: { findUnique: vi.fn() },
    user: { findUnique: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));

import router from '../routes/statistics.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';
import { resolveRolePermissions } from '../lib/pagePermissions.js';
import type { Role } from '../middleware/auth.js';

function makeApp(opts: { role: Role; uid: string; organizationId: string | null; teamId?: string | null }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, {
      ...opts,
      teamId: opts.teamId ?? null,
      pagePermissions: resolveRolePermissions(opts.role, null, null),
    });
    next();
  });
  app.use('/api/statistics', router);
  app.use(errorHandler);
  return app;
}

const adminApp = makeApp({ role: 'admin', uid: 'admin-uid', organizationId: 'org1' });

/** 고른 사업 노드(leaf 하나) 해석 — resolveLeafCategories가 두 번 조회한다. */
function givenLeaf(id = 'leaf1', name = '한글교실') {
  vi.mocked(prisma.category.findMany)
    .mockResolvedValueOnce([{ id, path: `/A/${id}`, isLeaf: true, fiscalYear: 2026 }] as never)
    .mockResolvedValueOnce([
      { id, path: `/A/${id}`, name, targetCount: null, targetUniquePeople: null, targetTotalPeople: null },
    ] as never);
}

function rec(clientId: string, name: string, date: string, over: Record<string, unknown> = {}) {
  return {
    date: new Date(`${date}T00:00:00Z`),
    clientId,
    categoryId: 'leaf1',
    client: {
      id: clientId,
      clientNumber: `NUM-${clientId}`,
      name,
      profile: {
        gender: 'female',
        birthDate: new Date('1960-05-10T00:00:00Z'),
        // 저장은 암호문이고 읽을 때 Prisma 확장이 풀어 준다(테스트는 평문 그대로).
        phone: '010-1234-5678',
      },
    },
    ...over,
  };
}

beforeEach(() => {
  vi.mocked(prisma.category.findMany).mockReset();
  vi.mocked(prisma.performanceRecord.findMany).mockReset();
  // 이용자 실적 조회 뒤에 단체 실적 조회가 한 번 더 있다 — 따로 주지 않으면 빈 목록.
  vi.mocked(prisma.performanceRecord.findMany).mockResolvedValue([] as never);
  vi.mocked(prisma.performanceRecord.count).mockReset();
  // 통계 규모 가드(lib/statsGuard.ts)와 "이름 없는 실적" 집계가 모두 count를 쓴다.
  vi.mocked(prisma.performanceRecord.count).mockResolvedValue(0 as never);
  vi.mocked(prisma.auditLog.create).mockReset();
  vi.mocked(prisma.auditLog.create).mockResolvedValue({} as never);
});

// 분류별 실적은 "몇 명"까지만 알려줘서, 누가 왔는지 보려면 실적 엑셀을 통째로
// 내려받아 손으로 추려야 했다.
describe('GET /api/statistics/category-roster', () => {
  it('organizationId 없으면 403', async () => {
    const app = makeApp({ role: 'admin', uid: 'x', organizationId: null });
    const res = await request(app).get('/api/statistics/category-roster?from=2026-01-01&to=2026-12-31');
    expect(res.status).toBe(403);
  });

  it('from/to 누락 시 400', async () => {
    const res = await request(adminApp).get('/api/statistics/category-roster');
    expect(res.status).toBe(400);
  });

  it('같은 사람이 여러 번 와도 한 줄로 묶고 참여 횟수를 센다', async () => {
    givenLeaf();
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([
      rec('c1', '강태희', '2026-03-02'),
      rec('c1', '강태희', '2026-03-09'),
      rec('c1', '강태희', '2026-04-06'),
    ] as never);

    const res = await request(adminApp).get(
      '/api/statistics/category-roster?from=2026-01-01&to=2026-12-31&categoryId=leaf1',
    );

    expect(res.status).toBe(200);
    expect(res.body.rows).toHaveLength(1);
    expect(res.body.rows[0]).toMatchObject({
      name: '강태희',
      clientNumber: 'NUM-c1',
      visits: 3,
      firstDate: '2026-03-02',
      lastDate: '2026-04-06',
    });
    // 실인원 1 · 연인원 3 — 이 둘이 명단 화면의 머리글이다.
    expect(res.body.uniqueClients).toBe(1);
    expect(res.body.totalVisits).toBe(3);
  });

  it('연락처를 함께 준다 — 명단으로 참여자에게 연락하는 쓰임', async () => {
    givenLeaf();
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([
      rec('c1', '강태희', '2026-03-02'),
    ] as never);

    const res = await request(adminApp).get(
      '/api/statistics/category-roster?from=2026-01-01&to=2026-12-31&categoryId=leaf1',
    );

    expect(res.body.rows[0]).toMatchObject({ phone: '010-1234-5678' });
  });

  // 결정 #24(2026-10-17): 여러 명의 연락처가 한꺼번에 나가는 응답은 관리자가 아니면 가린다.
  it('관리자가 아니면(통계 권한을 받은 employee) 연락처를 가린다', async () => {
    givenLeaf();
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([
      rec('c1', '강태희', '2026-03-02'),
    ] as never);
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      Object.assign(req, {
        role: 'employee', uid: 'emp-uid', organizationId: 'org1', teamId: null,
        pagePermissions: { progress: 'read' },
      });
      next();
    });
    app.use('/api/statistics', router);
    app.use(errorHandler);

    const res = await request(app).get(
      '/api/statistics/category-roster?from=2026-01-01&to=2026-12-31&categoryId=leaf1',
    );

    expect(res.status).toBe(200);
    expect(res.body.rows[0]).toMatchObject({ phone: '010-****-5678' });
  });

  it('이름 가나다순으로 돌려준다 — 명단이니까', async () => {
    givenLeaf();
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([
      rec('c2', '홍길동', '2026-03-02'),
      rec('c1', '강태희', '2026-03-02'),
      rec('c3', '나재현', '2026-03-02'),
    ] as never);

    const res = await request(adminApp).get(
      '/api/statistics/category-roster?from=2026-01-01&to=2026-12-31&categoryId=leaf1',
    );

    expect(res.body.rows.map((r: { name: string }) => r.name)).toEqual(['강태희', '나재현', '홍길동']);
  });

  it('나이는 기간 마지막 날 기준이다 — 나이대별 실적과 같은 기준', async () => {
    givenLeaf();
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([
      rec('c1', '강태희', '2026-03-02'),
    ] as never);

    const res = await request(adminApp).get(
      '/api/statistics/category-roster?from=2026-01-01&to=2026-12-31&categoryId=leaf1',
    );

    // 1960-05-10 생 · 기준 2026-12-31 → 만 66세
    expect(res.body.rows[0]).toMatchObject({ birthDate: '1960-05-10', age: 66 });
  });

  it('이름이 남지 않는 실적(집계·단체·직원) 건수를 함께 알려준다', async () => {
    givenLeaf();
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([
      rec('c1', '강태희', '2026-03-02'),
    ] as never);
    // 첫 count는 규모 가드, 둘째가 이름 없는 실적.
    vi.mocked(prisma.performanceRecord.count)
      .mockResolvedValueOnce(0 as never)
      .mockResolvedValueOnce(12 as never);

    const res = await request(adminApp).get(
      '/api/statistics/category-roster?from=2026-01-01&to=2026-12-31&categoryId=leaf1',
    );

    // 이 수를 숨기면 "명단 1명"과 "실적 13건"이 설명되지 않는다.
    expect(res.body.unnamedRecords).toBe(12);
  });

  // 단체도 실인원(1곳=1)으로 세는데 명단에는 없어, 실인원과 명단 수가 맞지 않았다.
  it('단체 실적은 단체마다 한 줄로 따로 돌려준다 — 실인원은 1곳=1, 인원은 합', async () => {
    givenLeaf();
    const partnerRec = (partnerId: string, name: string, date: string, headCount: number) => ({
      date: new Date(`${date}T00:00:00Z`),
      categoryId: 'leaf1',
      headCount,
      partner: { id: partnerId, name, types: [{ partnerType: { name: '상가' } }] },
    });
    vi.mocked(prisma.performanceRecord.findMany)
      .mockResolvedValueOnce([rec('c1', '강태희', '2026-03-02')] as never) // 이용자
      .mockResolvedValueOnce([
        partnerRec('p1', '들녘', '2026-10-02', 1),
        partnerRec('p1', '들녘', '2026-10-06', 20),
        partnerRec('p2', '미누플레르', '2026-10-06', 5),
      ] as never);

    const res = await request(adminApp).get(
      '/api/statistics/category-roster?from=2026-01-01&to=2026-12-31&categoryId=leaf1',
    );

    expect(res.body.partnerRows).toEqual([
      expect.objectContaining({ partnerId: 'p1', name: '들녘', partnerType: '상가', visits: 2, headCount: 21, firstDate: '2026-10-02', lastDate: '2026-10-06' }),
      expect.objectContaining({ partnerId: 'p2', name: '미누플레르', visits: 1, headCount: 5 }),
    ]);
    expect(res.body.uniquePartners).toBe(2);
    expect(res.body.partnerHeadCount).toBe(26);
    // 이용자 쪽 숫자는 그대로
    expect(res.body.uniqueClients).toBe(1);

    // 단체 조회도 기관·기간·사업으로 묶는다
    const where = (vi.mocked(prisma.performanceRecord.findMany).mock.calls[1]![0] as { where: Record<string, unknown> }).where;
    expect(where).toMatchObject({ organizationId: 'org1', recordType: 'PARTNER' });
  });

  it('명단에 못 들어가는 실적에서 단체는 빠진다(집계·직원만 센다)', async () => {
    givenLeaf();
    await request(adminApp).get(
      '/api/statistics/category-roster?from=2026-01-01&to=2026-12-31&categoryId=leaf1',
    );
    const countCalls = vi.mocked(prisma.performanceRecord.count).mock.calls;
    const unnamed = countCalls[countCalls.length - 1]![0] as { where: { recordType: { in: string[] } } };
    expect(unnamed.where.recordType.in).toEqual(['AGGREGATE', 'STAFF']);
  });

  it('고른 사업에 실적이 없으면 빈 명단이다', async () => {
    vi.mocked(prisma.category.findMany)
      .mockResolvedValueOnce([] as never)
      .mockResolvedValueOnce([] as never);

    const res = await request(adminApp).get(
      '/api/statistics/category-roster?from=2026-01-01&to=2026-12-31&categoryId=nope',
    );

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ rows: [], uniqueClients: 0, totalVisits: 0 });
  });

  it('조회만으로는 감사 로그를 남기지 않는다 — 화면에 보는 것은 내보내기가 아니다', async () => {
    givenLeaf();
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([
      rec('c1', '강태희', '2026-03-02'),
    ] as never);

    await request(adminApp).get(
      '/api/statistics/category-roster?from=2026-01-01&to=2026-12-31&categoryId=leaf1',
    );

    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });
});

// 명단은 이용자 이름·이용자번호가 줄줄이 담긴 파일로 기관 밖에 나간다.
describe('POST /api/statistics/category-roster/export', () => {
  it('사유 없이는 거절한다 — 화면에서만 물으면 요청을 직접 불러 건너뛸 수 있다', async () => {
    const res = await request(adminApp)
      .post('/api/statistics/category-roster/export')
      .send({ from: '2026-01-01', to: '2026-12-31', categoryId: 'leaf1' });

    expect(res.status).toBe(400);
    expect(prisma.performanceRecord.findMany).not.toHaveBeenCalled();
  });

  it('한 글자 사유도 거절한다', async () => {
    const res = await request(adminApp)
      .post('/api/statistics/category-roster/export')
      .send({ from: '2026-01-01', to: '2026-12-31', reason: '보' });

    expect(res.status).toBe(400);
  });

  it('사유를 받으면 명단을 주고 누가 왜 내보냈는지 남긴다', async () => {
    givenLeaf();
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([
      rec('c1', '강태희', '2026-03-02'),
    ] as never);

    const res = await request(adminApp)
      .post('/api/statistics/category-roster/export')
      .send({ from: '2026-01-01', to: '2026-12-31', categoryId: 'leaf1', reason: '구청 분기 보고 제출' });

    expect(res.status).toBe(200);
    expect(res.body.rows).toHaveLength(1);

    const entry = vi.mocked(prisma.auditLog.create).mock.calls[0]![0] as {
      data: { action: string; targetCount: number; metadata: Record<string, unknown> };
    };
    expect(entry.data.action).toBe('CLIENT_PII_EXPORT');
    expect(entry.data.targetCount).toBe(1);
    expect(entry.data.metadata).toMatchObject({
      reason: '구청 분기 보고 제출',
      scope: 'categoryRoster',
      categoryIds: ['leaf1'],
    });
    // 무엇이 나갔는지는 남긴다 — 연락처가 포함되는 경로임이 기록에 보여야 한다.
    expect(entry.data.metadata.fields).toContain('phone');
  });

  it('감사 로그 metadata 에 이름·이용자번호를 담지 않는다', async () => {
    givenLeaf();
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([
      rec('c1', '강태희', '2026-03-02'),
    ] as never);

    await request(adminApp)
      .post('/api/statistics/category-roster/export')
      .send({ from: '2026-01-01', to: '2026-12-31', categoryId: 'leaf1', reason: '구청 보고' });

    // 감사 로그가 개인정보의 두 번째 사본이 되면 안 된다.
    const dump = JSON.stringify(vi.mocked(prisma.auditLog.create).mock.calls[0]);
    expect(dump).not.toContain('강태희');
    expect(dump).not.toContain('NUM-c1');
    expect(dump).not.toContain('010-1234-5678');
  });
});
