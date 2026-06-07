import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

// ── Mocks ──────────────────────────────────────────────────────
vi.mock('../lib/prisma.js', () => ({
  prisma: {
    category: { findUnique: vi.fn() },
    performanceRecord: { create: vi.fn(), createMany: vi.fn(), findMany: vi.fn() },
    programEnrollment: { findUnique: vi.fn(), findMany: vi.fn() },
  },
}));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));

import router from '../routes/performanceRecords.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';
import type { Role } from '../middleware/auth.js';

// 라우터 자체만 마운트 + 인증 컨텍스트를 stub로 주입한다.
// (전역 authenticate 미들웨어를 우회 — 실제 토큰 검증은 단위 테스트에서 제외)
function makeApp(opts: { role: Role; uid: string; organizationId: string | null; teamId?: string | null }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, opts);
    next();
  });
  app.use('/api/performance-records', router);
  // ZodError → 400 변환 등 운영과 동일한 에러 처리.
  app.use(errorHandler);
  return app;
}

const adminApp = makeApp({ role: 'admin', uid: 'admin-uid', organizationId: 'org1' });
const instructorApp = makeApp({ role: 'instructor', uid: 'inst-uid', organizationId: 'org1' });
const teamLeaderApp = makeApp({ role: 'teamLeader', uid: 'tl-uid', organizationId: 'org1', teamId: 'team-1' });

// 카테고리 mock 데이터 — 실제 Prisma Category 형태와 호환되는 부분 객체.
const leafCategory = {
  id: 'cat-leaf',
  organizationId: 'org1',
  isLeaf: true,
  fiscalYear: 2026,
  assignedUserIds: [] as string[],
  allowNonAssigneeInput: false,
};

beforeEach(() => {
  vi.mocked(prisma.category.findUnique).mockReset();
  vi.mocked(prisma.performanceRecord.create).mockReset();
  vi.mocked(prisma.programEnrollment.findUnique).mockReset();
});

describe('POST /api/performance-records — recordType 분기', () => {
  describe('입력 검증', () => {
    it('recordType이 없으면 400', async () => {
      const res = await request(adminApp).post('/api/performance-records').send({});
      expect(res.status).toBe(400);
      expect(res.body.error).toContain('recordType');
    });

    it('알 수 없는 recordType이면 400', async () => {
      const res = await request(adminApp)
        .post('/api/performance-records')
        .send({ recordType: 'UNKNOWN' });
      expect(res.status).toBe(400);
      expect(res.body.error).toContain('알 수 없는');
    });

    it('organizationId가 없는 사용자는 403', async () => {
      const app = makeApp({ role: 'admin', uid: 'x', organizationId: null });
      const res = await request(app)
        .post('/api/performance-records')
        .send({ recordType: 'INDIVIDUAL', categoryId: 'cat', date: '2026-01-01', clientId: 'c1' });
      expect(res.status).toBe(403);
    });

    it('INDIVIDUAL이지만 clientId 누락 시 Zod 검증 실패(400)', async () => {
      const res = await request(adminApp)
        .post('/api/performance-records')
        .send({ recordType: 'INDIVIDUAL', categoryId: 'cat', date: '2026-01-01' });
      expect(res.status).toBe(400);
    });

    it('잘못된 날짜 형식(YYYY-MM-DD 아님)은 400', async () => {
      const res = await request(adminApp)
        .post('/api/performance-records')
        .send({ recordType: 'INDIVIDUAL', categoryId: 'cat', date: '2026/01/01', clientId: 'c1' });
      expect(res.status).toBe(400);
    });
  });

  describe('카테고리 검증', () => {
    it('카테고리가 없으면 404', async () => {
      vi.mocked(prisma.category.findUnique).mockResolvedValueOnce(null);

      const res = await request(adminApp)
        .post('/api/performance-records')
        .send({ recordType: 'INDIVIDUAL', categoryId: 'missing', date: '2026-01-01', clientId: 'c1' });

      expect(res.status).toBe(404);
    });

    it('다른 기관의 카테고리에 입력 시도 — 404 (기관 격리)', async () => {
      vi.mocked(prisma.category.findUnique).mockResolvedValueOnce({
        ...leafCategory,
        organizationId: 'org-OTHER',
      } as never);

      const res = await request(adminApp)
        .post('/api/performance-records')
        .send({ recordType: 'INDIVIDUAL', categoryId: leafCategory.id, date: '2026-01-01', clientId: 'c1' });

      expect(res.status).toBe(404);
    });

    it('leaf가 아닌 카테고리(상위 분류)에 입력 시도 — 400', async () => {
      vi.mocked(prisma.category.findUnique).mockResolvedValueOnce({
        ...leafCategory,
        isLeaf: false,
      } as never);

      const res = await request(adminApp)
        .post('/api/performance-records')
        .send({ recordType: 'INDIVIDUAL', categoryId: leafCategory.id, date: '2026-01-01', clientId: 'c1' });

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('leaf');
    });

    it('회계연도가 카테고리와 다르면 400', async () => {
      vi.mocked(prisma.category.findUnique).mockResolvedValueOnce({
        ...leafCategory,
        fiscalYear: 2025,
      } as never);

      const res = await request(adminApp)
        .post('/api/performance-records')
        .send({ recordType: 'INDIVIDUAL', categoryId: leafCategory.id, date: '2026-06-01', clientId: 'c1' });

      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/회계|2025|2026/);
    });
  });

  describe('instructor 권한 격리', () => {
    it('담당 외 카테고리에 입력 시도 — 403', async () => {
      vi.mocked(prisma.category.findUnique).mockResolvedValueOnce({
        ...leafCategory,
        assignedUserIds: ['other-uid'],
        allowNonAssigneeInput: false,
      } as never);

      const res = await request(instructorApp)
        .post('/api/performance-records')
        .send({ recordType: 'INDIVIDUAL', categoryId: leafCategory.id, date: '2026-01-01', clientId: 'c1' });

      expect(res.status).toBe(403);
    });

    it('allowNonAssigneeInput=true여도 담당 외 instructor는 현재 403 (미구현 기능 — TODO: 스키마 추가 후 활성화)', async () => {
      vi.mocked(prisma.category.findUnique).mockResolvedValueOnce({
        ...leafCategory,
        assignedUserIds: ['other-uid'],
        allowNonAssigneeInput: true,
      } as never);

      const res = await request(instructorApp)
        .post('/api/performance-records')
        .send({ recordType: 'INDIVIDUAL', categoryId: leafCategory.id, date: '2026-01-01', clientId: 'c1' });

      // allowNonAssigneeInput은 Category 스키마에 미추가 상태 → 현재는 403
      // TODO: schema.prisma에 allowNonAssigneeInput Boolean @default(false) 추가 후 201로 변경
      expect(res.status).toBe(403);
    });

    it('담당 카테고리는 정상 입력', async () => {
      vi.mocked(prisma.category.findUnique).mockResolvedValueOnce({
        ...leafCategory,
        assignedUserIds: ['inst-uid'],
      } as never);
      vi.mocked(prisma.performanceRecord.create).mockResolvedValueOnce({ id: 'rec1' } as never);

      const res = await request(instructorApp)
        .post('/api/performance-records')
        .send({ recordType: 'INDIVIDUAL', categoryId: leafCategory.id, date: '2026-01-01', clientId: 'c1' });

      expect(res.status).toBe(201);
    });
  });

  describe('teamLeader 팀 담당 사업 격리', () => {
    it('팀 담당(assignedTeamIds 포함) 사업은 정상 입력 (201)', async () => {
      vi.mocked(prisma.category.findUnique).mockResolvedValueOnce({
        ...leafCategory,
        assignedUserIds: [],
        assignedTeamIds: ['team-1'],
      } as never);
      vi.mocked(prisma.performanceRecord.create).mockResolvedValueOnce({ id: 'rec1' } as never);

      const res = await request(teamLeaderApp)
        .post('/api/performance-records')
        .send({ recordType: 'INDIVIDUAL', categoryId: leafCategory.id, date: '2026-01-01', clientId: 'c1' });

      expect(res.status).toBe(201);
    });

    it('다른 팀 담당 사업에 입력 시도 — 403', async () => {
      vi.mocked(prisma.category.findUnique).mockResolvedValueOnce({
        ...leafCategory,
        assignedUserIds: ['other-uid'],
        assignedTeamIds: ['other-team'],
      } as never);

      const res = await request(teamLeaderApp)
        .post('/api/performance-records')
        .send({ recordType: 'INDIVIDUAL', categoryId: leafCategory.id, date: '2026-01-01', clientId: 'c1' });

      expect(res.status).toBe(403);
    });
  });

  describe('ATTENDANCE 명단 검증', () => {
    it('명단(ProgramEnrollment)에 등록되지 않은 이용자는 400', async () => {
      vi.mocked(prisma.category.findUnique).mockResolvedValueOnce(leafCategory as never);
      vi.mocked(prisma.programEnrollment.findUnique).mockResolvedValueOnce(null);

      const res = await request(adminApp)
        .post('/api/performance-records')
        .send({ recordType: 'ATTENDANCE', categoryId: leafCategory.id, date: '2026-01-01', clientId: 'c1' });

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('명단');
    });

    it('명단에 등록된 이용자는 정상 처리 (201)', async () => {
      vi.mocked(prisma.category.findUnique).mockResolvedValueOnce(leafCategory as never);
      vi.mocked(prisma.programEnrollment.findUnique).mockResolvedValueOnce({ id: 'enr1' } as never);
      vi.mocked(prisma.performanceRecord.create).mockResolvedValueOnce({ id: 'rec1' } as never);

      const res = await request(adminApp)
        .post('/api/performance-records')
        .send({ recordType: 'ATTENDANCE', categoryId: leafCategory.id, date: '2026-01-01', clientId: 'c1' });

      expect(res.status).toBe(201);
    });
  });

  describe('중복 처리', () => {
    it('같은 이용자가 이미 등록된 INDIVIDUAL은 P2002 → 409 + 한국어 메시지', async () => {
      vi.mocked(prisma.category.findUnique).mockResolvedValueOnce(leafCategory as never);
      vi.mocked(prisma.performanceRecord.create).mockRejectedValueOnce({ code: 'P2002' });

      const res = await request(adminApp)
        .post('/api/performance-records')
        .send({ recordType: 'INDIVIDUAL', categoryId: leafCategory.id, date: '2026-01-01', clientId: 'c1' });

      expect(res.status).toBe(409);
      expect(res.body.error).toContain('이용자');
    });
  });

  describe('AGGREGATE 유형', () => {
    it('4칸 카운트만으로 정상 등록', async () => {
      vi.mocked(prisma.category.findUnique).mockResolvedValueOnce(leafCategory as never);
      vi.mocked(prisma.performanceRecord.create).mockResolvedValueOnce({ id: 'rec-agg' } as never);

      const res = await request(adminApp)
        .post('/api/performance-records')
        .send({
          recordType: 'AGGREGATE',
          categoryId: leafCategory.id,
          date: '2026-01-01',
          freeMaleCount: 5,
          freeFemaleCount: 7,
          paidMaleCount: 0,
          paidFemaleCount: 0,
        });

      expect(res.status).toBe(201);
      const createArg = vi.mocked(prisma.performanceRecord.create).mock.calls[0]?.[0] as {
        data: { recordType: string; freeMaleCount: number; clientId: null };
      };
      expect(createArg.data.recordType).toBe('AGGREGATE');
      expect(createArg.data.freeMaleCount).toBe(5);
      expect(createArg.data.clientId).toBeNull();
    });
  });

  describe('PARTNER 유형', () => {
    it('partnerId + headCount로 정상 등록', async () => {
      vi.mocked(prisma.category.findUnique).mockResolvedValueOnce(leafCategory as never);
      vi.mocked(prisma.performanceRecord.create).mockResolvedValueOnce({ id: 'rec-par' } as never);

      const res = await request(adminApp)
        .post('/api/performance-records')
        .send({
          recordType: 'PARTNER',
          categoryId: leafCategory.id,
          date: '2026-01-01',
          partnerId: 'partner-1',
          headCount: 30,
        });

      expect(res.status).toBe(201);
    });

    it('headCount가 0 이하면 Zod 거부 (400)', async () => {
      const res = await request(adminApp)
        .post('/api/performance-records')
        .send({
          recordType: 'PARTNER',
          categoryId: 'cat',
          date: '2026-01-01',
          partnerId: 'partner-1',
          headCount: 0,
        });

      expect(res.status).toBe(400);
    });
  });
});
