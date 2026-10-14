import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

// 직원 CSV 일괄 등록 — 사전 등록을 PG에 넣는다(2026-10-14, 예전에는 Firestore 직접 쓰기).

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    team: { findMany: vi.fn(), create: vi.fn() },
    preRegisteredEmployee: { createMany: vi.fn() },
  },
}));
// Firestore 로 다시 쓰면 바로 드러나게 한다.
vi.mock('firebase-admin/firestore', () => ({
  getFirestore: () => { throw new Error('직원 임포트가 Firestore 를 건드렸다'); },
}));

import router from '../routes/imports.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';
import type { Role } from '../middleware/auth.js';

function makeApp(role: Role = 'admin') {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { Object.assign(req, { role, uid: 'u-admin', organizationId: 'org1' }); next(); });
  app.use('/api/import', router);
  app.use(errorHandler);
  return app;
}

const HEADER = '이름,이메일,전화번호,부서명,역할';

beforeEach(() => {
  vi.mocked(prisma.team.findMany).mockReset();
  vi.mocked(prisma.team.findMany).mockResolvedValue([{ id: 't-welfare', name: '복지팀', organizationId: 'org1' }] as never);
  vi.mocked(prisma.team.create).mockReset();
  vi.mocked(prisma.preRegisteredEmployee.createMany).mockReset();
});

describe('POST /api/import/users', () => {
  it('PG 에 자기 기관·소문자 이메일로 넣고, 없는 팀은 만들어 연결한다', async () => {
    vi.mocked(prisma.team.create).mockResolvedValueOnce({ id: 't-new', name: '신규팀' } as never);
    vi.mocked(prisma.preRegisteredEmployee.createMany).mockResolvedValueOnce({ count: 2 } as never);

    const csvText = [HEADER, '홍길동,Hong@X.com,,복지팀,employee', '김철수,kim@x.com,,신규팀,팀장'].join('\n');
    const res = await request(makeApp()).post('/api/import/users').send({ csvText, dryRun: false });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, preRegisteredCount: 2, skippedDuplicateCount: 0 });
    expect(vi.mocked(prisma.team.create).mock.calls[0]![0]!.data).toEqual({ organizationId: 'org1', name: '신규팀' });
    const arg = vi.mocked(prisma.preRegisteredEmployee.createMany).mock.calls[0]![0]!;
    expect(arg.skipDuplicates).toBe(true);
    // 역할 칸은 저장하지 않는다
    expect(arg.data).toEqual([
      { organizationId: 'org1', name: '홍길동', email: 'hong@x.com', teamId: 't-welfare' },
      { organizationId: 'org1', name: '김철수', email: 'kim@x.com', teamId: 't-new' },
    ]);
  });

  it('이미 있거나 겹친 이메일은 건너뛴 수를 알려준다', async () => {
    vi.mocked(prisma.preRegisteredEmployee.createMany).mockResolvedValueOnce({ count: 1 } as never);

    const csvText = [HEADER, '홍길동,hong@x.com,,,', '홍길동,HONG@x.com,,,'].join('\n');
    const res = await request(makeApp()).post('/api/import/users').send({ csvText, dryRun: false });

    expect(res.body).toMatchObject({ preRegisteredCount: 1, skippedDuplicateCount: 1 });
  });

  it('PG 칸 길이를 넘는 이름은 행 오류로 돌려준다 (dry-run)', async () => {
    const csvText = [HEADER, `${'가'.repeat(51)},long@x.com,,,`].join('\n');
    const res = await request(makeApp()).post('/api/import/users').send({ csvText, dryRun: true });

    expect(res.status).toBe(200);
    expect(res.body.errors).toEqual([{ row: 2, reason: '이름은 50자 이내여야 합니다.' }]);
    expect(prisma.preRegisteredEmployee.createMany).not.toHaveBeenCalled();
  });

  it('관리자가 아니면 403', async () => {
    const res = await request(makeApp('teamLeader')).post('/api/import/users').send({ csvText: HEADER, dryRun: true });
    expect(res.status).toBe(403);
  });
});
