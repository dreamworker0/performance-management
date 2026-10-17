import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    counselingRecord: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    client: { findFirst: vi.fn() },
  },
}));

vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));

import router from '../routes/counseling.js';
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
    // authenticate와 동일하게 역할 기본 권한을 해석해 주입한다. 넣지 않으면 라우터의
    // 페이지 게이트가 fail-closed로 403을 내, 소유권 검증 테스트가 엉뚱한 이유로 통과한다.
    const pagePermissions = opts.pagePermissions
      ?? (opts.role ? resolveRolePermissions(opts.role, null, null) : undefined);
    Object.assign(req, { ...opts, pagePermissions });
    next();
  });
  app.use('/api/counseling', router);
  app.use(errorHandler);
  return app;
}

const adminApp = makeApp({ role: 'admin', uid: 'admin-uid', organizationId: 'org1' });
const employeeApp = makeApp({ role: 'employee', uid: 'emp-uid', organizationId: 'org1' });

const existingRecord = {
  id: 'rec-1',
  organizationId: 'org1',
  userId: 'admin-uid',
} as never;

describe('counseling routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('GET / — 쿼리 파라미터 검증', () => {
    it('연도가 4자리를 넘는 날짜는 400 — Prisma까지 닿지 않는다', async () => {
      const res = await request(adminApp)
        .get('/api/counseling')
        .query({ from: '2026-07-01', to: '202601-07-31' });

      expect(res.status).toBe(400);
      expect(prisma.counselingRecord.findMany).not.toHaveBeenCalled();
    });

    it('알 수 없는 type은 400', async () => {
      const res = await request(adminApp).get('/api/counseling').query({ type: 'FOO' });

      expect(res.status).toBe(400);
      expect(prisma.counselingRecord.findMany).not.toHaveBeenCalled();
    });

    it('정상 날짜는 date 범위 필터로 적용된다', async () => {
      vi.mocked(prisma.counselingRecord.findMany).mockResolvedValueOnce([]);

      const res = await request(adminApp)
        .get('/api/counseling')
        .query({ from: '2026-07-01', to: '2026-07-31' });

      expect(res.status).toBe(200);
      const arg = vi.mocked(prisma.counselingRecord.findMany).mock.calls[0]?.[0] as {
        where: { date?: { gte?: Date; lte?: Date } };
      };
      expect(arg.where.date?.gte).toEqual(new Date('2026-07-01'));
      expect(arg.where.date?.lte).toEqual(new Date('2026-07-31'));
    });
  });

  describe('PATCH /:id — clientId 기관 검증', () => {
    it('타 기관 clientId로 변경 시도 시 404를 반환하고 update를 호출하지 않는다', async () => {
      vi.mocked(prisma.counselingRecord.findFirst).mockResolvedValueOnce(existingRecord);
      // org 스코프 조회로는 타 기관 이용자가 검색되지 않음
      vi.mocked(prisma.client.findFirst).mockResolvedValueOnce(null);

      const res = await request(adminApp)
        .patch('/api/counseling/rec-1')
        .send({ clientId: 'other-org-client' });

      expect(res.status).toBe(404);
      expect(prisma.counselingRecord.update).not.toHaveBeenCalled();
      const clientArg = vi.mocked(prisma.client.findFirst).mock.calls[0]?.[0] as {
        where: { id: string; organizationId: string };
      };
      expect(clientArg.where).toEqual({ id: 'other-org-client', organizationId: 'org1' });
    });

    it('같은 기관 clientId로 변경 시 200을 반환한다', async () => {
      vi.mocked(prisma.counselingRecord.findFirst).mockResolvedValueOnce(existingRecord);
      vi.mocked(prisma.client.findFirst).mockResolvedValueOnce({
        id: 'client-1',
        organizationId: 'org1',
      } as never);
      vi.mocked(prisma.counselingRecord.update).mockResolvedValueOnce({ id: 'rec-1' } as never);

      const res = await request(adminApp)
        .patch('/api/counseling/rec-1')
        .send({ clientId: 'client-1' });

      expect(res.status).toBe(200);
      const updateArg = vi.mocked(prisma.counselingRecord.update).mock.calls[0]?.[0] as {
        data: { clientId?: string };
      };
      expect(updateArg.data.clientId).toBe('client-1');
    });

    it('clientId를 null로 해제할 때는 이용자 조회 없이 200을 반환한다', async () => {
      vi.mocked(prisma.counselingRecord.findFirst).mockResolvedValueOnce(existingRecord);
      vi.mocked(prisma.counselingRecord.update).mockResolvedValueOnce({ id: 'rec-1' } as never);

      const res = await request(adminApp)
        .patch('/api/counseling/rec-1')
        .send({ clientId: null });

      expect(res.status).toBe(200);
      expect(prisma.client.findFirst).not.toHaveBeenCalled();
    });

    it('clientId 없는 부분 수정은 이용자 조회 없이 200을 반환한다', async () => {
      vi.mocked(prisma.counselingRecord.findFirst).mockResolvedValueOnce(existingRecord);
      vi.mocked(prisma.counselingRecord.update).mockResolvedValueOnce({ id: 'rec-1' } as never);

      const res = await request(adminApp)
        .patch('/api/counseling/rec-1')
        .send({ content: '내용만 수정' });

      expect(res.status).toBe(200);
      expect(prisma.client.findFirst).not.toHaveBeenCalled();
    });

    it('타 기관 레코드 id로 수정 시도 시 404를 반환한다', async () => {
      // org 스코프 조회로는 타 기관 레코드가 검색되지 않음
      vi.mocked(prisma.counselingRecord.findFirst).mockResolvedValueOnce(null);

      const res = await request(adminApp)
        .patch('/api/counseling/other-org-rec')
        .send({ content: '수정' });

      expect(res.status).toBe(404);
      expect(prisma.counselingRecord.update).not.toHaveBeenCalled();
    });

    it('employee가 타인 작성 레코드 수정 시도 시 403을 반환한다', async () => {
      vi.mocked(prisma.counselingRecord.findFirst).mockResolvedValueOnce(existingRecord);

      const res = await request(employeeApp)
        .patch('/api/counseling/rec-1')
        .send({ content: '수정' });

      expect(res.status).toBe(403);
      expect(prisma.counselingRecord.update).not.toHaveBeenCalled();
    });
  });

  describe('GET / — 조회 상한', () => {
    it('limit 없이 호출하면 기본 상한(1000)이 걸린다', async () => {
      vi.mocked(prisma.counselingRecord.findMany).mockResolvedValueOnce([] as never);

      const res = await request(adminApp).get('/api/counseling');

      expect(res.status).toBe(200);
      expect(vi.mocked(prisma.counselingRecord.findMany).mock.calls[0]?.[0])
        .toMatchObject({ take: 1000, skip: 0 });
    });

    it('limit·offset을 주면 그대로 반영한다', async () => {
      vi.mocked(prisma.counselingRecord.findMany).mockResolvedValueOnce([] as never);

      const res = await request(adminApp).get('/api/counseling?limit=50&offset=100');

      expect(res.status).toBe(200);
      expect(vi.mocked(prisma.counselingRecord.findMany).mock.calls[0]?.[0])
        .toMatchObject({ take: 50, skip: 100 });
    });

    it('limit이 상한을 넘으면 1000으로 깎는다', async () => {
      vi.mocked(prisma.counselingRecord.findMany).mockResolvedValueOnce([] as never);

      await request(adminApp).get('/api/counseling?limit=99999');

      expect(vi.mocked(prisma.counselingRecord.findMany).mock.calls[0]?.[0])
        .toMatchObject({ take: 1000 });
    });

    it('숫자가 아닌 limit은 400', async () => {
      const res = await request(adminApp).get('/api/counseling?limit=abc');

      expect(res.status).toBe(400);
      expect(prisma.counselingRecord.findMany).not.toHaveBeenCalled();
    });
  });

  describe('POST / — clientId 기관 검증 (기존 동작 회귀 방지)', () => {
    it('타 기관 clientId로 등록 시도 시 404를 반환한다', async () => {
      vi.mocked(prisma.client.findFirst).mockResolvedValueOnce(null);

      const res = await request(adminApp).post('/api/counseling').send({
        date: '2026-07-11',
        type: 'INDIVIDUAL',
        method: 'FACE_TO_FACE',
        clientId: 'other-org-client',
      });

      expect(res.status).toBe(404);
      expect(prisma.counselingRecord.create).not.toHaveBeenCalled();
    });

    it('같은 기관 clientId로 정상 등록 시 201을 반환한다', async () => {
      vi.mocked(prisma.client.findFirst).mockResolvedValueOnce({
        id: 'client-1',
        organizationId: 'org1',
      } as never);
      vi.mocked(prisma.counselingRecord.create).mockResolvedValueOnce({ id: 'new-rec' } as never);

      const res = await request(adminApp).post('/api/counseling').send({
        date: '2026-07-11',
        type: 'INDIVIDUAL',
        method: 'FACE_TO_FACE',
        clientId: 'client-1',
      });

      expect(res.status).toBe(201);
      expect(res.body.id).toBe('new-rec');
    });
  });
});

// 상담 내용은 암호화되지 않은 민감정보다. 열람·수정 범위(2026-10-17 권한 감사 결정 #14):
// 작성자 본인 + 관리자 + 팀장은 자기 팀원이 쓴 것. 나머지 역할은 기본 거부(본인 것만).
describe('상담 열람·수정 범위', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.counselingRecord.findMany).mockResolvedValue([] as never);
  });

  function listWhere(): Record<string, unknown> {
    return (vi.mocked(prisma.counselingRecord.findMany).mock.calls[0]![0] as { where: Record<string, unknown> }).where;
  }

  it('관리자는 기관 전체를 본다', async () => {
    await request(adminApp).get('/api/counseling');
    expect(listWhere()).toEqual({ organizationId: 'org1' });
  });

  it('팀장은 본인과 자기 팀원이 쓴 것만 본다', async () => {
    const app = makeApp({ role: 'teamLeader', uid: 'leader-uid', organizationId: 'org1', teamId: 'team1' });
    await request(app).get('/api/counseling');
    expect(listWhere()).toEqual({
      organizationId: 'org1',
      OR: [{ userId: 'leader-uid' }, { user: { teamId: 'team1' } }],
    });
  });

  it('팀이 없는 팀장은 본인 것만 본다', async () => {
    const app = makeApp({ role: 'teamLeader', uid: 'leader-uid', organizationId: 'org1', teamId: null });
    await request(app).get('/api/counseling');
    expect(listWhere()).toEqual({ organizationId: 'org1', userId: 'leader-uid' });
  });

  it('실적 권한을 받은 영양사도 본인 것만 본다 — 예전에는 기관 전체가 열렸다', async () => {
    const app = makeApp({ role: 'nutritionist', uid: 'nut-uid', organizationId: 'org1', pagePermissions: { records: 'write' } });
    await request(app).get('/api/counseling');
    expect(listWhere()).toEqual({ organizationId: 'org1', userId: 'nut-uid' });
  });

  const teammateRecord = { id: 'rec-t', organizationId: 'org1', userId: 'mate-uid', user: { teamId: 'team1' } };
  const otherTeamRecord = { id: 'rec-o', organizationId: 'org1', userId: 'far-uid', user: { teamId: 'team2' } };

  it('팀장은 자기 팀원이 쓴 상담을 고칠 수 있다', async () => {
    vi.mocked(prisma.counselingRecord.findFirst).mockResolvedValueOnce(teammateRecord as never);
    vi.mocked(prisma.counselingRecord.update).mockResolvedValueOnce({ id: 'rec-t' } as never);
    const app = makeApp({ role: 'teamLeader', uid: 'leader-uid', organizationId: 'org1', teamId: 'team1' });

    const res = await request(app).patch('/api/counseling/rec-t').send({ content: '보완' });

    expect(res.status).toBe(200);
  });

  it('팀장은 다른 팀 직원이 쓴 상담을 고치거나 지우지 못한다', async () => {
    const app = makeApp({ role: 'teamLeader', uid: 'leader-uid', organizationId: 'org1', teamId: 'team1' });

    vi.mocked(prisma.counselingRecord.findFirst).mockResolvedValueOnce(otherTeamRecord as never);
    const patch = await request(app).patch('/api/counseling/rec-o').send({ content: '수정' });
    vi.mocked(prisma.counselingRecord.findFirst).mockResolvedValueOnce(otherTeamRecord as never);
    const del = await request(app).delete('/api/counseling/rec-o');

    expect(patch.status).toBe(403);
    expect(del.status).toBe(403);
    expect(prisma.counselingRecord.update).not.toHaveBeenCalled();
    expect(prisma.counselingRecord.delete).not.toHaveBeenCalled();
  });

  it('작성자 팀을 확인하려고 작성자 팀을 함께 읽는다', async () => {
    vi.mocked(prisma.counselingRecord.findFirst).mockResolvedValueOnce(teammateRecord as never);
    vi.mocked(prisma.counselingRecord.delete).mockResolvedValueOnce({} as never);
    const app = makeApp({ role: 'teamLeader', uid: 'leader-uid', organizationId: 'org1', teamId: 'team1' });

    const res = await request(app).delete('/api/counseling/rec-t');

    expect(res.status).toBe(204);
    expect(vi.mocked(prisma.counselingRecord.findFirst).mock.calls[0]![0]).toMatchObject({
      where: { id: 'rec-t', organizationId: 'org1' },
      include: { user: { select: { teamId: true } } },
    });
  });
});
