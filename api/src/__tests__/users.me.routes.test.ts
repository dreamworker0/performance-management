import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    user: { findUnique: vi.fn() },
  },
}));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));
vi.mock('firebase-admin/firestore', () => ({
  getFirestore: () => ({ collection: () => ({}) }),
}));

import usersRouter, { meHandler } from '../routes/users.js';
import { orgGuard } from '../middleware/orgGuard.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';
import type { Role } from '../middleware/auth.js';

// 운영(routes/index.ts)과 같은 마운트 순서를 재현한다:
//   authenticate(모킹) → GET /users/me (orgGuard 앞) → orgGuard → usersRouter
// 회귀 방지 대상: /users/me가 orgGuard 뒤로 들어가면 무소속 사용자가 403을 받고,
// 프론트 useAuth가 이를 "차단된 계정"으로 해석해 강제 로그아웃 루프에 빠진다.
function makeApp(auth: { uid: string; role: Role; organizationId: string | null }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { Object.assign(req, auth); next(); });
  app.get('/api/users/me', meHandler);
  app.use(orgGuard);
  app.use('/api/users', usersRouter);
  app.use(errorHandler);
  return app;
}

const orphan = { uid: 'u1', role: 'employee' as Role, organizationId: null };
const member = { uid: 'u1', role: 'employee' as Role, organizationId: 'org1' };

beforeEach(() => {
  vi.mocked(prisma.user.findUnique).mockReset();
});

describe('GET /api/users/me — 무소속 사용자 접근 (기관 나가기 직후)', () => {
  it('무소속(organizationId=null) 사용자도 200으로 본인 정보를 받는다', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({
      id: 'u1', name: '테스트', email: 't@example.com', role: 'employee',
      organizationId: null, status: 'active', organization: null,
    } as never);

    const res = await request(makeApp(orphan)).get('/api/users/me');

    expect(res.status).toBe(200);
    expect(res.body.organizationId).toBeNull();
  });

  it('PG 미등록 사용자는 404 (가입 흐름 라우팅 신호)', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(null as never);

    const res = await request(makeApp(orphan)).get('/api/users/me');

    expect(res.status).toBe(404);
  });

  it('소속 사용자는 기존과 동일하게 200', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({
      id: 'u1', organizationId: 'org1', status: 'active',
      organization: { id: 'org1', name: '기관', code: 'ABC123' },
    } as never);

    const res = await request(makeApp(member)).get('/api/users/me');

    expect(res.status).toBe(200);
    expect(res.body.organizationId).toBe('org1');
  });

  it('무소속 사용자의 다른 /users 라우트는 여전히 orgGuard가 403으로 막는다', async () => {
    const res = await request(makeApp(orphan)).get('/api/users/members');

    expect(res.status).toBe(403);
    expect(vi.mocked(prisma.user.findUnique)).not.toHaveBeenCalled();
  });
});
