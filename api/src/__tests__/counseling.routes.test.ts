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
import type { Role } from '../middleware/auth.js';

function makeApp(opts: { role?: Role; uid?: string; organizationId?: string | null; teamId?: string | null }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, opts);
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
