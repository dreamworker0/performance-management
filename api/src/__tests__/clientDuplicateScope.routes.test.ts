import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

// 2026-10-17 권한 감사 #11 — 중복 확인(POST /clients/check-duplicate)이 팀장·강사의
// 담당 범위를 무시하고 범위 밖 이용자의 연락처까지 돌려줬다.
//
// 중복 확인의 목적은 "기관 어디에든 같은 사람이 이미 있는가"라서 후보 자체는 범위로 거르지
// 않는다 — 거르면 다른 팀 이용자를 또 등록해 중복이 쌓인다(2026-09-06 현장 제보와 같은 문제).
// 대신 범위 밖 후보는 이름·이용자번호·상태와 연락처 일치 여부만 주고 연락처는 비운다.

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    client: { findMany: vi.fn() },
  },
}));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));
vi.mock('../services/clientScope.js', () => ({
  teamScopedClientIds: vi.fn(),
  isClientInTeamScope: vi.fn(),
  teamScopedCategoryIds: vi.fn(),
}));

import clientsRouter from '../routes/clients.js';
import { prisma } from '../lib/prisma.js';
import { teamScopedClientIds } from '../services/clientScope.js';
import { errorHandler } from '../middleware/errorHandler.js';
import { resolveRolePermissions } from '../lib/pagePermissions.js';
import type { Role } from '../middleware/auth.js';

function makeApp(role: Role, teamId: string | null = null) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, {
      role, uid: `${role}-uid`, organizationId: 'org1', teamId,
      pagePermissions: resolveRolePermissions(role, null, null),
    });
    next();
  });
  app.use('/api/clients', clientsRouter);
  app.use(errorHandler);
  return app;
}

const PHONE = '010-1234-5678';
const OTHER_PHONE = '010-9999-0000';

function candidate(id: string, phone: string) {
  return { id, clientNumber: `C-${id}`, name: '홍길동', status: 'active', profile: { birthDate: new Date('1950-03-15'), phone } };
}

const BODY = { name: '홍길동', birthDate: '1950-03-15', phone: '01012345678' };

beforeEach(() => {
  vi.mocked(prisma.client.findMany).mockReset();
  vi.mocked(teamScopedClientIds).mockReset();
});

describe('POST /clients/check-duplicate — 팀장·강사 담당 범위', () => {
  it('팀장에게 범위 밖 후보도 알리되 연락처는 비우고, 일치 여부는 그대로 준다', async () => {
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([
      candidate('in', OTHER_PHONE),
      candidate('out', PHONE),
    ] as never);
    vi.mocked(teamScopedClientIds).mockResolvedValueOnce(['in']);

    const res = await request(makeApp('teamLeader', 'team-1')).post('/api/clients/check-duplicate').send(BODY);

    expect(res.status).toBe(200);
    expect(teamScopedClientIds).toHaveBeenCalledWith('org1', 'teamLeader', 'teamLeader-uid', 'team-1');
    const byId = Object.fromEntries(res.body.duplicates.map((d: { id: string }) => [d.id, d]));
    // 범위 안 — 비관리자 규칙대로 가린 연락처
    expect(byId.in).toMatchObject({ clientNumber: 'C-in', phone: '010-****-0000', phoneMatches: false });
    // 범위 밖 — 존재와 일치 여부만, 연락처는 없음
    expect(byId.out).toMatchObject({ clientNumber: 'C-out', name: '홍길동', status: 'active', phone: null, phoneMatches: true });
  });

  it('강사도 같은 규칙이다', async () => {
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([candidate('out', PHONE)] as never);
    vi.mocked(teamScopedClientIds).mockResolvedValueOnce([]);

    const res = await request(makeApp('instructor')).post('/api/clients/check-duplicate').send(BODY);

    expect(res.status).toBe(200);
    expect(res.body.duplicates[0]).toMatchObject({ phone: null, phoneMatches: true });
  });

  it('범위가 없는 역할(관리자)은 범위를 계산하지 않고 원문 연락처를 받는다(회귀)', async () => {
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([candidate('c1', PHONE)] as never);
    vi.mocked(teamScopedClientIds).mockResolvedValueOnce(null);

    const res = await request(makeApp('admin')).post('/api/clients/check-duplicate').send(BODY);

    expect(res.status).toBe(200);
    expect(res.body.duplicates[0].phone).toBe(PHONE);
  });

  it('후보가 없으면 범위를 계산하지 않는다', async () => {
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([] as never);

    const res = await request(makeApp('teamLeader', 'team-1')).post('/api/clients/check-duplicate').send(BODY);

    expect(res.status).toBe(200);
    expect(res.body.duplicates).toEqual([]);
    expect(teamScopedClientIds).not.toHaveBeenCalled();
  });
});
