import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    client: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    organization: { findUnique: vi.fn() },
    category: { findMany: vi.fn() },
    performanceRecord: { findMany: vi.fn(), findFirst: vi.fn(), count: vi.fn(), deleteMany: vi.fn() },
    programEnrollment: { findMany: vi.fn(), findFirst: vi.fn() },
    counselingRecord: { count: vi.fn() },
    auditLog: { create: vi.fn() },
    clientProfile: { upsert: vi.fn(), updateMany: vi.fn(), findMany: vi.fn().mockResolvedValue([]) },
    clientStatusChange: { create: vi.fn() },
    adminDistrict: { findFirst: vi.fn(), create: vi.fn() },
    $transaction: vi.fn(),
    $queryRaw: vi.fn(),
  },
}));

vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));
vi.mock('../lib/clientNumber.js', () => ({
  generateClientNumber: vi.fn().mockResolvedValue('C-2026-0001'),
}));

import router from '../routes/clients.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';
import { resolveRolePermissions } from '../lib/pagePermissions.js';
import type { AdminPagePermissions } from '../lib/pagePermissions.js';
import type { Role } from '../middleware/auth.js';

function makeApp(opts: {
  role?: Role; uid?: string; organizationId?: string | null; teamId?: string | null;
  pagePermissions?: AdminPagePermissions;
}) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    // authenticate와 동일하게 역할 기본 권한을 해석해 주입 (테스트에서 override 가능)
    const pagePermissions = opts.pagePermissions
      ?? (opts.role ? resolveRolePermissions(opts.role, null, null) : undefined);
    Object.assign(req, { ...opts, pagePermissions });
    next();
  });
  app.use('/api/clients', router);
  app.use(errorHandler);
  return app;
}

const adminApp = makeApp({ role: 'admin', uid: 'admin-uid', organizationId: 'org1' });
const instructorApp = makeApp({ role: 'instructor', uid: 'inst-uid', organizationId: 'org1' });
const unauthApp = makeApp({ role: 'instructor', uid: 'inst-uid', organizationId: null });

describe('clients routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.$queryRaw).mockResolvedValue([] as never);
  });

  describe('GET /', () => {
    it('organizationId 누락 시 403을 반환한다', async () => {
      const res = await request(unauthApp).get('/api/clients');
      expect(res.status).toBe(403);
    });

    // 페이지 없이 부르면 예전에는 최대 1만 건을 가져와 연락처를 전부 복호화했다(2026-09-25 평가 6번).
    // 화면은 모두 페이지·전용 경로로 옮겼고, 이 경로는 옛 PWA 캐시를 위한 방어선만 남긴다.
    it('페이지 없이 부르면 최대 1000건까지만 가져온다', async () => {
      vi.mocked(prisma.client.findMany).mockResolvedValueOnce([]);
      await request(adminApp).get('/api/clients');
      const arg = vi.mocked(prisma.client.findMany).mock.calls[0]?.[0] as { take: number };
      expect(arg.take).toBe(1000);
    });

    it('페이지 없이 검색하면 50건까지만 가져온다(자동완성은 20건이면 된다)', async () => {
      vi.mocked(prisma.client.findMany).mockResolvedValueOnce([]);
      await request(adminApp).get('/api/clients').query({ search: '김' });
      const arg = vi.mocked(prisma.client.findMany).mock.calls[0]?.[0] as { take: number };
      expect(arg.take).toBe(50);
    });

    // 현장 요청(2026-10): 검색은 메뉴와 상관없이 띄어쓰기를 무시한다.
    it('이름 검색은 띄어쓰기와 상관없이 찾는다 — 공백을 지운 값으로 찾은 id로 좁힌다', async () => {
      vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([{ id: 'c1' }] as never);
      vi.mocked(prisma.client.findMany).mockResolvedValueOnce([]);

      await request(adminApp).get('/api/clients').query({ search: '홍 길동' });

      const raw = vi.mocked(prisma.$queryRaw).mock.calls[0] as unknown[];
      expect(raw).toContain('org1');
      expect(raw).toContain('%홍길동%');
      const arg = vi.mocked(prisma.client.findMany).mock.calls[0]?.[0] as {
        where: { organizationId: string; OR?: unknown };
      };
      expect(arg.where.organizationId).toBe('org1');
      expect(arg.where.OR).toEqual([{ id: { in: ['c1'] } }]);
    });

    it('뒷자리 4자리로 찾으면 연락처 검색 표식으로도 찾아 이름 결과와 합친다', async () => {
      vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([{ id: 'c1' }] as never);
      vi.mocked(prisma.clientProfile.findMany).mockResolvedValueOnce([{ clientId: 'c2' }] as never);
      vi.mocked(prisma.client.findMany).mockResolvedValueOnce([]);

      await request(adminApp).get('/api/clients').query({ search: '5678' });

      const profileArg = vi.mocked(prisma.clientProfile.findMany).mock.calls[0]?.[0] as {
        where: { phoneLast4Hash?: { in: string[] }; client: { organizationId: string } };
      };
      // 다른 기관 이용자는 걸리지 않는다(절대 규칙 1)
      expect(profileArg.where.client.organizationId).toBe('org1');
      expect(profileArg.where.phoneLast4Hash?.in[0]).toMatch(/^[0-9a-f]{64}$/);
      // 원문 번호는 쿼리에 실리지 않는다
      expect(JSON.stringify(profileArg)).not.toContain('5678');
      const arg = vi.mocked(prisma.client.findMany).mock.calls[0]?.[0] as { where: { OR?: unknown } };
      expect(arg.where.OR).toEqual([{ id: { in: ['c1', 'c2'] } }]);
    });

    it('전체 번호는 하이픈이 있든 없든 같은 표식으로 찾는다', async () => {
      vi.mocked(prisma.client.findMany).mockResolvedValue([]);
      await request(adminApp).get('/api/clients').query({ search: '010-1234-5678' });
      await request(adminApp).get('/api/clients').query({ search: '01012345678' });

      const calls = vi.mocked(prisma.clientProfile.findMany).mock.calls.map(
        (c) => (c[0] as { where: { phoneHash?: { in: string[] } } }).where.phoneHash?.in,
      );
      expect(calls[0]).toBeDefined();
      expect(calls[0]).toEqual(calls[1]);
    });

    it('이름 검색어는 연락처 조회를 하지 않는다', async () => {
      vi.mocked(prisma.client.findMany).mockResolvedValueOnce([]);
      await request(adminApp).get('/api/clients').query({ search: '홍길동' });
      expect(prisma.clientProfile.findMany).not.toHaveBeenCalled();
    });

    it('admin은 필터 없이 전체 이용자를 조회한다', async () => {
      vi.mocked(prisma.client.findMany).mockResolvedValueOnce([]);
      
      const res = await request(adminApp).get('/api/clients');
      
      expect(res.status).toBe(200);
      const arg = vi.mocked(prisma.client.findMany).mock.calls[0]?.[0] as {
        where: { organizationId: string; id?: unknown };
      };
      expect(arg.where.organizationId).toBe('org1');
      expect(arg.where.id).toBeUndefined(); // 스코프 필터 미적용
    });

    it('instructor는 담당 사업(명단, 실적)에 포함된 이용자만 조회한다', async () => {
      // 1. scopeCategoriesForRole의 2단 category 검색 모킹
      vi.mocked(prisma.category.findMany).mockResolvedValueOnce([{ id: 'leaf-A', path: '/2026/관/항/leaf-A', fiscalYear: 2026 }] as never);
      vi.mocked(prisma.category.findMany).mockResolvedValueOnce([{ id: 'anc-1', path: '/2026/관', fiscalYear: 2026 }] as never);
      
      // 2. teamScopedClientIds 내부의 performanceRecord, programEnrollment 검색 모킹
      vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([{ clientId: 'client-1' }] as never);
      vi.mocked(prisma.programEnrollment.findMany).mockResolvedValueOnce([{ clientId: 'client-2' }] as never);

      vi.mocked(prisma.client.findMany).mockResolvedValueOnce([]);

      const res = await request(instructorApp).get('/api/clients');

      expect(res.status).toBe(200);
      const arg = vi.mocked(prisma.client.findMany).mock.calls[0]?.[0] as {
        where: { id: { in: string[] } };
      };
      // Set으로 중복 제거된 배열 반환
      expect(arg.where.id.in).toEqual(expect.arrayContaining(['client-1', 'client-2']));
    });

    it('행정동·소득구분·성별·상태 필터를 where에 AND로 누적한다', async () => {
      vi.mocked(prisma.client.findMany).mockResolvedValueOnce([]);
      vi.mocked(prisma.client.count).mockResolvedValueOnce(0);

      const res = await request(adminApp).get(
        '/api/clients?status=active&adminDistrictId=d1&incomeBracketId=i1&gender=female&page=1&limit=20',
      );

      expect(res.status).toBe(200);
      const arg = vi.mocked(prisma.client.findMany).mock.calls[0]?.[0] as {
        where: {
          organizationId: string;
          status?: string;
          profile?: { is: { adminDistrictId?: string; incomeBracketId?: string; gender?: string } };
        };
      };
      expect(arg.where.organizationId).toBe('org1');
      expect(arg.where.status).toBe('active');
      expect(arg.where.profile?.is).toEqual({
        adminDistrictId: 'd1',
        incomeBracketId: 'i1',
        gender: 'female',
      });
    });

    it('필터 하나만 줘도 해당 조건만 적용된다', async () => {
      vi.mocked(prisma.client.findMany).mockResolvedValueOnce([]);

      const res = await request(adminApp).get('/api/clients?adminDistrictId=d1');

      expect(res.status).toBe(200);
      const arg = vi.mocked(prisma.client.findMany).mock.calls[0]?.[0] as {
        where: { status?: string; profile?: { is: Record<string, unknown> } };
      };
      expect(arg.where.status).toBeUndefined();
      expect(arg.where.profile?.is).toEqual({ adminDistrictId: 'd1' });
    });

    it('허용되지 않은 gender 값은 무시한다', async () => {
      vi.mocked(prisma.client.findMany).mockResolvedValueOnce([]);

      const res = await request(adminApp).get('/api/clients?gender=xxx');

      expect(res.status).toBe(200);
      const arg = vi.mocked(prisma.client.findMany).mock.calls[0]?.[0] as {
        where: { profile?: unknown };
      };
      expect(arg.where.profile).toBeUndefined();
    });
  });

  describe('POST /bulk/preview — 행 단위 검증', () => {
    it('상한을 넘긴 행이 있으면 몇 번째 행·어느 칸이 문제인지 알려준다', async () => {
      const res = await request(adminApp)
        .post('/api/clients/bulk/preview')
        .send({ rows: [{ name: '홍길동' }, { name: '김철수', note: '메'.repeat(501) }] });
      expect(res.status).toBe(400);
      expect(res.body.error).toContain('2번째 행');
      expect(res.body.error).toContain('note');
    });

    it('rows가 비어 있으면 400을 반환한다', async () => {
      const res = await request(adminApp).post('/api/clients/bulk/preview').send({ rows: [] });
      expect(res.status).toBe(400);
    });
  });

  describe('POST /bulk-close', () => {
    it('건별로 처리하고 성공·실패를 나눠 돌려준다', async () => {
      // c1은 활성, c2는 이미 종결 → c2만 실패
      vi.mocked(prisma.client.findFirst)
        .mockResolvedValueOnce({ id: 'c1', organizationId: 'org1', status: 'active' } as never)
        .mockResolvedValueOnce({ id: 'c2', organizationId: 'org1', status: 'closed' } as never);
      vi.mocked(prisma.$transaction).mockResolvedValue([null, { id: 'c1', status: 'closed' }] as never);

      const res = await request(adminApp)
        .post('/api/clients/bulk-close')
        .send({ ids: ['c1', 'c2'], closureReason: '이사' });

      expect(res.status).toBe(200);
      expect(res.body.ok).toEqual(['c1']);
      expect(res.body.failed).toHaveLength(1);
      expect(res.body.failed[0].id).toBe('c2');
      expect(res.body.failed[0].error).toContain('이미 종결');
    });

    it('타 기관 이용자가 섞여 있어도 그 건만 실패로 남는다', async () => {
      vi.mocked(prisma.client.findFirst).mockResolvedValueOnce({
        id: 'x1', organizationId: 'other-org', status: 'active',
      } as never);

      const res = await request(adminApp)
        .post('/api/clients/bulk-close')
        .send({ ids: ['x1'], closureReason: '이사' });

      expect(res.status).toBe(200);
      expect(res.body.ok).toEqual([]);
      expect(res.body.failed[0].id).toBe('x1');
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('ids가 비어 있으면 400을 반환한다', async () => {
      const res = await request(adminApp)
        .post('/api/clients/bulk-close')
        .send({ ids: [], closureReason: '이사' });

      expect(res.status).toBe(400);
    });
  });

  describe('POST /bulk-delete', () => {
    it('실적이 있는 이용자는 사유와 함께 실패로 남는다', async () => {
      vi.mocked(prisma.client.findFirst)
        .mockResolvedValueOnce({ id: 'c1', organizationId: 'org1' } as never)
        .mockResolvedValueOnce({ id: 'c2', organizationId: 'org1' } as never);
      // c1: 실적·상담 0건 → 삭제, c2: 실적 2건 → 409
      vi.mocked(prisma.performanceRecord.count)
        .mockResolvedValueOnce(0 as never)
        .mockResolvedValueOnce(2 as never);
      vi.mocked(prisma.counselingRecord.count)
        .mockResolvedValueOnce(0 as never)
        .mockResolvedValueOnce(0 as never);
      vi.mocked(prisma.$transaction).mockResolvedValue([] as never);

      const res = await request(adminApp)
        .post('/api/clients/bulk-delete')
        .send({ ids: ['c1', 'c2'] });

      expect(res.status).toBe(200);
      expect(res.body.ok).toEqual(['c1']);
      expect(res.body.failed[0].id).toBe('c2');
      expect(res.body.failed[0].error).toContain('삭제할 수 없습니다');
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    });

    /**
     * 2026-09-12 보안 감사에서 찾은 것: 이용자 영구 삭제에 감사 로그가 없었다.
     * 덜 위험한 내보내기·일괄 등록·병합은 모두 남기는데 가장 되돌릴 수 없는 행위만
     * 빠져 있었다. 탈취된 관리자 계정이나 내부자가 지웠을 때 무엇이 사라졌는지
     * 되짚을 수단이 없다는 뜻이다.
     */
    it('감사 로그를 남긴다 — 실제로 지워진 건만 센다', async () => {
      vi.mocked(prisma.client.findFirst)
        .mockResolvedValueOnce({ id: 'c1', organizationId: 'org1' } as never)
        .mockResolvedValueOnce({ id: 'c2', organizationId: 'org1' } as never);
      vi.mocked(prisma.performanceRecord.count)
        .mockResolvedValueOnce(0 as never)
        .mockResolvedValueOnce(2 as never);
      vi.mocked(prisma.counselingRecord.count)
        .mockResolvedValueOnce(0 as never)
        .mockResolvedValueOnce(0 as never);
      vi.mocked(prisma.$transaction).mockResolvedValue([] as never);

      await request(adminApp).post('/api/clients/bulk-delete').send({ ids: ['c1', 'c2'] });

      expect(prisma.auditLog.create).toHaveBeenCalledTimes(1);
      const arg = vi.mocked(prisma.auditLog.create).mock.calls[0]?.[0] as {
        data: { action: string; targetCount: number; metadata: Record<string, unknown> };
      };
      expect(arg.data.action).toBe('CLIENT_DELETE');
      expect(arg.data.targetCount).toBe(1); // c2는 실패했으므로 세지 않는다
      expect(arg.data.metadata.deletedIds).toEqual(['c1']);
      // 감사 로그가 두 번째 유출 경로가 되면 안 된다 — id·건수만 남는다(절대 규칙 9).
      expect(JSON.stringify(arg.data.metadata)).not.toMatch(/name|birth|phone|address/i);
    });

    it('admin이 아니면 403이다 (단건 삭제와 같은 규칙)', async () => {
      const res = await request(instructorApp)
        .post('/api/clients/bulk-delete')
        .send({ ids: ['c1'] });

      expect(res.status).toBe(403);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  describe('GET /:id', () => {
    it('타 기관 리소스 접근 시도 시 404를 반환한다', async () => {
      vi.mocked(prisma.client.findFirst).mockResolvedValueOnce({
        id: 'client-1',
        organizationId: 'other-org',
      } as never);

      const res = await request(adminApp).get('/api/clients/client-1');
      expect(res.status).toBe(404);
    });

    it('instructor가 비담당 이용자 접근 시 403을 반환한다', async () => {
      vi.mocked(prisma.client.findFirst).mockResolvedValueOnce({
        id: 'client-1',
        organizationId: 'org1',
      } as never);
      
      vi.mocked(prisma.category.findMany).mockResolvedValueOnce([{ id: 'leaf-A', path: '/2026/관/항/leaf-A', fiscalYear: 2026 }] as never);
      vi.mocked(prisma.category.findMany).mockResolvedValueOnce([{ id: 'anc-1', path: '/2026/관', fiscalYear: 2026 }] as never);
      
      // 연결된 내역이 없음
      vi.mocked(prisma.performanceRecord.findFirst).mockResolvedValueOnce(null);
      vi.mocked(prisma.programEnrollment.findFirst).mockResolvedValueOnce(null);

      const res = await request(instructorApp).get('/api/clients/client-1');
      expect(res.status).toBe(403);
    });
  });

  describe('페이지 권한 서버 집행', () => {
    it('records 권한만 있는 employee는 이용자 조회(GET)는 가능하다 (실적 입력용 검색)', async () => {
      const app = makeApp({
        role: 'employee', uid: 'emp-uid', organizationId: 'org1',
        pagePermissions: { records: 'write' },
      });
      vi.mocked(prisma.client.findMany).mockResolvedValueOnce([]);

      const res = await request(app).get('/api/clients');
      expect(res.status).toBe(200);
    });

    it('clients 권한이 없는 employee는 이용자 등록(POST)이 403이다', async () => {
      const app = makeApp({
        role: 'employee', uid: 'emp-uid', organizationId: 'org1',
        pagePermissions: { records: 'write' },
      });

      const res = await request(app).post('/api/clients').send({ name: '홍길동' });
      expect(res.status).toBe(403);
      expect(prisma.client.create).not.toHaveBeenCalled();
    });

    it('clients read 권한 employee는 조회는 되고 이름 수정(PATCH)은 403이다', async () => {
      const app = makeApp({
        role: 'employee', uid: 'emp-uid', organizationId: 'org1',
        pagePermissions: { clients: 'read' },
      });
      vi.mocked(prisma.client.findMany).mockResolvedValueOnce([]);

      expect((await request(app).get('/api/clients')).status).toBe(200);
      expect((await request(app).patch('/api/clients/client-1').send({ name: '수정' })).status).toBe(403);
    });

    it('clients·records 권한이 모두 없는 employee는 조회도 403이다', async () => {
      const app = makeApp({
        role: 'employee', uid: 'emp-uid', organizationId: 'org1',
        pagePermissions: { dashboard: 'write' },
      });

      const res = await request(app).get('/api/clients');
      expect(res.status).toBe(403);
    });

    // /export는 목록과 달리 연락처·주소·비고를 복호화해 최대 1만 건을 내려준다.
    // records 권한(직원 기본값)으로 통과되던 탓에, 담당 스코프가 없는 employee가
    // 기관 전체 이용자의 PII를 통째로 받아갈 수 있었다.
    it('records 권한만 있는 employee의 이용자 내보내기는 403이다', async () => {
      const app = makeApp({
        role: 'employee', uid: 'emp-uid', organizationId: 'org1',
        pagePermissions: { records: 'write' },
      });

      const res = await request(app).get('/api/clients/export');
      expect(res.status).toBe(403);
      expect(prisma.client.findMany).not.toHaveBeenCalled();
    });

    it('clients read 권한이 있으면 내보내기가 허용된다', async () => {
      const app = makeApp({
        role: 'employee', uid: 'emp-uid', organizationId: 'org1',
        pagePermissions: { clients: 'read' },
      });
      vi.mocked(prisma.client.findMany).mockResolvedValueOnce([]);

      const res = await request(app).get('/api/clients/export');
      expect(res.status).toBe(200);
    });
  });

  describe('GET / 쿼리 검증', () => {
    it('limit이 상한(1000)을 넘으면 1000으로 깎아 조회한다', async () => {
      vi.mocked(prisma.client.findMany).mockResolvedValueOnce([]);
      vi.mocked(prisma.client.count).mockResolvedValueOnce(0);

      const res = await request(adminApp).get('/api/clients?page=1&limit=99999');

      expect(res.status).toBe(200);
      expect(vi.mocked(prisma.client.findMany).mock.calls[0]?.[0]).toMatchObject({ take: 1000 });
      expect(res.body.limit).toBe(1000);
    });

    it('숫자가 아닌 page·limit은 400', async () => {
      const res = await request(adminApp).get('/api/clients?page=abc&limit=xyz');

      expect(res.status).toBe(400);
      expect(prisma.client.findMany).not.toHaveBeenCalled();
    });

    it('알 수 없는 status 값은 400', async () => {
      const res = await request(adminApp).get('/api/clients?status=deleted');

      expect(res.status).toBe(400);
    });

    it('유효한 필터는 그대로 전달된다', async () => {
      vi.mocked(prisma.client.findMany).mockResolvedValueOnce([]);

      const res = await request(adminApp)
        .get('/api/clients?status=active&gender=female&adminDistrictId=d1&incomeBracketId=i1');

      expect(res.status).toBe(200);
      const where = vi.mocked(prisma.client.findMany).mock.calls[0]?.[0]?.where as Record<string, unknown>;
      expect(where).toMatchObject({ status: 'active' });
      expect(where.profile).toMatchObject({ is: { adminDistrictId: 'd1', incomeBracketId: 'i1', gender: 'female' } });
    });
  });

  describe('POST /', () => {
    it('Zod 검증 실패 시 400을 반환한다', async () => {
      const res = await request(adminApp).post('/api/clients').send({
        // name 누락
        clientNumber: 'C-01',
      });
      expect(res.status).toBe(400);
    });

    it('Prisma P2002 발생 시 409를 반환한다', async () => {
      const p2002Error = new Error('P2002');
      (p2002Error as never).code = 'P2002';
      vi.mocked(prisma.client.create).mockRejectedValueOnce(p2002Error);

      const res = await request(adminApp).post('/api/clients').send({
        name: '홍길동',
      });
      expect(res.status).toBe(409);
      expect(res.body.error).toMatch(/같은 이용자 번호가 이미 있습니다/);
    });

    it('정상 등록 시 201을 반환한다', async () => {
      vi.mocked(prisma.client.create).mockResolvedValueOnce({ id: 'new-id', name: '홍길동' } as never);

      const res = await request(adminApp).post('/api/clients').send({
        name: '홍길동',
      });
      expect(res.status).toBe(201);
      expect(res.body.id).toBe('new-id');
    });
  });

  describe('DELETE /:id', () => {
    it('instructor는 삭제할 수 없다', async () => {
      const res = await request(instructorApp).delete('/api/clients/client-1');
      expect(res.status).toBe(403); // requireAdmin 미들웨어
    });

    it('실적 또는 상담 기록이 있으면 삭제할 수 없다', async () => {
      vi.mocked(prisma.client.findFirst).mockResolvedValueOnce({
        id: 'client-1',
        organizationId: 'org1',
      } as never);
      vi.mocked(prisma.performanceRecord.count).mockResolvedValueOnce(1);
      vi.mocked(prisma.counselingRecord.count).mockResolvedValueOnce(0);

      const res = await request(adminApp).delete('/api/clients/client-1');
      expect(res.status).toBe(409);
      expect(res.body.error).toMatch(/실적 또는 상담 기록이 있어 삭제할 수 없습니다/);
    });

    it('정상 삭제는 감사 로그를 남긴다', async () => {
      vi.mocked(prisma.client.findFirst).mockResolvedValueOnce({
        id: 'client-1',
        organizationId: 'org1',
      } as never);
      vi.mocked(prisma.performanceRecord.count).mockResolvedValueOnce(0);
      vi.mocked(prisma.counselingRecord.count).mockResolvedValueOnce(0);
      vi.mocked(prisma.$transaction).mockResolvedValue([] as never);

      await request(adminApp).delete('/api/clients/client-1');

      expect(prisma.auditLog.create).toHaveBeenCalledTimes(1);
      const arg = vi.mocked(prisma.auditLog.create).mock.calls[0]?.[0] as {
        data: { action: string; targetId: string; targetCount: number };
      };
      expect(arg.data.action).toBe('CLIENT_DELETE');
      expect(arg.data.targetId).toBe('client-1');
      expect(arg.data.targetCount).toBe(1);
    });

    it('정상 삭제된다', async () => {
      vi.mocked(prisma.client.findFirst).mockResolvedValueOnce({
        id: 'client-1',
        organizationId: 'org1',
      } as never);
      vi.mocked(prisma.performanceRecord.count).mockResolvedValueOnce(0);
      vi.mocked(prisma.counselingRecord.count).mockResolvedValueOnce(0);
      vi.mocked(prisma.client.delete).mockResolvedValueOnce({} as never);

      const res = await request(adminApp).delete('/api/clients/client-1');
      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);
    });

    it('실적이 모두 soft delete된 이용자는 남은 실적 행까지 함께 지우고 삭제한다', async () => {
      // soft delete 확장이 count에 deletedAt: null을 주입하므로 활성 실적은 0건으로 조회된다.
      // 그러나 행 자체는 남아 복합 FK(onDelete: NoAction)가 client.delete를 막아 500이 났다.
      vi.mocked(prisma.client.findFirst).mockResolvedValueOnce({
        id: 'client-1',
        organizationId: 'org1',
      } as never);
      vi.mocked(prisma.performanceRecord.count).mockResolvedValueOnce(0);
      vi.mocked(prisma.counselingRecord.count).mockResolvedValueOnce(0);
      vi.mocked(prisma.$transaction).mockResolvedValueOnce([{ count: 2 }, {}]);

      const res = await request(adminApp).delete('/api/clients/client-1');

      expect(res.status).toBe(200);
      // 실적 정리와 이용자 삭제는 한 트랜잭션이어야 한다(중간 실패 시 tombstone만 사라지는 것 방지)
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      // 삭제분 정리도 기관 스코프로 (organizationId 격리)
      expect(prisma.performanceRecord.deleteMany).toHaveBeenCalledWith({
        where: { organizationId: 'org1', clientId: 'client-1' },
      });
    });
  });

  describe('POST /:id/close', () => {
    it('이미 종결된 경우 409를 반환한다', async () => {
      vi.mocked(prisma.client.findFirst).mockResolvedValueOnce({
        id: 'client-1',
        organizationId: 'org1',
        status: 'closed',
      } as never);

      const res = await request(adminApp).post('/api/clients/client-1/close').send({ closureReason: '테스트 종결' });
      expect(res.status).toBe(409);
    });

    it('정상 종결 시 $transaction을 수행한다', async () => {
      vi.mocked(prisma.client.findFirst).mockResolvedValueOnce({
        id: 'client-1',
        organizationId: 'org1',
        status: 'active',
      } as never);
      
      vi.mocked(prisma.$transaction).mockResolvedValueOnce([{}, { status: 'closed' }]);

      const res = await request(adminApp).post('/api/clients/client-1/close').send({ closureReason: '테스트 종결' });
      expect(res.status).toBe(200);
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    });
  });
  // ── 생년월일 없음 필터 ───────────────────────────────────────
  // 생년월일이 빈 이용자를 찾을 방법이 없었다. 연령대 필터는 생년월일 **범위** 조건이라
  // 값이 없는 사람은 구조적으로 빠진다. 나이 칸은 하나여야 하므로("40대"이면서
  // "생년월일 없음"일 수는 없다) 같은 ageBand 파라미터에 'none'을 받는다.
  describe('GET / — ageBand=none (생년월일 없음)', () => {
    /** findMany에 실제로 넘어간 where를 꺼낸다. */
    function whereOf(): Record<string, unknown> {
      const arg = vi.mocked(prisma.client.findMany).mock.calls[0]?.[0] as { where: Record<string, unknown> };
      return arg.where;
    }

    it('생년월일이 null인 이용자를 찾는다 — 프로필 행이 아예 없는 경우까지', async () => {
      vi.mocked(prisma.client.findMany).mockResolvedValueOnce([]);

      const res = await request(adminApp).get('/api/clients?ageBand=none');

      expect(res.status).toBe(200);
      const where = whereOf();
      expect(where.organizationId).toBe('org1');
      expect(where.AND).toEqual([
        { OR: [{ profile: { is: null } }, { profile: { birthDate: null } }] },
      ]);
      // 범위 조건이 함께 걸리면 아무도 안 걸린다(생년월일이 없으니 범위에도 안 든다).
      expect(where.profile).toBeUndefined();
    });

    it('검색어와 함께 써도 서로 지우지 않는다 — 검색은 OR, 이 필터는 AND를 쓴다', async () => {
      vi.mocked(prisma.client.findMany).mockResolvedValueOnce([]);

      const res = await request(adminApp).get('/api/clients?ageBand=none&search=홍길동');

      expect(res.status).toBe(200);
      const where = whereOf();
      expect(where.AND).toBeDefined();
      expect(where.OR).toBeDefined(); // 이름·이용자번호 검색
    });

    it('다른 항목 필터와 AND로 누적된다', async () => {
      vi.mocked(prisma.client.findMany).mockResolvedValueOnce([]);

      await request(adminApp).get('/api/clients?ageBand=none&gender=male');

      const where = whereOf();
      expect(where.profile).toEqual({ is: { gender: 'male' } });
      expect(where.AND).toBeDefined();
    });

    it('연령대를 고른 경우는 예전대로 범위 조건이다', async () => {
      vi.mocked(prisma.client.findMany).mockResolvedValueOnce([]);

      await request(adminApp).get('/api/clients?ageBand=40-49');

      const where = whereOf();
      expect(where.AND).toBeUndefined();
      const profile = where.profile as { is: { birthDate: { lte: Date; gt?: Date } } };
      expect(profile.is.birthDate.lte).toBeInstanceOf(Date);
    });

    it('알 수 없는 값은 예전 계약대로 조용히 무시한다', async () => {
      vi.mocked(prisma.client.findMany).mockResolvedValueOnce([]);

      const res = await request(adminApp).get('/api/clients?ageBand=엉뚱한값');

      expect(res.status).toBe(200);
      const where = whereOf();
      expect(where.AND).toBeUndefined();
      expect(where.profile).toBeUndefined();
    });
  });

  // ── 생년월일 형식 ────────────────────────────────────────────
  // 2026-09-09 운영 Sentry(PERFORMANCE-MANAGEMENT-API-9 / -A): 정규식이 모양만 봐서
  // "0000-00-00"이 통과했고, new Date()가 만든 Invalid Date를 Prisma가 던져 500이 됐다.
  // 사용자 입력이 만드는 값이니 라우트 경계에서 400으로 끊어야 한다.
  describe('생년월일 — 달력에 없는 날짜는 400으로 끊는다', () => {
    it('POST /check-duplicate — DB를 조회하지 않고 400', async () => {
      const res = await request(adminApp)
        .post('/api/clients/check-duplicate')
        .send({ name: '홍길동', birthDate: '0000-00-00' });

      expect(res.status).toBe(400);
      expect(prisma.client.findMany).not.toHaveBeenCalled();
    });

    it('PATCH /:id/profile — upsert까지 가지 않고 400', async () => {
      const res = await request(adminApp)
        .patch('/api/clients/client-1/profile')
        .send({ birthDate: '1999-99-99' });

      expect(res.status).toBe(400);
      expect(prisma.clientProfile.upsert).not.toHaveBeenCalled();
    });

    it('제대로 된 생년월일은 그대로 통과한다', async () => {
      vi.mocked(prisma.client.findMany).mockResolvedValueOnce([]);

      const res = await request(adminApp)
        .post('/api/clients/check-duplicate')
        .send({ name: '홍길동', birthDate: '1962-09-21' });

      expect(res.status).toBe(200);
      expect(prisma.client.findMany).toHaveBeenCalledTimes(1);
    });

    it('생년월일 없이 보내는 중복 확인은 계약대로 빈 결과다', async () => {
      const res = await request(adminApp)
        .post('/api/clients/check-duplicate')
        .send({ name: '홍길동' });

      expect(res.status).toBe(200);
      expect(res.body.duplicates).toEqual([]);
    });
  });
});

// 2026-09-18: 중복 정리 화면이 늘 "이름·생년월일이 같은 이용자가 없습니다"를 띄웠다.
// 원인은 탐지 규칙이 아니라 **라우트 순서**였다 — `GET /:id`가 먼저 정의돼 있어
// `/clients/duplicates` 요청이 id="duplicates"인 이용자 조회로 들어가 404가 났다.
// 화면 우상단에 뜬 "이용자를 찾을 수 없습니다"가 그 404였다.
describe('GET /duplicates — 리터럴 경로가 /:id 에 먹히지 않는다', () => {
  it('중복 묶음을 200으로 돌려준다', async () => {
    vi.mocked(prisma.client.findMany).mockResolvedValue([] as never);

    const res = await request(adminApp).get('/api/clients/duplicates');

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('groups');
  });

  it('이용자 단건 조회(findFirst)로 새어 들어가지 않는다', async () => {
    vi.mocked(prisma.client.findMany).mockResolvedValue([] as never);

    await request(adminApp).get('/api/clients/duplicates');

    // /:id 핸들러가 잡았다면 findUnique(또는 findFirst)로 'duplicates'를 찾았을 것이다.
    expect(vi.mocked(prisma.client.findFirst)).not.toHaveBeenCalled();
    expect(vi.mocked(prisma.client.findUnique)).not.toHaveBeenCalled();
  });

  it('관리자만 볼 수 있다 — 기관 전체 이용자번호·연락처가 함께 나간다', async () => {
    const res = await request(instructorApp).get('/api/clients/duplicates');

    expect(res.status).toBe(403);
  });
});

// 명단 일괄 등록은 붙여넣은 이름·번호를 기관 활성 이용자 전체와 맞춰야 한다.
// 공용 목록은 연락처를 복호화하므로, 맞추는 데 필요한 칸만 담은 전용 경로를 둔다.
describe('GET /api/clients/roster-lite — 명단 맞춤용 가벼운 목록', () => {
  beforeEach(() => vi.clearAllMocks());

  it('연락처 없이 이름·번호·생년월일만 담고 기관으로 묶는다', async () => {
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([
      { id: 'c1', name: '홍길동', clientNumber: 'C-1', profile: { birthDate: new Date('1950-01-02') } },
    ] as never);
    vi.mocked(prisma.client.count).mockResolvedValueOnce(1 as never);

    const res = await request(adminApp).get('/api/clients/roster-lite').query({ status: 'active' });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 1, truncated: false });
    expect(res.body.clients[0]).toMatchObject({ id: 'c1', name: '홍길동', clientNumber: 'C-1' });
    const arg = vi.mocked(prisma.client.findMany).mock.calls[0]?.[0] as {
      where: { organizationId: string; status?: string };
      select: Record<string, unknown>;
      take: number;
    };
    expect(arg.where).toMatchObject({ organizationId: 'org1', status: 'active' });
    expect(JSON.stringify(arg.select)).not.toContain('phone');
    expect(JSON.stringify(arg.select)).not.toContain('address');
    expect(arg.take).toBe(5000);
  });

  it('기관의 "검색 결과 표시 항목"을 보여줄 수 있게 성별·행정동도 담는다 (복호화가 필요 없는 칸만)', async () => {
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([] as never);
    vi.mocked(prisma.client.count).mockResolvedValueOnce(0 as never);

    await request(adminApp).get('/api/clients/roster-lite');

    const arg = vi.mocked(prisma.client.findMany).mock.calls[0]?.[0] as { select: Record<string, unknown> };
    expect(arg.select).toMatchObject({
      profile: { select: { birthDate: true, gender: true, adminDistrict: { select: { name: true } } } },
    });
  });

  it('상한을 넘으면 truncated 로 알려 화면이 "없음"으로 오판하지 않게 한다', async () => {
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([] as never);
    vi.mocked(prisma.client.count).mockResolvedValueOnce(5001 as never);

    const res = await request(adminApp).get('/api/clients/roster-lite');

    expect(res.body).toMatchObject({ total: 5001, truncated: true });
  });

  it('/:id 핸들러가 가로채지 않는다', async () => {
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([] as never);
    vi.mocked(prisma.client.count).mockResolvedValueOnce(0 as never);

    await request(adminApp).get('/api/clients/roster-lite');

    expect(vi.mocked(prisma.client.findFirst)).not.toHaveBeenCalled();
  });

  it('instructor 는 담당 범위 이용자만 받는다', async () => {
    vi.mocked(prisma.category.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.programEnrollment.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([] as never);
    vi.mocked(prisma.client.count).mockResolvedValueOnce(0 as never);

    await request(instructorApp).get('/api/clients/roster-lite');

    const arg = vi.mocked(prisma.client.findMany).mock.calls[0]?.[0] as { where: { id?: unknown } };
    expect(arg.where.id).toBeDefined();
  });
});
