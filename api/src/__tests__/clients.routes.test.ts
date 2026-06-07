import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    client: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn(), findMany: vi.fn(), count: vi.fn() },
    organization: { findUnique: vi.fn() },
    category: { findMany: vi.fn() },
    performanceRecord: { findMany: vi.fn(), findFirst: vi.fn() },
    programEnrollment: { findMany: vi.fn(), findFirst: vi.fn() },
  },
}));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));
// 이용자번호 자동 생성은 별도 단위 — 여기서는 호출 여부만 검증하기 위해 mock.
vi.mock('../lib/clientNumber.js', () => ({
  generateClientNumber: vi.fn().mockResolvedValue('AUTO-0001'),
}));

import router from '../routes/clients.js';
import { prisma } from '../lib/prisma.js';
import { generateClientNumber } from '../lib/clientNumber.js';
import { errorHandler } from '../middleware/errorHandler.js';
import type { Role } from '../middleware/auth.js';

function makeApp(opts: { role: Role; uid: string; organizationId: string | null; teamId?: string | null }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, opts);
    next();
  });
  app.use('/api/clients', router);
  app.use(errorHandler);
  return app;
}

const adminApp = makeApp({ role: 'admin', uid: 'admin-uid', organizationId: 'org1' });
const employeeApp = makeApp({ role: 'employee', uid: 'emp-uid', organizationId: 'org1' });
const teamLeaderApp = makeApp({ role: 'teamLeader', uid: 'tl-uid', organizationId: 'org1', teamId: 'team-1' });

beforeEach(() => {
  vi.mocked(prisma.client.findUnique).mockReset();
  vi.mocked(prisma.client.create).mockReset();
  vi.mocked(prisma.client.update).mockReset();
  vi.mocked(prisma.client.findMany).mockReset();
  vi.mocked(prisma.client.count).mockReset();
  vi.mocked(prisma.organization.findUnique).mockReset();
  vi.mocked(prisma.category.findMany).mockReset();
  vi.mocked(prisma.performanceRecord.findMany).mockReset();
  vi.mocked(prisma.performanceRecord.findFirst).mockReset();
  vi.mocked(prisma.programEnrollment.findMany).mockReset();
  vi.mocked(prisma.programEnrollment.findFirst).mockReset();
  vi.mocked(generateClientNumber).mockReset().mockResolvedValue('AUTO-0001');
});

describe('POST /api/clients — 이용자 생성', () => {
  describe('인증/조직 격리', () => {
    it('organizationId 없으면 403', async () => {
      const app = makeApp({ role: 'admin', uid: 'x', organizationId: null });
      const res = await request(app).post('/api/clients').send({ name: '홍길동' });
      expect(res.status).toBe(403);
    });

    it('생성 시 본인 organizationId로 채워진다', async () => {
      vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce({ clientNumberPolicy: 'AUTO' } as never);
      vi.mocked(prisma.client.create).mockResolvedValueOnce({ id: 'c1' } as never);

      await request(employeeApp).post('/api/clients').send({ name: '홍길동' });

      const arg = vi.mocked(prisma.client.create).mock.calls[0]?.[0] as {
        data: { organizationId: string };
      };
      expect(arg.data.organizationId).toBe('org1');
    });
  });

  describe('입력 검증 (Zod)', () => {
    it('name이 비어있으면 400', async () => {
      const res = await request(adminApp).post('/api/clients').send({ name: '' });
      expect(res.status).toBe(400);
    });

    it('name이 50자를 초과하면 400', async () => {
      const res = await request(adminApp)
        .post('/api/clients')
        .send({ name: 'x'.repeat(51) });
      expect(res.status).toBe(400);
    });

    it('clientNumber가 20자를 초과하면 400', async () => {
      const res = await request(adminApp)
        .post('/api/clients')
        .send({ name: '홍길동', clientNumber: 'x'.repeat(21) });
      expect(res.status).toBe(400);
    });
  });

  describe('이용자번호 정책별 동작', () => {
    it('AUTO: 입력값을 무시하고 generateClientNumber로 채운다', async () => {
      vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce({ clientNumberPolicy: 'AUTO' } as never);
      vi.mocked(prisma.client.create).mockResolvedValueOnce({ id: 'c1' } as never);

      await request(adminApp).post('/api/clients').send({ name: '홍길동', clientNumber: 'USER-X' });

      const arg = vi.mocked(prisma.client.create).mock.calls[0]?.[0] as {
        data: { clientNumber: string };
      };
      expect(arg.data.clientNumber).toBe('AUTO-0001');
      expect(vi.mocked(generateClientNumber)).toHaveBeenCalledWith('org1');
    });

    it('HIDDEN: AUTO와 동일하게 자동 채움', async () => {
      vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce({ clientNumberPolicy: 'HIDDEN' } as never);
      vi.mocked(prisma.client.create).mockResolvedValueOnce({ id: 'c1' } as never);

      await request(adminApp).post('/api/clients').send({ name: '홍길동' });

      expect(vi.mocked(generateClientNumber)).toHaveBeenCalled();
    });

    it('MANUAL: clientNumber 누락 시 400', async () => {
      vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce({ clientNumberPolicy: 'MANUAL' } as never);

      const res = await request(adminApp).post('/api/clients').send({ name: '홍길동' });

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('이용자번호');
    });

    it('MANUAL: clientNumber 있으면 그 값으로 생성', async () => {
      vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce({ clientNumberPolicy: 'MANUAL' } as never);
      vi.mocked(prisma.client.create).mockResolvedValueOnce({ id: 'c1' } as never);

      await request(adminApp).post('/api/clients').send({ name: '홍길동', clientNumber: 'USER-42' });

      const arg = vi.mocked(prisma.client.create).mock.calls[0]?.[0] as {
        data: { clientNumber: string };
      };
      expect(arg.data.clientNumber).toBe('USER-42');
      // 수동 모드에서는 자동 생성 호출 안 함
      expect(vi.mocked(generateClientNumber)).not.toHaveBeenCalled();
    });

    it('HYBRID: 입력값이 있으면 사용, 없으면 자동', async () => {
      // case 1: 입력값 있음
      vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce({ clientNumberPolicy: 'HYBRID' } as never);
      vi.mocked(prisma.client.create).mockResolvedValueOnce({ id: 'c1' } as never);
      await request(adminApp).post('/api/clients').send({ name: 'A', clientNumber: 'MANUAL-1' });

      let arg = vi.mocked(prisma.client.create).mock.calls[0]?.[0] as { data: { clientNumber: string } };
      expect(arg.data.clientNumber).toBe('MANUAL-1');

      // case 2: 입력값 없음 → 자동
      vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce({ clientNumberPolicy: 'HYBRID' } as never);
      vi.mocked(prisma.client.create).mockResolvedValueOnce({ id: 'c2' } as never);
      await request(adminApp).post('/api/clients').send({ name: 'B' });

      arg = vi.mocked(prisma.client.create).mock.calls[1]?.[0] as { data: { clientNumber: string } };
      expect(arg.data.clientNumber).toBe('AUTO-0001');
    });
  });

  describe('중복 처리', () => {
    it('Prisma P2002 (clientNumber 중복) → 409 + 한국어 메시지', async () => {
      vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce({ clientNumberPolicy: 'MANUAL' } as never);
      vi.mocked(prisma.client.create).mockRejectedValueOnce({ code: 'P2002' });

      const res = await request(adminApp)
        .post('/api/clients')
        .send({ name: '홍길동', clientNumber: 'DUP-1' });

      expect(res.status).toBe(409);
      expect(res.body.error).toContain('이용자 번호');
    });
  });
});

describe('GET /api/clients — 팀장 담당 사업 스코프', () => {
  it('admin은 스코프 필터 없이 전체 조회 (where.id 미적용)', async () => {
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([] as never);

    await request(adminApp).get('/api/clients');

    const arg = vi.mocked(prisma.client.findMany).mock.calls[0]?.[0] as { where: Record<string, unknown> };
    expect(arg.where.id).toBeUndefined();
    // 전체 허용 역할은 카테고리 스코프 조회를 하지 않는다.
    expect(vi.mocked(prisma.category.findMany)).not.toHaveBeenCalled();
  });

  it('teamLeader는 담당 사업에 연결된 이용자 id로 좁혀진다', async () => {
    // scopeCategoriesForRole: leaf 조회 → 조상 조회
    vi.mocked(prisma.category.findMany)
      .mockResolvedValueOnce([{ id: 'leaf-1', path: '/2026/관/항', fiscalYear: 2026 }] as never)
      .mockResolvedValueOnce([{ id: 'anc-1' }] as never);
    // 담당 사업에 실적/명단으로 연결된 이용자
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([{ clientId: 'c1' }] as never);
    vi.mocked(prisma.programEnrollment.findMany).mockResolvedValueOnce([{ clientId: 'c2' }] as never);
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([] as never);

    await request(teamLeaderApp).get('/api/clients');

    const arg = vi.mocked(prisma.client.findMany).mock.calls[0]?.[0] as { where: { id?: { in: string[] } } };
    expect(arg.where.id?.in).toEqual(expect.arrayContaining(['c1', 'c2']));
  });

  it('teamLeader 담당 사업이 0개면 빈 집합으로 막힌다 (id:{in:[]})', async () => {
    // leaf 0개 → scope.id.in === []
    vi.mocked(prisma.category.findMany).mockResolvedValueOnce([] as never);
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([] as never);

    await request(teamLeaderApp).get('/api/clients');

    const arg = vi.mocked(prisma.client.findMany).mock.calls[0]?.[0] as { where: { id?: { in: string[] } } };
    expect(arg.where.id?.in).toEqual([]);
  });
});

describe('GET /api/clients/export — 현재 데이터 포함 다운로드', () => {
  it('organizationId 없으면 403', async () => {
    const app = makeApp({ role: 'admin', uid: 'x', organizationId: null });
    const res = await request(app).get('/api/clients/export');
    expect(res.status).toBe(403);
  });

  it("'/export'가 '/:id' 상세로 잡히지 않고 findMany로 처리된다 (라우팅 순서)", async () => {
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([] as never);

    const res = await request(adminApp).get('/api/clients/export');

    expect(res.status).toBe(200);
    // 목록(findMany) 경로로 처리되어야 하며, 상세(findUnique)는 호출되지 않는다.
    expect(vi.mocked(prisma.client.findMany)).toHaveBeenCalled();
    expect(vi.mocked(prisma.client.findUnique)).not.toHaveBeenCalled();
  });

  it('주소·메모·커스텀 필드·장애유형까지 select에 포함된다', async () => {
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([] as never);

    await request(adminApp).get('/api/clients/export');

    const arg = vi.mocked(prisma.client.findMany).mock.calls[0]?.[0] as {
      select: { profile: { select: Record<string, unknown> }; disabilities: unknown };
    };
    const profileSelect = arg.select.profile.select;
    expect(profileSelect.address).toBe(true);
    expect(profileSelect.note).toBe(true);
    expect(profileSelect.extraValues).toBe(true);
    expect(arg.select.disabilities).toBeDefined();
  });

  it('admin은 스코프 필터 없이 전체 조회 (where.id 미적용)', async () => {
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([] as never);

    await request(adminApp).get('/api/clients/export');

    const arg = vi.mocked(prisma.client.findMany).mock.calls[0]?.[0] as { where: Record<string, unknown> };
    expect(arg.where.id).toBeUndefined();
    expect(arg.where.organizationId).toBe('org1');
  });

  it('teamLeader는 담당 사업에 연결된 이용자 id로 좁혀진다', async () => {
    vi.mocked(prisma.category.findMany)
      .mockResolvedValueOnce([{ id: 'leaf-1', path: '/2026/관/항', fiscalYear: 2026 }] as never)
      .mockResolvedValueOnce([{ id: 'anc-1' }] as never);
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([{ clientId: 'c1' }] as never);
    vi.mocked(prisma.programEnrollment.findMany).mockResolvedValueOnce([{ clientId: 'c2' }] as never);
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([] as never);

    await request(teamLeaderApp).get('/api/clients/export');

    const arg = vi.mocked(prisma.client.findMany).mock.calls[0]?.[0] as { where: { id?: { in: string[] } } };
    expect(arg.where.id?.in).toEqual(expect.arrayContaining(['c1', 'c2']));
  });
});

describe('GET /api/clients/:id — 팀장 상세 스코프', () => {
  it('담당 사업과 연결되지 않은 이용자 상세 → 403', async () => {
    vi.mocked(prisma.client.findUnique).mockResolvedValueOnce({ id: 'c9', organizationId: 'org1' } as never);
    vi.mocked(prisma.category.findMany)
      .mockResolvedValueOnce([{ id: 'leaf-1', path: '/2026/관/항', fiscalYear: 2026 }] as never)
      .mockResolvedValueOnce([{ id: 'anc-1' }] as never);
    // 담당 사업에 연결 없음
    vi.mocked(prisma.performanceRecord.findFirst).mockResolvedValueOnce(null);
    vi.mocked(prisma.programEnrollment.findFirst).mockResolvedValueOnce(null);

    const res = await request(teamLeaderApp).get('/api/clients/c9');

    expect(res.status).toBe(403);
  });
});

describe('PATCH /api/clients/:id — 이용자 수정', () => {
  it('타 기관 이용자 수정 시도 — 404 (조직 격리)', async () => {
    vi.mocked(prisma.client.findUnique).mockResolvedValueOnce({
      id: 'c1',
      organizationId: 'org-OTHER',
    } as never);

    const res = await request(adminApp).patch('/api/clients/c1').send({ name: '바뀐이름' });

    expect(res.status).toBe(404);
    // update는 호출되지 않아야 함
    expect(vi.mocked(prisma.client.update)).not.toHaveBeenCalled();
  });

  it('미존재 이용자 — 404', async () => {
    vi.mocked(prisma.client.findUnique).mockResolvedValueOnce(null);

    const res = await request(adminApp).patch('/api/clients/missing').send({ name: 'X' });

    expect(res.status).toBe(404);
  });

  it('정상 수정 시 update 호출 + 응답 200', async () => {
    vi.mocked(prisma.client.findUnique).mockResolvedValueOnce({
      id: 'c1',
      organizationId: 'org1',
    } as never);
    vi.mocked(prisma.client.update).mockResolvedValueOnce({ id: 'c1', name: '새이름' } as never);

    const res = await request(adminApp).patch('/api/clients/c1').send({ name: '새이름' });

    expect(res.status).toBe(200);
    expect(res.body.name).toBe('새이름');
  });

  it('Zod 거부: name이 50자 초과 — 400', async () => {
    vi.mocked(prisma.client.findUnique).mockResolvedValueOnce({
      id: 'c1',
      organizationId: 'org1',
    } as never);

    const res = await request(adminApp)
      .patch('/api/clients/c1')
      .send({ name: 'x'.repeat(51) });

    expect(res.status).toBe(400);
  });
});
