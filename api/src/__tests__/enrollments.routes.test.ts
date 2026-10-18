import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    category: { findFirst: vi.fn() },
    client: { findMany: vi.fn() },
    programEnrollment: { findMany: vi.fn(), findFirst: vi.fn(), createMany: vi.fn(), delete: vi.fn() },
  },
}));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));

import router from '../routes/enrollments.js';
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
    // authenticate와 동일하게 역할 기본 권한을 해석해 주입 (테스트에서 override 가능)
    const pagePermissions = opts.pagePermissions ?? resolveRolePermissions(opts.role, null, null);
    Object.assign(req, { ...opts, pagePermissions });
    next();
  });
  app.use('/api/enrollments', router);
  app.use(errorHandler);
  return app;
}

const adminApp = makeApp({ role: 'admin', uid: 'admin-uid', organizationId: 'org1' });
const instructorApp = makeApp({ role: 'instructor', uid: 'inst-uid', organizationId: 'org1' });

const leafCategory = {
  id: 'cat-leaf',
  organizationId: 'org1',
  isLeaf: true,
  assignedUserIds: [] as string[],
};

beforeEach(() => {
  vi.mocked(prisma.category.findFirst).mockReset();
  vi.mocked(prisma.client.findMany).mockReset();
  vi.mocked(prisma.programEnrollment.findMany).mockReset().mockResolvedValue([] as never);
  vi.mocked(prisma.programEnrollment.findFirst).mockReset();
  vi.mocked(prisma.programEnrollment.createMany).mockReset();
  vi.mocked(prisma.programEnrollment.delete).mockReset();
});

describe('GET /api/enrollments — 명단 조회', () => {
  it('organizationId 없으면 403', async () => {
    const app = makeApp({ role: 'admin', uid: 'x', organizationId: null });
    const res = await request(app).get('/api/enrollments').query({ categoryId: 'cat' });
    expect(res.status).toBe(403);
  });

  it('categoryId 쿼리 누락 시 400', async () => {
    const res = await request(adminApp).get('/api/enrollments');
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('categoryId');
  });

  it('타 기관 카테고리 조회 시도 → 404', async () => {
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({
      ...leafCategory,
      organizationId: 'org-OTHER',
    } as never);

    const res = await request(adminApp).get('/api/enrollments').query({ categoryId: leafCategory.id });
    expect(res.status).toBe(404);
  });

  it('leaf 아닌 카테고리 → 400', async () => {
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({
      ...leafCategory,
      isLeaf: false,
    } as never);

    const res = await request(adminApp).get('/api/enrollments').query({ categoryId: leafCategory.id });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('leaf');
  });

  it('instructor 비담당 카테고리 조회 시도 → 403', async () => {
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({
      ...leafCategory,
      assignedUserIds: ['other-uid'],
    } as never);

    const res = await request(instructorApp).get('/api/enrollments').query({ categoryId: leafCategory.id });
    expect(res.status).toBe(403);
  });

  it('정상 조회 — 200', async () => {
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(leafCategory as never);

    const res = await request(adminApp).get('/api/enrollments').query({ categoryId: leafCategory.id });

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });
});

describe('POST /api/enrollments — 명단 등록', () => {
  describe('입력 검증', () => {
    it('organizationId 없으면 403', async () => {
      const app = makeApp({ role: 'admin', uid: 'x', organizationId: null });
      const res = await request(app).post('/api/enrollments').send({ categoryId: 'cat', clientIds: ['c1'] });
      expect(res.status).toBe(403);
    });

    it('clientIds가 빈 배열이면 Zod 거부 (min 1)', async () => {
      const res = await request(adminApp)
        .post('/api/enrollments')
        .send({ categoryId: 'cat', clientIds: [] });
      expect(res.status).toBe(400);
    });

    it('clientIds가 500개를 초과하면 Zod 거부 (max 500)', async () => {
      const ids = Array.from({ length: 501 }, (_, i) => `c${i}`);
      const res = await request(adminApp)
        .post('/api/enrollments')
        .send({ categoryId: 'cat', clientIds: ids });
      expect(res.status).toBe(400);
    });

    it('note가 200자를 초과하면 Zod 거부', async () => {
      const res = await request(adminApp)
        .post('/api/enrollments')
        .send({ categoryId: 'cat', clientIds: ['c1'], note: 'x'.repeat(201) });
      expect(res.status).toBe(400);
    });
  });

  describe('카테고리 검증', () => {
    it('카테고리 없음 → 404', async () => {
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(null);

      const res = await request(adminApp)
        .post('/api/enrollments')
        .send({ categoryId: 'missing', clientIds: ['c1'] });

      expect(res.status).toBe(404);
    });

    it('instructor 비담당 카테고리 → 403', async () => {
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({
        ...leafCategory,
        assignedUserIds: ['other-uid'],
      } as never);

      const res = await request(instructorApp)
        .post('/api/enrollments')
        .send({ categoryId: leafCategory.id, clientIds: ['c1'] });

      expect(res.status).toBe(403);
    });
  });

  describe('이용자 조직 격리', () => {
    it('타 기관 이용자 ID는 자동으로 걸러진다 (added 카운트에서 제외)', async () => {
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(leafCategory as never);
      // c1만 같은 기관 소속, c2/c3는 다른 기관이라 findMany 결과에 없음
      vi.mocked(prisma.client.findMany).mockResolvedValueOnce([{ id: 'c1' }] as never);
      vi.mocked(prisma.programEnrollment.createMany).mockResolvedValueOnce({ count: 1 } as never);

      const res = await request(adminApp)
        .post('/api/enrollments')
        .send({ categoryId: leafCategory.id, clientIds: ['c1', 'c2', 'c3'] });

      expect(res.status).toBe(201);
      expect(res.body).toEqual({ added: 1, requested: 3 });

      // createMany에 전달된 records는 같은 기관 이용자(c1)만
      const createArg = vi.mocked(prisma.programEnrollment.createMany).mock.calls[0]?.[0] as {
        data: Array<{ clientId: string; organizationId: string }>;
        skipDuplicates: boolean;
      };
      expect(createArg.data).toHaveLength(1);
      expect(createArg.data[0].clientId).toBe('c1');
      expect(createArg.data[0].organizationId).toBe('org1');
      expect(createArg.skipDuplicates).toBe(true);

      // client.findMany는 organizationId 격리 조건과 함께 호출됨
      const findManyArg = vi.mocked(prisma.client.findMany).mock.calls[0]?.[0] as {
        where: { organizationId: string };
      };
      expect(findManyArg.where.organizationId).toBe('org1');
    });

    it('중복 등록은 skipDuplicates로 무시 — added < requested 가능', async () => {
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(leafCategory as never);
      vi.mocked(prisma.client.findMany).mockResolvedValueOnce([
        { id: 'c1' },
        { id: 'c2' },
      ] as never);
      // 둘 다 같은 기관인데 c1은 이미 등록되어 있어 skip
      vi.mocked(prisma.programEnrollment.createMany).mockResolvedValueOnce({ count: 1 } as never);

      const res = await request(adminApp)
        .post('/api/enrollments')
        .send({ categoryId: leafCategory.id, clientIds: ['c1', 'c2'] });

      expect(res.status).toBe(201);
      expect(res.body.added).toBe(1);
      expect(res.body.requested).toBe(2);
    });
  });
});

describe('DELETE /api/enrollments/:id — 명단 제거', () => {
  it('organizationId 없으면 403', async () => {
    const app = makeApp({ role: 'admin', uid: 'x', organizationId: null });
    const res = await request(app).delete('/api/enrollments/e1');
    expect(res.status).toBe(403);
  });

  it('미존재 enrollment → 404', async () => {
    vi.mocked(prisma.programEnrollment.findFirst).mockResolvedValueOnce(null);

    const res = await request(adminApp).delete('/api/enrollments/missing');

    expect(res.status).toBe(404);
    expect(vi.mocked(prisma.programEnrollment.delete)).not.toHaveBeenCalled();
  });

  it('타 기관 enrollment 삭제 시도 → 404 + delete 미호출 (조직 격리)', async () => {
    vi.mocked(prisma.programEnrollment.findFirst).mockResolvedValueOnce({
      id: 'e1',
      organizationId: 'org-OTHER',
    } as never);

    const res = await request(adminApp).delete('/api/enrollments/e1');

    expect(res.status).toBe(404);
    expect(vi.mocked(prisma.programEnrollment.delete)).not.toHaveBeenCalled();
  });

  it('정상 제거 → 204', async () => {
    vi.mocked(prisma.programEnrollment.findFirst).mockResolvedValueOnce({
      id: 'e1',
      organizationId: 'org1',
    } as never);
    vi.mocked(prisma.programEnrollment.delete).mockResolvedValueOnce({ id: 'e1' } as never);

    const res = await request(adminApp).delete('/api/enrollments/e1');

    expect(res.status).toBe(204);
    expect(vi.mocked(prisma.programEnrollment.delete)).toHaveBeenCalledWith({ where: { id: 'e1', organizationId: 'org1' } });
  });
});

describe('페이지 권한 서버 집행', () => {
  it('enrollments 권한이 없는 employee는 명단 등록(POST)이 403이다', async () => {
    const app = makeApp({ role: 'employee', uid: 'emp-uid', organizationId: 'org1' });

    const res = await request(app).post('/api/enrollments').send({
      categoryId: 'cat-leaf',
      clientIds: ['c1'],
    });

    expect(res.status).toBe(403);
    expect(prisma.programEnrollment.createMany).not.toHaveBeenCalled();
  });

  it('enrollments 권한이 없는 employee도 명단 조회(GET)는 가능하다 (출석 입력 공유)', async () => {
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(leafCategory as never);
    const app = makeApp({ role: 'employee', uid: 'emp-uid', organizationId: 'org1' });

    const res = await request(app).get('/api/enrollments').query({ categoryId: leafCategory.id });
    expect(res.status).toBe(200);
  });

  // 명단 응답에는 이용자 이름·생년월일·연락처가 담긴다. 예전에는 조회에 게이트가 없어
  // 대시보드만 가진 영양사도 아무 사업 명단을 받을 수 있었다(2026-10-17 권한 감사).
  it('명단·실적 화면 권한이 모두 없는 nutritionist(기본값)는 명단 조회가 403이고 DB를 읽지 않는다', async () => {
    const app = makeApp({ role: 'nutritionist', uid: 'nut-uid', organizationId: 'org1' });

    const res = await request(app).get('/api/enrollments').query({ categoryId: leafCategory.id });

    expect(res.status).toBe(403);
    expect(prisma.category.findFirst).not.toHaveBeenCalled();
    expect(prisma.programEnrollment.findMany).not.toHaveBeenCalled();
  });

  it.each([
    ['enrollments', { dashboard: 'write', enrollments: 'read' }],
    ['records', { dashboard: 'write', records: 'read' }],
  ] as const)('%s 읽기 권한을 받은 nutritionist 는 명단을 조회한다', async (_page, pagePermissions) => {
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(leafCategory as never);
    const app = makeApp({ role: 'nutritionist', uid: 'nut-uid', organizationId: 'org1', pagePermissions });

    const res = await request(app).get('/api/enrollments').query({ categoryId: leafCategory.id });

    expect(res.status).toBe(200);
  });

  it('instructor는 기본 권한으로 명단 등록이 가능하다 (역호환)', async () => {
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(leafCategory as never);
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([{ id: 'c1' }] as never);
    vi.mocked(prisma.programEnrollment.createMany).mockResolvedValueOnce({ count: 1 } as never);

    const res = await request(instructorApp).post('/api/enrollments').send({
      categoryId: 'cat-leaf',
      clientIds: ['c1'],
    });

    expect(res.status).toBe(201);
  });
});
