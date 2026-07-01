// 결제 라우트(routes/payments.ts) 입력 검증·조직 격리 단위 테스트
import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    payment: { create: vi.fn(), findMany: vi.fn() },
  },
}));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));

import router from '../routes/payments.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';
import type { Role } from '../middleware/auth.js';

function makeApp(opts: { role: Role; uid: string; organizationId: string | null }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, opts);
    next();
  });
  app.use('/api/payments', router);
  app.use(errorHandler);
  return app;
}

const adminApp = makeApp({ role: 'admin', uid: 'admin-uid', organizationId: 'org1' });
const employeeApp = makeApp({ role: 'employee', uid: 'emp-uid', organizationId: 'org1' });

beforeEach(() => {
  vi.mocked(prisma.payment.create).mockReset();
  vi.mocked(prisma.payment.findMany).mockReset().mockResolvedValue([] as never);
});

describe('POST /api/payments/confirm — 입력 검증', () => {
  it('organizationId 없으면 403', async () => {
    const app = makeApp({ role: 'admin', uid: 'x', organizationId: null });
    const res = await request(app)
      .post('/api/payments/confirm')
      .send({ paymentKey: 'pk', orderId: 'oid', amount: 1000 });
    expect(res.status).toBe(403);
  });

  it('paymentKey 누락 시 400 (Toss API 미호출)', async () => {
    const res = await request(adminApp)
      .post('/api/payments/confirm')
      .send({ orderId: 'oid', amount: 1000 });
    expect(res.status).toBe(400);
    expect(vi.mocked(prisma.payment.create)).not.toHaveBeenCalled();
  });

  it('amount가 숫자가 아니면 400', async () => {
    const res = await request(adminApp)
      .post('/api/payments/confirm')
      .send({ paymentKey: 'pk', orderId: 'oid', amount: '1000' });
    expect(res.status).toBe(400);
  });

  it('amount가 음수면 400', async () => {
    const res = await request(adminApp)
      .post('/api/payments/confirm')
      .send({ paymentKey: 'pk', orderId: 'oid', amount: -5 });
    expect(res.status).toBe(400);
  });

  it('amount가 0이면 400 (양수만 허용)', async () => {
    const res = await request(adminApp)
      .post('/api/payments/confirm')
      .send({ paymentKey: 'pk', orderId: 'oid', amount: 0 });
    expect(res.status).toBe(400);
  });

  it('일반 직원(employee)은 403 — 결제 승인은 관리자 전용', async () => {
    const res = await request(employeeApp)
      .post('/api/payments/confirm')
      .send({ paymentKey: 'pk', orderId: 'oid', amount: 1000 });
    expect(res.status).toBe(403);
    expect(vi.mocked(prisma.payment.create)).not.toHaveBeenCalled();
  });
});

describe('GET /api/payments — 조직 격리', () => {
  it('organizationId 없으면 403', async () => {
    const app = makeApp({ role: 'admin', uid: 'x', organizationId: null });
    const res = await request(app).get('/api/payments');
    expect(res.status).toBe(403);
  });

  it('정상 조회 — organizationId 격리 조건으로 findMany 호출', async () => {
    const res = await request(adminApp).get('/api/payments');
    expect(res.status).toBe(200);
    const arg = vi.mocked(prisma.payment.findMany).mock.calls[0]?.[0] as {
      where: { organizationId: string };
    };
    expect(arg.where.organizationId).toBe('org1');
  });

  it('일반 직원(employee)은 403 — 결제 내역은 관리자 전용', async () => {
    const res = await request(employeeApp).get('/api/payments');
    expect(res.status).toBe(403);
    expect(vi.mocked(prisma.payment.findMany)).not.toHaveBeenCalled();
  });

  it('과다 노출 차단 — select 화이트리스트로 paymentKey·uid 미반환', async () => {
    await request(adminApp).get('/api/payments');
    const arg = vi.mocked(prisma.payment.findMany).mock.calls[0]?.[0] as {
      select?: Record<string, boolean>;
    };
    expect(arg.select).toBeDefined();
    // 민감 필드는 select에서 제외돼야 한다
    expect(arg.select?.paymentKey).toBeUndefined();
    expect(arg.select?.uid).toBeUndefined();
    // UI가 쓰는 필드는 포함
    expect(arg.select?.totalAmount).toBe(true);
    expect(arg.select?.status).toBe(true);
  });
});
