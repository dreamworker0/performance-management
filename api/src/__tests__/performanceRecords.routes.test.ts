import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

// ── Mocks ──────────────────────────────────────────────────────
vi.mock('../services/performanceBulkService.js', () => ({
  bulkCreateAggregate: vi.fn(),
  bulkCreateIndividual: vi.fn(),
  bulkCreatePartner: vi.fn(),
}));

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    category: { findUnique: vi.fn(), findMany: vi.fn(), findFirst: vi.fn() },
    performanceRecord: { create: vi.fn(), createMany: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), findFirst: vi.fn(), update: vi.fn(), updateMany: vi.fn(), delete: vi.fn() },
    auditLog: { create: vi.fn() },
    programEnrollment: { findUnique: vi.fn(), findMany: vi.fn() },
    // 참조 엔티티 기관 소속 검증용
    // (user.findUnique는 scopeCategoriesForRole의 `&& prisma.user` 가드가 참이 되면 호출되므로 함께 제공)
    client: { findFirst: vi.fn() },
    partnerOrganization: { findFirst: vi.fn() },
    user: { findFirst: vi.fn(), findMany: vi.fn(), findUnique: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));

import { bulkCreateAggregate, bulkCreateIndividual, bulkCreatePartner } from '../services/performanceBulkService.js';
import router from '../routes/performanceRecords.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';
import { resolveRolePermissions } from '../lib/pagePermissions.js';
import type { AdminPagePermissions } from '../lib/pagePermissions.js';
import type { Role } from '../middleware/auth.js';

// 라우터 자체만 마운트 + 인증 컨텍스트를 stub로 주입한다.
// (전역 authenticate 미들웨어를 우회 — 실제 토큰 검증은 단위 테스트에서 제외)
function makeApp(opts: {
  role: Role; uid: string; organizationId: string | null; teamId?: string | null;
  pagePermissions?: AdminPagePermissions;
}) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    // authenticate와 동일하게 역할 기본 권한을 해석해 주입 (라우터의 페이지 게이트가 이를 읽는다)
    const pagePermissions = opts.pagePermissions ?? resolveRolePermissions(opts.role, null, null);
    Object.assign(req, { ...opts, pagePermissions });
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
const employeeApp = makeApp({ role: 'employee', uid: 'emp-uid', organizationId: 'org1' });

// 카테고리 mock 데이터 — 실제 Prisma Category 형태와 호환되는 부분 객체.
const leafCategory = {
  id: 'cat-leaf',
  organizationId: 'org1',
  isLeaf: true,
  fiscalYear: 2026,
  assignedUserIds: [] as string[],
  assignedTeamIds: [] as string[],
  instructorUserIds: [] as string[],
  allowNonAssigneeInput: false,
};

beforeEach(() => {
  vi.mocked(prisma.category.findMany).mockReset();
  vi.mocked(prisma.category.findFirst).mockReset();
  vi.mocked(prisma.performanceRecord.create).mockReset();
  vi.mocked(prisma.performanceRecord.createMany).mockReset();
  vi.mocked(prisma.performanceRecord.findMany).mockReset();
  vi.mocked(prisma.performanceRecord.findFirst).mockReset();
  vi.mocked(prisma.performanceRecord.update).mockReset();
  vi.mocked(prisma.performanceRecord.updateMany).mockReset();
  vi.mocked(prisma.$transaction).mockReset();
  vi.mocked(prisma.performanceRecord.delete).mockReset();
  vi.mocked(prisma.programEnrollment.findUnique).mockReset();
  vi.mocked(prisma.programEnrollment.findMany).mockReset();
  vi.mocked(prisma.client.findFirst).mockReset();
  vi.mocked(prisma.partnerOrganization.findFirst).mockReset();
  vi.mocked(prisma.user.findFirst).mockReset();
  vi.mocked(prisma.user.findMany).mockReset();
  vi.mocked(prisma.user.findUnique).mockReset();
  vi.mocked(bulkCreateAggregate).mockReset();
  vi.mocked(bulkCreateIndividual).mockReset();
  vi.mocked(bulkCreatePartner).mockReset();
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
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(null);

      const res = await request(adminApp)
        .post('/api/performance-records')
        .send({ recordType: 'INDIVIDUAL', categoryId: 'missing', date: '2026-01-01', clientId: 'c1' });

      expect(res.status).toBe(404);
    });

    it('다른 기관의 카테고리에 입력 시도 — 404 (기관 격리)', async () => {
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({
        ...leafCategory,
        organizationId: 'org-OTHER',
      } as never);

      const res = await request(adminApp)
        .post('/api/performance-records')
        .send({ recordType: 'INDIVIDUAL', categoryId: leafCategory.id, date: '2026-01-01', clientId: 'c1' });

      expect(res.status).toBe(404);
    });

    it('leaf가 아닌 카테고리(상위 분류)에 입력 시도 — 400', async () => {
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({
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
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({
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
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({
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
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({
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
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({
        ...leafCategory,
        assignedUserIds: ['inst-uid'],
      } as never);
      vi.mocked(prisma.client.findFirst).mockResolvedValueOnce({ id: 'c1' } as never);
      vi.mocked(prisma.performanceRecord.create).mockResolvedValueOnce({ id: 'rec1' } as never);

      const res = await request(instructorApp)
        .post('/api/performance-records')
        .send({ recordType: 'INDIVIDUAL', categoryId: leafCategory.id, date: '2026-01-01', clientId: 'c1' });

      expect(res.status).toBe(201);
    });

    it('강사 명단(instructorUserIds)에 포함된 강사는 정상 입력', async () => {
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({
        ...leafCategory,
        instructorUserIds: ['inst-uid'],
      } as never);
      vi.mocked(prisma.client.findFirst).mockResolvedValueOnce({ id: 'c1' } as never);
      vi.mocked(prisma.performanceRecord.create).mockResolvedValueOnce({ id: 'rec1' } as never);

      const res = await request(instructorApp)
        .post('/api/performance-records')
        .send({ recordType: 'INDIVIDUAL', categoryId: leafCategory.id, date: '2026-01-01', clientId: 'c1' });

      expect(res.status).toBe(201);
    });

    it('강사 명단이 있으면 명단 외 instructor는 미지정 사업으로 보지 않는다 — 403', async () => {
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({
        ...leafCategory,
        instructorUserIds: ['other-instructor'],
      } as never);

      const res = await request(instructorApp)
        .post('/api/performance-records')
        .send({ recordType: 'INDIVIDUAL', categoryId: leafCategory.id, date: '2026-01-01', clientId: 'c1' });

      expect(res.status).toBe(403);
      expect(vi.mocked(prisma.performanceRecord.create)).not.toHaveBeenCalled();
    });
  });

  describe('employee 권한 격리', () => {
    // 회귀 지점: employee는 담당 검사에서 아예 빠져 있어, 화면에는 안 보이는(myScope로 좁혀진)
    // 남의 담당 사업에도 API로는 실적을 넣을 수 있었다.
    it('남에게 배정된 사업에 입력 시도 — 403', async () => {
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({
        ...leafCategory,
        assignedUserIds: ['other-uid'],
      } as never);

      const res = await request(employeeApp)
        .post('/api/performance-records')
        .send({ recordType: 'INDIVIDUAL', categoryId: leafCategory.id, date: '2026-01-01', clientId: 'c1' });

      expect(res.status).toBe(403);
    });

    it('다른 팀에 배정된 사업도 403', async () => {
      vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ teamId: null } as never);
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({
        ...leafCategory,
        assignedTeamIds: ['team-9'],
      } as never);

      const res = await request(employeeApp)
        .post('/api/performance-records')
        .send({ recordType: 'INDIVIDUAL', categoryId: leafCategory.id, date: '2026-01-01', clientId: 'c1' });

      expect(res.status).toBe(403);
    });

    it('담당 미지정 사업은 그대로 입력된다 (미지정 = 전원 허용)', async () => {
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({ ...leafCategory } as never);
      vi.mocked(prisma.client.findFirst).mockResolvedValueOnce({ id: 'c1' } as never);
      vi.mocked(prisma.performanceRecord.create).mockResolvedValueOnce({ id: 'rec1' } as never);
      vi.mocked(prisma.performanceRecord.findFirst).mockResolvedValueOnce(null as never);

      const res = await request(employeeApp)
        .post('/api/performance-records')
        .send({ recordType: 'INDIVIDUAL', categoryId: leafCategory.id, date: '2026-01-01', clientId: 'c1' });

      expect(res.status).toBe(201);
    });

    it('본인이 담당인 사업은 정상 입력', async () => {
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({
        ...leafCategory,
        assignedUserIds: ['emp-uid'],
      } as never);
      vi.mocked(prisma.client.findFirst).mockResolvedValueOnce({ id: 'c1' } as never);
      vi.mocked(prisma.performanceRecord.create).mockResolvedValueOnce({ id: 'rec1' } as never);
      vi.mocked(prisma.performanceRecord.findFirst).mockResolvedValueOnce(null as never);

      const res = await request(employeeApp)
        .post('/api/performance-records')
        .send({ recordType: 'INDIVIDUAL', categoryId: leafCategory.id, date: '2026-01-01', clientId: 'c1' });

      expect(res.status).toBe(201);
    });

    it('관리자는 남에게 배정된 사업에도 그대로 입력할 수 있다', async () => {
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({
        ...leafCategory,
        assignedUserIds: ['other-uid'],
      } as never);
      vi.mocked(prisma.client.findFirst).mockResolvedValueOnce({ id: 'c1' } as never);
      vi.mocked(prisma.performanceRecord.create).mockResolvedValueOnce({ id: 'rec1' } as never);
      vi.mocked(prisma.performanceRecord.findFirst).mockResolvedValueOnce(null as never);

      const res = await request(adminApp)
        .post('/api/performance-records')
        .send({ recordType: 'INDIVIDUAL', categoryId: leafCategory.id, date: '2026-01-01', clientId: 'c1' });

      expect(res.status).toBe(201);
    });
  });

  describe('teamLeader 팀 담당 사업 격리', () => {
    it('팀 담당(assignedTeamIds 포함) 사업은 정상 입력 (201)', async () => {
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({
        ...leafCategory,
        assignedUserIds: [],
        assignedTeamIds: ['team-1'],
      } as never);
      vi.mocked(prisma.client.findFirst).mockResolvedValueOnce({ id: 'c1' } as never);
      vi.mocked(prisma.performanceRecord.create).mockResolvedValueOnce({ id: 'rec1' } as never);

      const res = await request(teamLeaderApp)
        .post('/api/performance-records')
        .send({ recordType: 'INDIVIDUAL', categoryId: leafCategory.id, date: '2026-01-01', clientId: 'c1' });

      expect(res.status).toBe(201);
    });

    it('다른 팀 담당 사업에 입력 시도 — 403', async () => {
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({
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
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(leafCategory as never);
      vi.mocked(prisma.programEnrollment.findUnique).mockResolvedValueOnce(null);

      const res = await request(adminApp)
        .post('/api/performance-records')
        .send({ recordType: 'ATTENDANCE', categoryId: leafCategory.id, date: '2026-01-01', clientId: 'c1' });

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('명단');
    });

    it('명단에 등록된 이용자는 정상 처리 (201)', async () => {
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(leafCategory as never);
      vi.mocked(prisma.programEnrollment.findUnique).mockResolvedValueOnce({ id: 'enr1' } as never);
      vi.mocked(prisma.client.findFirst).mockResolvedValueOnce({ id: 'c1' } as never);
      vi.mocked(prisma.performanceRecord.create).mockResolvedValueOnce({ id: 'rec1' } as never);

      const res = await request(adminApp)
        .post('/api/performance-records')
        .send({ recordType: 'ATTENDANCE', categoryId: leafCategory.id, date: '2026-01-01', clientId: 'c1' });

      expect(res.status).toBe(201);
    });
  });

  describe('중복 처리', () => {
    it('같은 이용자가 이미 등록된 INDIVIDUAL은 P2002 → 409 + 한국어 메시지', async () => {
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(leafCategory as never);
      vi.mocked(prisma.client.findFirst).mockResolvedValueOnce({ id: 'c1' } as never);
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
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(leafCategory as never);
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

    it('성별 미상 인원을 무료·유료별로 저장하고, 안 보내면 0이다', async () => {
      const body = { recordType: 'AGGREGATE', categoryId: leafCategory.id, date: '2026-01-01' };
      const post = (extra: object) => {
        vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(leafCategory as never);
        vi.mocked(prisma.performanceRecord.create).mockResolvedValueOnce({ id: 'rec-agg' } as never);
        return request(adminApp).post('/api/performance-records').send({ ...body, ...extra });
      };

      expect((await post({ freeUnknownCount: 12, paidUnknownCount: 3 })).status).toBe(201);
      expect((await post({})).status).toBe(201);
      const saved = vi.mocked(prisma.performanceRecord.create).mock.calls.slice(-2).map((c) => c[0].data);
      expect(saved[0]).toMatchObject({ freeUnknownCount: 12, paidUnknownCount: 3 });
      expect(saved[1]).toMatchObject({ freeUnknownCount: 0, paidUnknownCount: 0 });
    });
  });

  describe('PARTNER 유형', () => {
    it('partnerId + headCount로 정상 등록', async () => {
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(leafCategory as never);
      vi.mocked(prisma.partnerOrganization.findFirst).mockResolvedValueOnce({ id: 'partner-1' } as never);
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

  describe('참조 엔티티 기관 격리 (clientId/partnerId/participantUserId)', () => {
    it('타 기관 이용자(clientId)로 INDIVIDUAL 등록 시도 — 404', async () => {
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(leafCategory as never);
      vi.mocked(prisma.client.findFirst).mockResolvedValueOnce(null); // 같은 기관에 없음

      const res = await request(adminApp)
        .post('/api/performance-records')
        .send({ recordType: 'INDIVIDUAL', categoryId: leafCategory.id, date: '2026-01-01', clientId: 'c-other-org' });

      expect(res.status).toBe(404);
      expect(res.body.error).toContain('이용자');
      expect(vi.mocked(prisma.performanceRecord.create)).not.toHaveBeenCalled();
    });

    it('타 기관 단체(partnerId)로 PARTNER 등록 시도 — 404', async () => {
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(leafCategory as never);
      vi.mocked(prisma.partnerOrganization.findFirst).mockResolvedValueOnce(null);

      const res = await request(adminApp)
        .post('/api/performance-records')
        .send({ recordType: 'PARTNER', categoryId: leafCategory.id, date: '2026-01-01', partnerId: 'p-other-org', headCount: 10 });

      expect(res.status).toBe(404);
      expect(res.body.error).toContain('단체');
      expect(vi.mocked(prisma.performanceRecord.create)).not.toHaveBeenCalled();
    });

    it('타 기관 직원(participantUserId)으로 STAFF 등록 시도 — 404', async () => {
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(leafCategory as never);
      vi.mocked(prisma.user.findFirst).mockResolvedValueOnce(null);

      const res = await request(adminApp)
        .post('/api/performance-records')
        .send({ recordType: 'STAFF', categoryId: leafCategory.id, date: '2026-01-01', participantUserId: 'u-other-org' });

      expect(res.status).toBe(404);
      expect(res.body.error).toContain('직원');
      expect(vi.mocked(prisma.performanceRecord.create)).not.toHaveBeenCalled();
    });

    it('같은 기관 이용자면 정상 등록 (201) — 회귀', async () => {
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(leafCategory as never);
      vi.mocked(prisma.client.findFirst).mockResolvedValueOnce({ id: 'c1' } as never);
      vi.mocked(prisma.performanceRecord.create).mockResolvedValueOnce({ id: 'rec1' } as never);

      const res = await request(adminApp)
        .post('/api/performance-records')
        .send({ recordType: 'INDIVIDUAL', categoryId: leafCategory.id, date: '2026-01-01', clientId: 'c1' });

      expect(res.status).toBe(201);
    });
  });
});

// GET /api/performance-records
describe('GET /api/performance-records', () => {
  it('organizationId가 없으면 403', async () => {
    const app = makeApp({ role: 'admin', uid: 'x', organizationId: null });
    const res = await request(app).get('/api/performance-records');
    expect(res.status).toBe(403);
  });

  it('기본 조회 성공 (200) 및 findMany 파라미터 검증', async () => {
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([]);

    const res = await request(adminApp).get('/api/performance-records?categoryId=cat1&recordType=INDIVIDUAL');
    
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
    
    const callArgs = vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]?.[0] as never;
    expect(callArgs.where.organizationId).toBe('org1');
    expect(callArgs.where.categoryId).toBe('cat1');
    expect(callArgs.where.recordType).toBe('INDIVIDUAL');
  });

  it('instructor 조회 시 담당 카테고리만 필터링 (scopeCategoriesForRole 검증)', async () => {
    // instructor 스코프: findMany 두 번 호출 (자식 leaf, 부모 등)
    vi.mocked(prisma.category.findMany)
      .mockResolvedValueOnce([{ id: 'cat-inst', path: '/2026/cat-inst', fiscalYear: 2026 }] as never)
      .mockResolvedValueOnce([{ id: 'anc-inst' }] as never);
      
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([]);

    const res = await request(instructorApp).get('/api/performance-records');
    expect(res.status).toBe(200);

    const callArgs = vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]?.[0] as never;
    expect(callArgs.where.categoryId).toEqual({ in: ['cat-inst', 'anc-inst'] });
  });

  it('mode=light일 때 select 쿼리가 적용되는지 검증', async () => {
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([]);

    const res = await request(adminApp).get('/api/performance-records?mode=light');
    expect(res.status).toBe(200);

    const callArgs = vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]?.[0] as never;
    expect(callArgs.select).toBeDefined();
    expect(callArgs.include).toBeUndefined();
  });
});

// POST /bulk (ATTENDANCE / STAFF)
describe('POST /api/performance-records/bulk', () => {
  it('ATTENDANCE 일괄 등록 시 명단에 없는 이용자는 스킵', async () => {
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(leafCategory as never);
    // enrolled return only c1
    vi.mocked(prisma.programEnrollment.findMany).mockResolvedValueOnce([{ clientId: 'c1' }] as never);
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([] as never); // 겹치는 실적 없음
    vi.mocked(prisma.performanceRecord.createMany).mockResolvedValueOnce({ count: 1 } as never);

    const res = await request(adminApp)
      .post('/api/performance-records/bulk')
      .send({
        recordType: 'ATTENDANCE',
        categoryId: leafCategory.id,
        date: '2026-01-01',
        session: 1,
        entries: [{ clientId: 'c1' }, { clientId: 'c2' }], // c2 should be skipped
      });

    expect(res.status).toBe(201);
    expect(res.body.requested).toBe(2);
    expect(res.body.added).toBe(1);
    expect(res.body.skipped).toBe(1);

    const callArgs = vi.mocked(prisma.performanceRecord.createMany).mock.calls[0]?.[0] as never;
    expect(callArgs.data.length).toBe(1);
    expect(callArgs.data[0].clientId).toBe('c1');
  });

  it('STAFF 일괄 등록 정상', async () => {
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(leafCategory as never);
    // 두 직원 모두 같은 기관 소속
    vi.mocked(prisma.user.findMany).mockResolvedValueOnce([{ id: 'u1' }, { id: 'u2' }] as never);
    vi.mocked(prisma.performanceRecord.createMany).mockResolvedValueOnce({ count: 2 } as never);

    const res = await request(adminApp)
      .post('/api/performance-records/bulk')
      .send({
        recordType: 'STAFF',
        categoryId: leafCategory.id,
        date: '2026-01-01',
        session: 1,
        entries: [{ participantUserId: 'u1' }, { participantUserId: 'u2' }],
      });

    expect(res.status).toBe(201);
    expect(res.body.added).toBe(2);
    expect(res.body.skipped).toBe(0);
  });

  it('STAFF 일괄 등록 시 타 기관 직원(participantUserId)은 스킵 (기관 격리)', async () => {
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(leafCategory as never);
    // u1만 같은 기관 소속, u2는 타 기관 → 조회 결과에서 제외됨
    vi.mocked(prisma.user.findMany).mockResolvedValueOnce([{ id: 'u1' }] as never);
    vi.mocked(prisma.performanceRecord.createMany).mockResolvedValueOnce({ count: 1 } as never);

    const res = await request(adminApp)
      .post('/api/performance-records/bulk')
      .send({
        recordType: 'STAFF',
        categoryId: leafCategory.id,
        date: '2026-01-01',
        session: 1,
        entries: [{ participantUserId: 'u1' }, { participantUserId: 'u2' }],
      });

    expect(res.status).toBe(201);
    expect(res.body.requested).toBe(2);
    expect(res.body.added).toBe(1);
    expect(res.body.skipped).toBe(1);

    const callArgs = vi.mocked(prisma.performanceRecord.createMany).mock.calls[0]?.[0] as never as {
      data: { participantUserId: string }[];
    };
    expect(callArgs.data.length).toBe(1);
    expect(callArgs.data[0]!.participantUserId).toBe('u1');
  });
});

// POST /bulk-aggregate
describe('POST /api/performance-records/bulk-aggregate', () => {
  it('성공 시 201', async () => {
    vi.mocked(bulkCreateAggregate).mockResolvedValueOnce({ ok: true, added: 1, requested: 1, errors: [] });
    
    const res = await request(adminApp)
      .post('/api/performance-records/bulk-aggregate')
      .send({
        rows: [{ categoryId: leafCategory.id, date: '2026-01-01' }]
      });

    expect(res.status).toBe(201);
    expect(res.body.added).toBe(1);
  });

  it('실패 시 400 + 첫 에러 메시지', async () => {
    vi.mocked(bulkCreateAggregate).mockResolvedValueOnce({ 
      ok: false, added: 0, requested: 1, errors: [{ row: 1, message: 'some error' }] 
    });
    
    const res = await request(adminApp)
      .post('/api/performance-records/bulk-aggregate')
      .send({
        rows: [{ categoryId: leafCategory.id, date: '2026-01-01' }]
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('some error');
  });
});

// POST /bulk-individual
describe('POST /api/performance-records/bulk-individual', () => {
  it('성공 시 201', async () => {
    vi.mocked(bulkCreateIndividual).mockResolvedValueOnce({ ok: true, added: 1, requested: 1, errors: [] });
    
    const res = await request(adminApp)
      .post('/api/performance-records/bulk-individual')
      .send({
        rows: [{ categoryId: leafCategory.id, date: '2026-01-01', clientNumber: '123' }]
      });

    expect(res.status).toBe(201);
  });
});

// 행 단위 검증 — "입력값이 올바르지 않습니다."만 돌려주면 1,600행 중 어디가 문제인지 알 수 없다.
describe('일괄 등록 — 어느 행 어느 칸이 틀렸는지 알려준다', () => {
  it('틀린 행 번호와 필드명을 메시지에 담는다', async () => {
    const res = await request(adminApp)
      .post('/api/performance-records/bulk-individual')
      .send({
        rows: [
          { categoryId: leafCategory.id, date: '2026-01-01', clientName: '홍길동' },
          { categoryId: leafCategory.id, date: '날짜아님', clientName: '김철수' },
        ],
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('2번째 행');
    expect(res.body.error).toContain('date');
    expect(bulkCreateIndividual).not.toHaveBeenCalled();
  });

  it('rowOffset을 받으면 전체 기준 행 번호로 센다', async () => {
    const res = await request(adminApp)
      .post('/api/performance-records/bulk-individual')
      .send({
        rowOffset: 800,
        rows: [{ categoryId: leafCategory.id, date: '날짜아님', clientName: '홍길동' }],
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('801번째 행');
  });

  it('rowOffset은 서비스에도 전달된다 — 중복 안내의 행 번호가 전체 기준이 되어야 한다', async () => {
    vi.mocked(bulkCreateIndividual).mockResolvedValueOnce({ ok: true, added: 1, requested: 1, errors: [] });

    await request(adminApp)
      .post('/api/performance-records/bulk-individual')
      .send({
        rowOffset: 400,
        rows: [{ categoryId: leafCategory.id, date: '2026-01-01', clientName: '홍길동' }],
      });

    expect(vi.mocked(bulkCreateIndividual).mock.calls[0]![0].rowOffset).toBe(400);
  });

  it('이용자번호·이름이 모두 없으면 그 행을 짚어 준다', async () => {
    const res = await request(adminApp)
      .post('/api/performance-records/bulk-individual')
      .send({ rows: [{ categoryId: leafCategory.id, date: '2026-01-01' }] });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('1번째 행');
    expect(res.body.error).toContain('이용자번호 또는 이름');
  });

  it('상한(500행)을 넘으면 행 오류가 아니라 봉투 검증에서 막힌다', async () => {
    const rows = Array.from({ length: 501 }, () => ({
      categoryId: leafCategory.id, date: '2026-01-01', clientName: '홍길동',
    }));
    const res = await request(adminApp)
      .post('/api/performance-records/bulk-individual')
      .send({ rows });

    expect(res.status).toBe(400);
    expect(bulkCreateIndividual).not.toHaveBeenCalled();
  });
});

// POST /bulk-partner
describe('POST /api/performance-records/bulk-partner', () => {
  it('성공 시 201', async () => {
    vi.mocked(bulkCreatePartner).mockResolvedValueOnce({ ok: true, added: 1, requested: 1, errors: [] });
    
    const res = await request(adminApp)
      .post('/api/performance-records/bulk-partner')
      .send({
        rows: [{ categoryId: leafCategory.id, date: '2026-01-01', partnerName: '단1', headCount: 10 }]
      });

    expect(res.status).toBe(201);
  });
});

// PATCH /:id
describe('PATCH /api/performance-records/:id', () => {
  const existingRecord = {
    id: 'rec1',
    organizationId: 'org1',
    categoryId: 'cat-leaf',
    createdById: 'inst-uid',
  };

  it('존재하지 않는 실적이면 404', async () => {
    vi.mocked(prisma.performanceRecord.findFirst).mockResolvedValueOnce(null);
    const res = await request(adminApp).patch('/api/performance-records/rec1').send({ note: 'mod' });
    expect(res.status).toBe(404);
  });

  it('다른 기관의 실적이면 404 (보안 격리)', async () => {
    vi.mocked(prisma.performanceRecord.findFirst).mockResolvedValueOnce({
      ...existingRecord,
      organizationId: 'org2',
    } as never);
    const res = await request(adminApp).patch('/api/performance-records/rec1').send({ note: 'mod' });
    expect(res.status).toBe(404);
  });

  it('admin은 타인의 실적 수정 가능', async () => {
    vi.mocked(prisma.performanceRecord.findFirst).mockResolvedValueOnce(existingRecord as never);
    vi.mocked(prisma.performanceRecord.update).mockResolvedValueOnce({ ...existingRecord, note: 'mod' } as never);

    const res = await request(adminApp).patch('/api/performance-records/rec1').send({ note: 'mod' });
    expect(res.status).toBe(200);
  });

  it('instructor는 본인이 작성한 실적이며, 현재 본인 담당 카테고리일 때만 수정 가능', async () => {
    // 1. checkCategoryAccess 에서 카테고리 권한 체크 (findFirst)
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({
      ...leafCategory,
      assignedUserIds: ['inst-uid'],
      instructorUserIds: [],
    } as never);
    
    // 2. 실적 조회
    vi.mocked(prisma.performanceRecord.findFirst).mockResolvedValueOnce(existingRecord as never);
    vi.mocked(prisma.performanceRecord.update).mockResolvedValueOnce({ ...existingRecord, note: 'mod' } as never);

    const res = await request(instructorApp).patch('/api/performance-records/rec1').send({ note: 'mod' });
    expect(res.status).toBe(200);
  });

  it('날짜·사업을 함께 바꾸면 대상 사업으로 검증하고 반영한다', async () => {
    vi.mocked(prisma.performanceRecord.findFirst).mockResolvedValueOnce({
      ...existingRecord,
      recordType: 'INDIVIDUAL',
      date: new Date('2026-03-01T00:00:00Z'),
      clientId: 'client-1',
    } as never);
    // assertValidCategory — 옮겨 갈 사업 조회
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({ ...leafCategory, id: 'cat-other' } as never);
    vi.mocked(prisma.performanceRecord.update).mockResolvedValueOnce({ ...existingRecord } as never);

    const res = await request(adminApp)
      .patch('/api/performance-records/rec1')
      .send({ categoryId: 'cat-other', date: '2026-05-02', session: 3 });

    expect(res.status).toBe(200);
    const call = vi.mocked(prisma.performanceRecord.update).mock.calls[0]![0] as {
      data: { categoryId: string; date: Date; session: number };
    };
    expect(call.data.categoryId).toBe('cat-other');
    expect(call.data.date).toEqual(new Date('2026-05-02'));
    expect(call.data.session).toBe(3);
  });

  it('회계연도가 다른 날짜로 옮기면 400', async () => {
    vi.mocked(prisma.performanceRecord.findFirst).mockResolvedValueOnce({
      ...existingRecord,
      recordType: 'INDIVIDUAL',
      date: new Date('2026-03-01T00:00:00Z'),
    } as never);
    // 사업은 2026년도 트리 — 2025년 일자로는 입력할 수 없다
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(leafCategory as never);

    const res = await request(adminApp)
      .patch('/api/performance-records/rec1')
      .send({ date: '2025-05-02' });

    expect(res.status).toBe(400);
  });

  it('사업 단위(leaf)가 아닌 사업으로는 옮길 수 없다 (400)', async () => {
    vi.mocked(prisma.performanceRecord.findFirst).mockResolvedValueOnce({
      ...existingRecord,
      recordType: 'INDIVIDUAL',
      date: new Date('2026-03-01T00:00:00Z'),
    } as never);
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({ ...leafCategory, isLeaf: false } as never);

    const res = await request(adminApp)
      .patch('/api/performance-records/rec1')
      .send({ categoryId: 'cat-parent' });

    expect(res.status).toBe(400);
  });

  it('타 기관 사업으로는 옮길 수 없다 (404 — organizationId 격리)', async () => {
    vi.mocked(prisma.performanceRecord.findFirst).mockResolvedValueOnce({
      ...existingRecord,
      recordType: 'INDIVIDUAL',
      date: new Date('2026-03-01T00:00:00Z'),
    } as never);
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({ ...leafCategory, organizationId: 'org2' } as never);

    const res = await request(adminApp)
      .patch('/api/performance-records/rec1')
      .send({ categoryId: 'cat-other-org' });

    expect(res.status).toBe(404);
  });

  it('출석 실적을 명단에 없는 사업으로 옮기면 400', async () => {
    vi.mocked(prisma.performanceRecord.findFirst).mockResolvedValueOnce({
      ...existingRecord,
      recordType: 'ATTENDANCE',
      date: new Date('2026-03-01T00:00:00Z'),
      clientId: 'client-1',
    } as never);
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({ ...leafCategory, id: 'cat-other' } as never);
    vi.mocked(prisma.programEnrollment.findUnique).mockResolvedValueOnce(null);

    const res = await request(adminApp)
      .patch('/api/performance-records/rec1')
      .send({ categoryId: 'cat-other' });

    expect(res.status).toBe(400);
  });

  it('같은 사업·날짜·회차가 이미 있으면 409', async () => {
    vi.mocked(prisma.performanceRecord.findFirst).mockResolvedValueOnce({
      ...existingRecord,
      recordType: 'INDIVIDUAL',
      date: new Date('2026-03-01T00:00:00Z'),
    } as never);
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(leafCategory as never);
    vi.mocked(prisma.performanceRecord.update).mockRejectedValueOnce(
      Object.assign(new Error('unique'), { code: 'P2002' }),
    );

    const res = await request(adminApp)
      .patch('/api/performance-records/rec1')
      .send({ date: '2026-03-02' });

    expect(res.status).toBe(409);
  });

  it('날짜·사업을 건드리지 않으면 사업을 다시 조회하지 않는다', async () => {
    vi.mocked(prisma.performanceRecord.findFirst).mockResolvedValueOnce(existingRecord as never);
    vi.mocked(prisma.performanceRecord.update).mockResolvedValueOnce({ ...existingRecord, note: 'mod' } as never);

    const res = await request(adminApp).patch('/api/performance-records/rec1').send({ note: 'mod' });

    expect(res.status).toBe(200);
    expect(prisma.category.findFirst).not.toHaveBeenCalled();
  });

  it('instructor가 남이 쓴 실적 수정 시 403', async () => {
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({
      ...leafCategory,
      assignedUserIds: ['inst-uid'],
      instructorUserIds: [],
    } as never);
    vi.mocked(prisma.performanceRecord.findFirst).mockResolvedValueOnce({
      ...existingRecord,
      createdById: 'other-uid',
    } as never);

    const res = await request(instructorApp).patch('/api/performance-records/rec1').send({ note: 'mod' });
    expect(res.status).toBe(403);
  });
});

// DELETE /:id
describe('DELETE /api/performance-records/:id', () => {
  const existingRecord = {
    id: 'rec1',
    organizationId: 'org1',
    categoryId: 'cat-leaf',
    createdById: 'inst-uid',
  };

  it('존재하지 않는 실적이면 404', async () => {
    vi.mocked(prisma.performanceRecord.findFirst).mockResolvedValueOnce(null);
    const res = await request(adminApp).delete('/api/performance-records/rec1');
    expect(res.status).toBe(404);
  });

  it('정상 삭제 처리 (204)', async () => {
    vi.mocked(prisma.performanceRecord.findFirst).mockResolvedValueOnce(existingRecord as never);
    // soft delete → delete가 아니라 update(deletedAt)를 호출한다
    vi.mocked(prisma.performanceRecord.update).mockResolvedValueOnce({ ...existingRecord, deletedAt: new Date() } as never);

    const res = await request(adminApp).delete('/api/performance-records/rec1');
    expect(res.status).toBe(204);
    expect(vi.mocked(prisma.performanceRecord.update)).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ deletedAt: expect.any(Date) }) }),
    );
    expect(vi.mocked(prisma.performanceRecord.delete)).not.toHaveBeenCalled();
  });
});

// POST /bulk-delete
describe('POST /api/performance-records/bulk-delete', () => {
  const rows = [
    { id: 'rec1', organizationId: 'org1', categoryId: 'cat-leaf', createdById: 'inst-uid' },
    { id: 'rec2', organizationId: 'org1', categoryId: 'cat-leaf', createdById: 'other-uid' },
  ];

  it('ids가 비어 있으면 400', async () => {
    const res = await request(adminApp).post('/api/performance-records/bulk-delete').send({ ids: [] });
    expect(res.status).toBe(400);
  });

  it('선택한 실적을 soft delete하고 건수를 돌려준다', async () => {
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce(rows as never);
    vi.mocked(prisma.performanceRecord.updateMany).mockResolvedValueOnce({ count: 2 } as never);

    const res = await request(adminApp)
      .post('/api/performance-records/bulk-delete')
      .send({ ids: ['rec1', 'rec2'] });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ deleted: 2, requested: 2, skipped: [] });
    // 하드 삭제가 아니라 deletedAt 갱신이어야 한다
    expect(vi.mocked(prisma.performanceRecord.updateMany)).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ deletedAt: expect.any(Date) }) }),
    );
    expect(vi.mocked(prisma.performanceRecord.delete)).not.toHaveBeenCalled();
  });

  it('타 기관·이미 삭제된 id는 skipped로 돌려준다', async () => {
    // 조회 결과에 없는 id = 내 기관에 없거나 이미 지워진 실적
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([rows[0]] as never);
    vi.mocked(prisma.performanceRecord.updateMany).mockResolvedValueOnce({ count: 1 } as never);

    const res = await request(adminApp)
      .post('/api/performance-records/bulk-delete')
      .send({ ids: ['rec1', 'other-org-rec'] });

    expect(res.status).toBe(200);
    expect(res.body.deleted).toBe(1);
    expect(res.body.skipped).toEqual([
      { id: 'other-org-rec', reason: '실적을 찾을 수 없습니다.' },
    ]);
    // 못 찾은 id가 updateMany 대상에 섞이면 타 기관 데이터를 지울 수 있다
    expect(vi.mocked(prisma.performanceRecord.updateMany)).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: { in: ['rec1'] }, organizationId: 'org1' }),
      }),
    );
  });

  it('employee는 본인이 작성한 실적만 지워지고 나머지는 사유와 함께 남는다', async () => {
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([
      { id: 'rec1', organizationId: 'org1', categoryId: 'cat-leaf', createdById: 'emp-uid' },
      { id: 'rec2', organizationId: 'org1', categoryId: 'cat-leaf', createdById: 'someone-else' },
    ] as never);
    // employee도 담당 사업 범위를 보므로 사업 조회가 따라온다. 미지정 사업은 누구나 접근 가능.
    vi.mocked(prisma.category.findMany).mockResolvedValueOnce([
      { id: 'cat-leaf', assignedUserIds: [], assignedTeamIds: [], instructorUserIds: [] },
    ] as never);
    vi.mocked(prisma.performanceRecord.updateMany).mockResolvedValueOnce({ count: 1 } as never);

    const res = await request(employeeApp)
      .post('/api/performance-records/bulk-delete')
      .send({ ids: ['rec1', 'rec2'] });

    expect(res.status).toBe(200);
    expect(res.body.deleted).toBe(1);
    expect(res.body.skipped).toEqual([
      { id: 'rec2', reason: '본인이 작성한 실적만 삭제할 수 있습니다.' },
    ]);
  });

  it('instructor는 담당 사업이 아닌 실적을 건너뛴다', async () => {
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([
      { id: 'rec1', organizationId: 'org1', categoryId: 'cat-mine', createdById: 'inst-uid' },
      { id: 'rec2', organizationId: 'org1', categoryId: 'cat-other', createdById: 'inst-uid' },
    ] as never);
    // cat-mine은 본인 담당, cat-other는 다른 사람 담당
    vi.mocked(prisma.category.findMany).mockResolvedValueOnce([
      { id: 'cat-mine', assignedUserIds: ['inst-uid'], assignedTeamIds: [], instructorUserIds: [] },
      { id: 'cat-other', assignedUserIds: ['someone'], assignedTeamIds: [], instructorUserIds: [] },
    ] as never);
    vi.mocked(prisma.performanceRecord.updateMany).mockResolvedValueOnce({ count: 1 } as never);

    const res = await request(instructorApp)
      .post('/api/performance-records/bulk-delete')
      .send({ ids: ['rec1', 'rec2'] });

    expect(res.status).toBe(200);
    expect(res.body.deleted).toBe(1);
    expect(res.body.skipped).toEqual([
      { id: 'rec2', reason: '담당 사업의 실적만 삭제할 수 있습니다.' },
    ]);
  });

  it('지울 수 있는 건이 하나도 없으면 updateMany를 부르지 않는다', async () => {
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([] as never);

    const res = await request(adminApp)
      .post('/api/performance-records/bulk-delete')
      .send({ ids: ['nope'] });

    expect(res.status).toBe(200);
    expect(res.body.deleted).toBe(0);
    expect(vi.mocked(prisma.performanceRecord.updateMany)).not.toHaveBeenCalled();
  });
});

// POST /bulk-update — 일괄 수정
// 출석부 일괄 등록으로 넣은 수십 건의 날짜·회차를 하나씩 고쳐야 했던 문제(2026-09-11 현장 제보).
describe('POST /api/performance-records/bulk-update', () => {
  const attendanceRow = (over: Record<string, unknown> = {}) => ({
    id: 'rec1',
    organizationId: 'org1',
    categoryId: 'cat-leaf',
    createdById: 'admin-uid',
    recordType: 'ATTENDANCE',
    date: new Date('2026-09-10'),
    session: 1,
    clientId: 'cli1',
    partnerId: null,
    participantUserId: null,
    ...over,
  });

  it('ids가 비어 있으면 400', async () => {
    const res = await request(adminApp)
      .post('/api/performance-records/bulk-update')
      .send({ ids: [], patch: { session: 2 } });
    expect(res.status).toBe(400);
  });

  it('바꿀 항목이 없으면 400', async () => {
    const res = await request(adminApp)
      .post('/api/performance-records/bulk-update')
      .send({ ids: ['rec1'], patch: {} });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('하나 이상');
  });

  it('회차를 한 번에 바꾼다', async () => {
    vi.mocked(prisma.performanceRecord.findMany)
      .mockResolvedValueOnce([
        attendanceRow(),
        attendanceRow({ id: 'rec2', clientId: 'cli2' }),
      ] as never)
      // 충돌 검사 — 목표 자리(2회차)에 아무것도 없다
      .mockResolvedValueOnce([] as never);
    vi.mocked(prisma.performanceRecord.updateMany).mockResolvedValueOnce({ count: 2 } as never);

    const res = await request(adminApp)
      .post('/api/performance-records/bulk-update')
      .send({ ids: ['rec1', 'rec2'], patch: { session: 2 } });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ updated: 2, requested: 2, skipped: [] });
    expect(vi.mocked(prisma.performanceRecord.updateMany)).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: { in: ['rec1', 'rec2'] },
          organizationId: 'org1',
          deletedAt: null,
        }),
        data: { session: 2 },
      }),
    );
  });

  it('날짜를 바꿀 때 사업의 회계연도가 다르면 건너뛴다', async () => {
    vi.mocked(prisma.performanceRecord.findMany)
      .mockResolvedValueOnce([
        attendanceRow(),
        attendanceRow({ id: 'rec2', categoryId: 'cat-2025', clientId: 'cli2' }),
      ] as never)
      .mockResolvedValueOnce([] as never);
    vi.mocked(prisma.category.findMany).mockResolvedValueOnce([
      { id: 'cat-leaf', fiscalYear: 2026, assignedUserIds: [], assignedTeamIds: [], instructorUserIds: [] },
      { id: 'cat-2025', fiscalYear: 2025, assignedUserIds: [], assignedTeamIds: [], instructorUserIds: [] },
    ] as never);
    vi.mocked(prisma.performanceRecord.updateMany).mockResolvedValueOnce({ count: 1 } as never);

    const res = await request(adminApp)
      .post('/api/performance-records/bulk-update')
      .send({ ids: ['rec1', 'rec2'], patch: { date: '2026-09-11' } });

    expect(res.status).toBe(200);
    expect(res.body.updated).toBe(1);
    expect(res.body.skipped).toEqual([
      { id: 'rec2', reason: '이 사업은 2025년도 트리에 속해 2026-09-11로 옮길 수 없습니다.' },
    ]);
  });

  it('옮길 자리에 이미 실적이 있으면 그 건만 건너뛴다', async () => {
    vi.mocked(prisma.performanceRecord.findMany)
      .mockResolvedValueOnce([
        attendanceRow(),
        attendanceRow({ id: 'rec2', clientId: 'cli2' }),
      ] as never)
      // cli1은 이미 2회차에 다른 실적이 있다(선택에 없는 행)
      .mockResolvedValueOnce([
        attendanceRow({ id: 'other', session: 2, clientId: 'cli1' }),
      ] as never);
    vi.mocked(prisma.performanceRecord.updateMany).mockResolvedValueOnce({ count: 1 } as never);

    const res = await request(adminApp)
      .post('/api/performance-records/bulk-update')
      .send({ ids: ['rec1', 'rec2'], patch: { session: 2 } });

    expect(res.status).toBe(200);
    expect(res.body.updated).toBe(1);
    expect(res.body.skipped).toEqual([
      { id: 'rec1', reason: '같은 사업·날짜·회차에 이미 등록된 실적이 있습니다.' },
    ]);
    expect(vi.mocked(prisma.performanceRecord.updateMany)).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ id: { in: ['rec2'] } }) }),
    );
  });

  it('같이 고른 실적끼리 같은 자리가 되면 이미 그 자리에 있던 쪽이 남는다', async () => {
    // 같은 이용자의 1회차·2회차를 같이 골라 둘 다 2회차로 바꾸면 1회차 쪽이 밀린다.
    vi.mocked(prisma.performanceRecord.findMany)
      .mockResolvedValueOnce([
        attendanceRow({ id: 'rec1', session: 1 }),
        attendanceRow({ id: 'rec2', session: 2 }),
      ] as never)
      .mockResolvedValueOnce([
        attendanceRow({ id: 'rec1', session: 1 }),
        attendanceRow({ id: 'rec2', session: 2 }),
      ] as never);
    vi.mocked(prisma.performanceRecord.updateMany).mockResolvedValueOnce({ count: 1 } as never);

    const res = await request(adminApp)
      .post('/api/performance-records/bulk-update')
      .send({ ids: ['rec1', 'rec2'], patch: { session: 2 } });

    expect(res.status).toBe(200);
    expect(res.body.skipped).toEqual([
      { id: 'rec1', reason: '선택한 실적끼리 같은 사업·날짜·회차가 됩니다.' },
    ]);
    expect(vi.mocked(prisma.performanceRecord.updateMany)).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ id: { in: ['rec2'] } }) }),
    );
  });

  it('집계 실적은 같은 날짜·회차가 겹쳐도 막지 않는다', async () => {
    vi.mocked(prisma.performanceRecord.findMany)
      .mockResolvedValueOnce([
        {
          id: 'agg1',
          organizationId: 'org1',
          categoryId: 'cat-leaf',
          createdById: 'admin-uid',
          recordType: 'AGGREGATE',
          date: new Date('2026-09-10'),
          session: 1,
          clientId: null,
          partnerId: null,
          participantUserId: null,
        },
      ] as never)
      .mockResolvedValueOnce([] as never);
    vi.mocked(prisma.performanceRecord.updateMany).mockResolvedValueOnce({ count: 1 } as never);

    const res = await request(adminApp)
      .post('/api/performance-records/bulk-update')
      .send({ ids: ['agg1'], patch: { session: 3 } });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ updated: 1, requested: 1, skipped: [] });
  });

  it('타 기관·이미 삭제된 id는 skipped로 돌려준다', async () => {
    vi.mocked(prisma.performanceRecord.findMany)
      .mockResolvedValueOnce([attendanceRow()] as never)
      .mockResolvedValueOnce([] as never);
    vi.mocked(prisma.performanceRecord.updateMany).mockResolvedValueOnce({ count: 1 } as never);

    const res = await request(adminApp)
      .post('/api/performance-records/bulk-update')
      .send({ ids: ['rec1', 'other-org-rec'], patch: { session: 2 } });

    expect(res.status).toBe(200);
    expect(res.body.updated).toBe(1);
    expect(res.body.skipped).toEqual([
      { id: 'other-org-rec', reason: '실적을 찾을 수 없습니다.' },
    ]);
  });

  it('employee는 본인이 작성한 실적만 고쳐진다', async () => {
    vi.mocked(prisma.performanceRecord.findMany)
      .mockResolvedValueOnce([
        attendanceRow({ createdById: 'emp-uid' }),
        attendanceRow({ id: 'rec2', clientId: 'cli2', createdById: 'someone-else' }),
      ] as never)
      .mockResolvedValueOnce([] as never);
    vi.mocked(prisma.category.findMany).mockResolvedValueOnce([
      { id: 'cat-leaf', fiscalYear: 2026, assignedUserIds: [], assignedTeamIds: [], instructorUserIds: [] },
    ] as never);
    vi.mocked(prisma.performanceRecord.updateMany).mockResolvedValueOnce({ count: 1 } as never);

    const res = await request(employeeApp)
      .post('/api/performance-records/bulk-update')
      .send({ ids: ['rec1', 'rec2'], patch: { session: 2 } });

    expect(res.status).toBe(200);
    expect(res.body.updated).toBe(1);
    expect(res.body.skipped).toEqual([
      { id: 'rec2', reason: '본인이 작성한 실적만 수정할 수 있습니다.' },
    ]);
  });

  it('instructor는 담당 사업이 아닌 실적을 건너뛴다', async () => {
    vi.mocked(prisma.performanceRecord.findMany)
      .mockResolvedValueOnce([
        attendanceRow({ categoryId: 'cat-mine', createdById: 'inst-uid' }),
        attendanceRow({ id: 'rec2', categoryId: 'cat-other', clientId: 'cli2', createdById: 'inst-uid' }),
      ] as never)
      .mockResolvedValueOnce([] as never);
    vi.mocked(prisma.category.findMany).mockResolvedValueOnce([
      { id: 'cat-mine', fiscalYear: 2026, assignedUserIds: ['inst-uid'], assignedTeamIds: [], instructorUserIds: [] },
      { id: 'cat-other', fiscalYear: 2026, assignedUserIds: ['someone'], assignedTeamIds: [], instructorUserIds: [] },
    ] as never);
    vi.mocked(prisma.performanceRecord.updateMany).mockResolvedValueOnce({ count: 1 } as never);

    const res = await request(instructorApp)
      .post('/api/performance-records/bulk-update')
      .send({ ids: ['rec1', 'rec2'], patch: { session: 2 } });

    expect(res.status).toBe(200);
    expect(res.body.updated).toBe(1);
    expect(res.body.skipped).toEqual([
      { id: 'rec2', reason: '담당 사업의 실적만 수정할 수 있습니다.' },
    ]);
  });

  it('유료/무료만 바꾸라고 하면 그 개념이 없는 유형은 건너뛴다', async () => {
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([
      attendanceRow(),
      {
        id: 'staff1',
        organizationId: 'org1',
        categoryId: 'cat-leaf',
        createdById: 'admin-uid',
        recordType: 'STAFF',
        date: new Date('2026-09-10'),
        session: 1,
        clientId: null,
        partnerId: null,
        participantUserId: 'u1',
      },
    ] as never);
    vi.mocked(prisma.performanceRecord.updateMany).mockResolvedValueOnce({ count: 1 } as never);

    const res = await request(adminApp)
      .post('/api/performance-records/bulk-update')
      .send({ ids: ['rec1', 'staff1'], patch: { isPaid: true } });

    expect(res.status).toBe(200);
    expect(res.body.updated).toBe(1);
    expect(res.body.skipped).toEqual([
      { id: 'staff1', reason: '유료/무료를 쓰지 않는 유형입니다.' },
    ]);
    // 날짜·회차를 건드리지 않으면 충돌 검사 쿼리도 돌지 않는다
    expect(vi.mocked(prisma.performanceRecord.findMany)).toHaveBeenCalledTimes(1);
  });

  // 유료/무료를 바꾸면서 다른 항목도 바꾸면 유형에 따라 두 묶음으로 나눠 고친다.
  // 따로 커밋하면 두 번째 묶음이 실패했을 때 첫 묶음만 바뀐 채 오류가 난다.
  it('두 묶음으로 나뉘는 수정은 한 트랜잭션 안에서 한다', async () => {
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([
      attendanceRow(),
      {
        id: 'staff1',
        organizationId: 'org1',
        categoryId: 'cat-leaf',
        createdById: 'admin-uid',
        recordType: 'STAFF',
        date: new Date('2026-09-10'),
        session: 1,
        clientId: null,
        partnerId: null,
        participantUserId: 'u1',
      },
    ] as never);
    const txUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
    vi.mocked(prisma.$transaction).mockImplementationOnce((async (fn: (tx: unknown) => unknown) =>
      fn({ performanceRecord: { updateMany: txUpdateMany } })) as never);

    const res = await request(adminApp)
      .post('/api/performance-records/bulk-update')
      .send({ ids: ['rec1', 'staff1'], patch: { isPaid: true, note: '메모' } });

    expect(res.status).toBe(200);
    expect(res.body.updated).toBe(2);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(txUpdateMany).toHaveBeenCalledTimes(2);
    for (const call of txUpdateMany.mock.calls) {
      expect(call[0].where.organizationId).toBe('org1');
    }
    expect(vi.mocked(prisma.performanceRecord.updateMany)).not.toHaveBeenCalled();
  });

  it('메모를 비우려면 null을 보낸다', async () => {
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([attendanceRow()] as never);
    vi.mocked(prisma.performanceRecord.updateMany).mockResolvedValueOnce({ count: 1 } as never);

    const res = await request(adminApp)
      .post('/api/performance-records/bulk-update')
      .send({ ids: ['rec1'], patch: { note: null } });

    expect(res.status).toBe(200);
    expect(vi.mocked(prisma.performanceRecord.updateMany)).toHaveBeenCalledWith(
      expect.objectContaining({ data: { note: null } }),
    );
  });

  it('고칠 수 있는 건이 하나도 없으면 updateMany를 부르지 않는다', async () => {
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([] as never);

    const res = await request(adminApp)
      .post('/api/performance-records/bulk-update')
      .send({ ids: ['nope'], patch: { session: 2 } });

    expect(res.status).toBe(200);
    expect(res.body.updated).toBe(0);
    expect(vi.mocked(prisma.performanceRecord.updateMany)).not.toHaveBeenCalled();
  });
});

// 실적 엑셀에는 이용자 이름·이용자번호가 줄줄이 들어간다. 무엇 때문에 내려받았는지
// 남기지 않으면, 나중에 유출 의심이 있어도 경위를 되짚을 수 없다.
describe('POST /api/performance-records/export', () => {
  beforeEach(() => {
    vi.mocked(prisma.auditLog.create).mockReset();
    vi.mocked(prisma.auditLog.create).mockResolvedValue({ id: 'a1' } as never);
  });

  it('사유 없이는 내보낼 수 없다', async () => {
    const res = await request(adminApp)
      .post('/api/performance-records/export')
      .send({ from: '2026-01-01', to: '2026-12-31' });

    expect(res.status).toBe(400);
    expect(vi.mocked(prisma.performanceRecord.findMany)).not.toHaveBeenCalled();
    expect(vi.mocked(prisma.auditLog.create)).not.toHaveBeenCalled();
  });

  it('사유를 적으면 목록을 돌려주고 감사 로그를 남긴다', async () => {
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([{ id: 'r1' }] as never);

    const res = await request(adminApp)
      .post('/api/performance-records/export')
      .send({ from: '2026-01-01', to: '2026-12-31', reason: '구청 분기 보고 제출' });

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);

    const audit = vi.mocked(prisma.auditLog.create).mock.calls[0]![0] as { data: Record<string, unknown> };
    expect(audit.data.action).toBe('PERFORMANCE_EXPORT');
    expect(audit.data.targetCount).toBe(1);
    expect(audit.data.organizationId).toBe('org1');
    expect(audit.data.metadata).toMatchObject({ reason: '구청 분기 보고 제출', scope: 'all' });
  });

  it('한 이용자만 내보내면 그 범위를 기록에 남긴다', async () => {
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([] as never);

    await request(adminApp)
      .post('/api/performance-records/export')
      .send({ from: '2026-01-01', to: '2026-12-31', clientId: 'c-9', reason: '본인 요청 자료 제공' });

    const where = (vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]![0] as never as { where: Record<string, unknown> }).where;
    expect(where.clientId).toBe('c-9');

    const audit = vi.mocked(prisma.auditLog.create).mock.calls[0]![0] as { data: Record<string, unknown> };
    expect(audit.data.metadata).toMatchObject({ scope: 'client', clientId: 'c-9' });
  });

  // 1월부터 월 순서대로 보고 싶다 — 목록 화면(최신순)과 달리 엑셀은 오래된 날짜부터.
  it('오래된 날짜부터 정렬하고, 목록 화면의 1000건 상한에 묶이지 않는다', async () => {
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([] as never);

    await request(adminApp)
      .post('/api/performance-records/export')
      .send({ from: '2026-01-01', to: '2026-12-31', reason: '연간 실적 보고' });

    const arg = vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]![0] as never as {
      orderBy: Array<Record<string, string>>;
      take: number;
    };
    expect(arg.orderBy[0]).toEqual({ date: 'asc' });
    expect(arg.take).toBeGreaterThan(1000);
  });

  // 통계에서 부서를 체크하고 내보내도 기관 전체가 나왔다 — 고른 분류 아래 실적만 내보낸다.
  it('고른 분류(부서) 아래 세부사업 실적만 내보내고 범위를 기록에 남긴다', async () => {
    vi.mocked(prisma.category.findMany)
      // resolveLeafCategories: ① 고른 노드 조회 → ② 그 아래 세부사업 조회
      .mockResolvedValueOnce([{ id: 'dept-1', path: '/곁에있기과', isLeaf: false, fiscalYear: 2026 }] as never)
      .mockResolvedValueOnce([
        { id: 'leaf-1', path: '/곁에있기과/사례관리/등록', name: '등록' },
        { id: 'leaf-2', path: '/곁에있기과/사례관리/상담', name: '상담' },
      ] as never);
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([] as never);

    const res = await request(adminApp)
      .post('/api/performance-records/export')
      .send({ from: '2026-01-01', to: '2026-12-31', categoryIds: ['dept-1'], reason: '부서 실적 보고' });

    expect(res.status).toBe(200);
    const where = (vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]![0] as never as { where: Record<string, unknown> }).where;
    expect(where.categoryId).toEqual({ in: ['leaf-1', 'leaf-2'] });

    const audit = vi.mocked(prisma.auditLog.create).mock.calls[0]![0] as { data: Record<string, unknown> };
    expect(audit.data.metadata).toMatchObject({ scope: 'category', categoryIds: ['dept-1'] });
  });

  it('감사 기록이 실패해도 내보내기는 된다', async () => {
    // 기록 실패가 본 작업을 막으면 사용자는 영문을 모른 채 막힌다(auditLogService 원칙 1).
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValueOnce([] as never);
    vi.mocked(prisma.auditLog.create).mockRejectedValueOnce(new Error('DB 연결 끊김'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const res = await request(adminApp)
      .post('/api/performance-records/export')
      .send({ from: '2026-01-01', to: '2026-12-31', reason: '연말 정산 자료' });

    expect(res.status).toBe(200);
    spy.mockRestore();
  });
});

// 직원교육 칸(2026-12): 상세에서 고칠 때도 일괄 등록과 같은 규칙으로 막는다.
describe('PATCH /api/performance-records/:id — 교육 칸 검증', () => {
  it.each([
    ['0시간', { eduHours: 0 }],
    ['24시간 초과', { eduHours: 30 }],
    ['50자 넘는 구분', { eduTopic: 'a'.repeat(51) }],
  ])('잘못된 교육 칸(%s)은 400', async (_label, extraValues) => {
    const res = await request(adminApp).patch('/api/performance-records/rec1').send({ extraValues });
    expect(res.status).toBe(400);
  });
});
