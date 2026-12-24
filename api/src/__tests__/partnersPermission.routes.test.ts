// 단체 라우트 권한 — 직책 권한 "쓰기"가 실제 등록·수정으로 이어지는지(2026-12-25 의견 B-1).
//
// 화면은 단체 관리 쓰기 권한을 줄 수 있는데 서버가 관리자만 받아, 권한을 준 직원도 팀장도
// 저장할 때 403을 받았다.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../services/partnerService.js', () => ({
  listPartners: vi.fn(), getPartner: vi.fn(),
  createPartner: vi.fn(async () => ({ id: 'p1' })),
  updatePartner: vi.fn(async () => ({ id: 'p1' })),
  deletePartner: vi.fn(),
}));
vi.mock('../services/partnerMergeService.js', () => ({ planPartnerMerge: vi.fn(), mergePartners: vi.fn() }));
vi.mock('../services/auditLogService.js', () => ({ recordAudit: vi.fn(), AuditAction: {} }));
vi.mock('../lib/prisma.js', () => ({ prisma: {} }));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));

import router from '../routes/partners.js';
import { createPartner, updatePartner, deletePartner } from '../services/partnerService.js';
import { mergePartners, planPartnerMerge } from '../services/partnerMergeService.js';
import { errorHandler } from '../middleware/errorHandler.js';
import { resolveRolePermissions } from '../lib/pagePermissions.js';
import type { AdminPagePermissions } from '../lib/pagePermissions.js';
import type { Role } from '../middleware/auth.js';

function makeApp(role: Role, override: AdminPagePermissions | null = null) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, {
      uid: 'u1', teamId: null, role, organizationId: 'org1',
      pagePermissions: resolveRolePermissions(role, override, null),
    });
    next();
  });
  app.use('/api/partners', router);
  app.use(errorHandler);
  return app;
}

const BODY = { name: '새 단체', partnerTypeIds: ['t1'] };
const writer = () => makeApp('employee', { partners: 'write' });

beforeEach(() => vi.clearAllMocks());

describe('단체 등록·수정 — 단체 관리 쓰기 권한', () => {
  it.each([
    ['관리자', () => makeApp('admin')],
    ['팀장', () => makeApp('teamLeader')],
    ['쓰기 권한을 받은 직원', writer],
  ])('%s은(는) 등록하고 고칠 수 있다', async (_n, app) => {
    expect((await request(app()).post('/api/partners').send(BODY)).status).toBe(201);
    expect((await request(app()).patch('/api/partners/p1').send({ name: '고침' })).status).toBe(200);
    // 권한이 넓어져도 기관 격리는 그대로다.
    expect(vi.mocked(createPartner).mock.calls[0]![0]).toBe('org1');
    expect(vi.mocked(updatePartner).mock.calls[0]![0]).toBe('org1');
  });

  it.each([
    ['기본 권한 직원', () => makeApp('employee')],
    ['보기 권한만 받은 직원', () => makeApp('employee', { partners: 'read' })],
    ['강사', () => makeApp('instructor')],
    ['영양사', () => makeApp('nutritionist')],
  ])('%s은(는) 403', async (_n, app) => {
    expect((await request(app()).post('/api/partners').send(BODY)).status).toBe(403);
    expect((await request(app()).patch('/api/partners/p1').send({ name: '고침' })).status).toBe(403);
    expect(createPartner).not.toHaveBeenCalled();
    expect(updatePartner).not.toHaveBeenCalled();
  });
});

describe('단체 삭제·병합 — 쓰기 권한이 있어도 관리자만', () => {
  it.each([
    ['쓰기 권한을 받은 직원', writer],
    ['팀장', () => makeApp('teamLeader')],
  ])('%s은(는) 403', async (_n, app) => {
    const merge = { keepId: 'p1', mergeId: 'p2' };
    expect((await request(app()).delete('/api/partners/p1')).status).toBe(403);
    expect((await request(app()).post('/api/partners/merge/preview').send(merge)).status).toBe(403);
    expect((await request(app()).post('/api/partners/merge').send(merge)).status).toBe(403);
    expect(deletePartner).not.toHaveBeenCalled();
    expect(planPartnerMerge).not.toHaveBeenCalled();
    expect(mergePartners).not.toHaveBeenCalled();
  });
});
