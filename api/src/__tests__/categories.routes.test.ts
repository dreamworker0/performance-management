import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    category: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      updateMany: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
    },
    user: { findUnique: vi.fn() },
    categoryYearPolicy: { findUnique: vi.fn() },
    $transaction: vi.fn(),
    $executeRaw: vi.fn(),
  },
}));

import router from '../routes/categories.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';
import type { Role } from '../middleware/auth.js';

function makeApp(opts: { role: Role; uid: string; organizationId: string | null; teamId?: string | null }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, opts);
    next();
  });
  app.use('/api/categories', router);
  app.use(errorHandler);
  return app;
}

const adminApp = makeApp({ role: 'admin', uid: 'admin-uid', organizationId: 'org1' });
const teamLeaderApp = makeApp({ role: 'teamLeader', uid: 'tl-uid', organizationId: 'org1', teamId: 'team-1' });

// leaf 카테고리 픽스처
function leaf(over: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'cat-1',
    organizationId: 'org1',
    fiscalYear: 2026,
    parentId: 'p1',
    level: 4,
    path: '/2026/관/항/세목',
    name: '세목',
    isLeaf: true,
    isActive: true,
    assignedUserIds: [],
    assignedTeamIds: ['team-1'],
    instructorUserIds: [],
    targetCount: 0,
    ...over,
  } as never;
}

beforeEach(() => {
  vi.mocked(prisma.category.findFirst).mockReset();
  vi.mocked(prisma.category.findMany).mockReset();
  vi.mocked(prisma.category.updateMany).mockReset();
  vi.mocked(prisma.category.count).mockReset();
  vi.mocked(prisma.category.create).mockReset();
  vi.mocked(prisma.user.findUnique).mockReset();
  vi.mocked(prisma.$transaction).mockReset();
  vi.mocked(prisma.$executeRaw).mockReset();
  // 트랜잭션은 콜백을 동일 prisma mock으로 실행
  vi.mocked(prisma.$transaction).mockImplementation((cb: never) =>
    (cb as unknown as (tx: typeof prisma) => unknown)(prisma) as never,
  );
});

describe('PATCH /api/categories/:id — 팀장 메타 수정 권한', () => {
  it('팀장이 자기 팀 leaf 사업의 targetCount를 수정하면 200', async () => {
    vi.mocked(prisma.category.findFirst)
      .mockResolvedValueOnce(leaf()) // 핸들러: existing
      .mockResolvedValueOnce(leaf()) // checkCategoryAccess: category
      .mockResolvedValueOnce(leaf({ targetCount: 50 })); // 갱신 후 반환
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ teamId: 'team-1' } as never);
    vi.mocked(prisma.category.updateMany).mockResolvedValueOnce({ count: 1 } as never);

    const res = await request(teamLeaderApp)
      .patch('/api/categories/cat-1')
      .send({ targetCount: 50 });

    expect(res.status).toBe(200);
    expect(res.body.targetCount).toBe(50);
    // 메타만 갱신 (이름 변경 트랜잭션 경로 미사용)
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('팀장이 타 팀 사업을 수정하려 하면 403', async () => {
    const other = leaf({ assignedTeamIds: ['team-2'] });
    vi.mocked(prisma.category.findFirst)
      .mockResolvedValueOnce(other) // existing
      .mockResolvedValueOnce(other); // checkCategoryAccess
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ teamId: 'team-1' } as never);

    const res = await request(teamLeaderApp)
      .patch('/api/categories/cat-1')
      .send({ targetCount: 50 });

    expect(res.status).toBe(403);
    expect(res.body.error).toContain('담당 사업이 아닙니다');
    expect(prisma.category.updateMany).not.toHaveBeenCalled();
  });

  it('팀장이 name 변경을 포함하면 403 (관리자 전용 필드)', async () => {
    vi.mocked(prisma.category.findFirst)
      .mockResolvedValueOnce(leaf())
      .mockResolvedValueOnce(leaf());
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ teamId: 'team-1' } as never);

    const res = await request(teamLeaderApp)
      .patch('/api/categories/cat-1')
      .send({ name: '바뀐이름' });

    expect(res.status).toBe(403);
    expect(res.body.error).toContain('이름 변경·팀 배정은 관리자만');
    expect(prisma.category.updateMany).not.toHaveBeenCalled();
  });

  it('팀장이 assignedTeamIds 변경을 포함하면 403 (관리자 전용 필드)', async () => {
    vi.mocked(prisma.category.findFirst)
      .mockResolvedValueOnce(leaf())
      .mockResolvedValueOnce(leaf());
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ teamId: 'team-1' } as never);

    const res = await request(teamLeaderApp)
      .patch('/api/categories/cat-1')
      .send({ assignedTeamIds: ['team-1', 'team-2'] });

    expect(res.status).toBe(403);
    expect(res.body.error).toContain('이름 변경·팀 배정은 관리자만');
  });

  it('팀장이 non-leaf(상위 항목)를 수정하려 하면 403', async () => {
    // 미지정(전원 허용) non-leaf → checkCategoryAccess 통과 후 isLeaf 가드에서 차단
    const branch = leaf({ id: 'cat-branch', isLeaf: false, assignedTeamIds: [] });
    vi.mocked(prisma.category.findFirst)
      .mockResolvedValueOnce(branch) // existing
      .mockResolvedValueOnce(branch); // checkCategoryAccess (isUnassigned → user 조회 없음)

    const res = await request(teamLeaderApp)
      .patch('/api/categories/cat-branch')
      .send({ targetCount: 10 });

    expect(res.status).toBe(403);
    expect(res.body.error).toContain('사업 단위(leaf)만');
    expect(prisma.category.updateMany).not.toHaveBeenCalled();
  });

  it('관리자는 이름 변경 + path 일괄 갱신이 정상 동작 (회귀 없음)', async () => {
    vi.mocked(prisma.category.findFirst)
      .mockResolvedValueOnce(leaf()) // existing
      .mockResolvedValueOnce(null) // 이름 중복 검사 (없음)
      .mockResolvedValueOnce(leaf({ name: '새이름', path: '/2026/관/항/새이름' })); // 갱신 후 반환
    vi.mocked(prisma.category.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.$executeRaw).mockResolvedValue(1 as never);

    const res = await request(adminApp)
      .patch('/api/categories/cat-1')
      .send({ name: '새이름' });

    expect(res.status).toBe(200);
    expect(res.body.name).toBe('새이름');
    expect(prisma.$transaction).toHaveBeenCalled();
  });
});

describe('카테고리 트리 골격 변경 — 팀장 차단', () => {
  it('팀장이 사업 생성(POST)을 시도하면 403', async () => {
    const res = await request(teamLeaderApp)
      .post('/api/categories')
      .send({ name: '신규사업' });
    expect(res.status).toBe(403);
    expect(prisma.category.create).not.toHaveBeenCalled();
  });

  it('팀장이 사업 삭제(DELETE)를 시도하면 403', async () => {
    const res = await request(teamLeaderApp).delete('/api/categories/cat-1');
    expect(res.status).toBe(403);
  });
});
