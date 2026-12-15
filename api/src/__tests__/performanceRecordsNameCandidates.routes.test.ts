import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: { client: { findMany: vi.fn() } },
}));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));

import router from '../routes/performanceRecords.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';
import { resolveRolePermissions } from '../lib/pagePermissions.js';
import type { Role } from '../middleware/auth.js';

function makeApp(role: Role, organizationId: string | null = 'org1') {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, { role, uid: 'u1', organizationId, pagePermissions: resolveRolePermissions(role, null, null) });
    next();
  });
  app.use('/api/performance-records', router);
  app.use(errorHandler);
  return app;
}

const URL = '/api/performance-records/bulk-individual/name-candidates';

const client = (clientNumber: string, name: string, birth: string | null, phone: string | null, district: string | null, status = 'active') => ({
  clientNumber, name, status,
  profile: {
    birthDate: birth ? new Date(`${birth}T00:00:00.000Z`) : null,
    phone,
    adminDistrict: district ? { name: district } : null,
  },
});

beforeEach(() => {
  vi.mocked(prisma.client.findMany).mockReset();
});

describe('POST /performance-records/bulk-individual/name-candidates — 동명이인 후보', () => {
  it('이름이 같거나 끝글자만 다른 이용자를 후보로 묶고, 연락처는 끝 4자리만 준다', async () => {
    vi.mocked(prisma.client.findMany).mockResolvedValue([
      client('C-0123', '홍길동A', '1948-03-02', '010-1234-5678', '방화2동'),
      client('C-0456', '홍길동B', '1952-11-20', '01098769012', '공항동', 'closed'),
      client('C-0789', '홍길순', null, null, null),
    ] as never);

    const res = await request(makeApp('admin')).post(URL).send({ names: ['홍길동'] });

    expect(res.status).toBe(200);
    expect(res.body.results).toEqual([
      {
        name: '홍길동',
        candidates: [
          { clientNumber: 'C-0123', name: '홍길동A', birthDate: '1948-03-02', phoneLast4: '5678', district: '방화2동', status: 'active' },
          { clientNumber: 'C-0456', name: '홍길동B', birthDate: '1952-11-20', phoneLast4: '9012', district: '공항동', status: 'closed' },
        ],
      },
    ]);
    // 전체 연락처는 응답 어디에도 없어야 한다
    expect(JSON.stringify(res.body)).not.toContain('1234');
    expect(JSON.stringify(res.body)).not.toContain('9876');
  });

  it('기관 격리 — 조회 조건에 organizationId가 들어간다', async () => {
    vi.mocked(prisma.client.findMany).mockResolvedValue([] as never);
    await request(makeApp('admin')).post(URL).send({ names: ['홍길동A'] });
    const where = vi.mocked(prisma.client.findMany).mock.calls[0]![0]!.where as Record<string, unknown>;
    expect(where.organizationId).toBe('org1');
    // 엑셀의 '홍길동A'도 끝글자를 뗀 '홍길동'으로 찾는다
    expect(JSON.stringify(where)).toContain('"startsWith":"홍길동"');
  });

  it('직원 권한으로도 부를 수 있지만 연락처는 끝 4자리뿐이다', async () => {
    vi.mocked(prisma.client.findMany).mockResolvedValue([
      client('C-1', '김철수', null, '010-1111-2222', null),
    ] as never);
    const res = await request(makeApp('employee')).post(URL).send({ names: ['김철수'] });
    expect(res.status).toBe(200);
    expect(res.body.results[0].candidates[0].phoneLast4).toBe('2222');
    expect(JSON.stringify(res.body)).not.toContain('1111');
  });

  it('이름이 비었거나 너무 많으면 400', async () => {
    const app = makeApp('admin');
    expect((await request(app).post(URL).send({ names: [] })).status).toBe(400);
    expect((await request(app).post(URL).send({ names: Array.from({ length: 1001 }, (_, i) => `이름${i}`) })).status).toBe(400);
    expect(prisma.client.findMany).not.toHaveBeenCalled();
  });

  it('기관 정보가 없으면 403', async () => {
    const res = await request(makeApp('admin', null)).post(URL).send({ names: ['홍길동'] });
    expect(res.status).toBe(403);
  });
});
