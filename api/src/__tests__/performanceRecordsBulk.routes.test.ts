import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    category: { findFirst: vi.fn() },
    performanceRecord: { createMany: vi.fn(), findMany: vi.fn() },
    programEnrollment: { findMany: vi.fn() },
    // STAFF 일괄 등록 시 참여 직원 기관 소속 검증용
    user: { findMany: vi.fn() },
  },
}));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));

import router from '../routes/performanceRecords.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';
import { resolveRolePermissions } from '../lib/pagePermissions.js';
import type { AdminPagePermissions } from '../lib/pagePermissions.js';
import type { Role } from '../middleware/auth.js';

function makeApp(opts: {
  role: Role; uid: string; organizationId: string | null;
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
  app.use(errorHandler);
  return app;
}

const adminApp = makeApp({ role: 'admin', uid: 'admin-uid', organizationId: 'org1' });
const instructorApp = makeApp({ role: 'instructor', uid: 'inst-uid', organizationId: 'org1' });

const leafExternal = {
  id: 'cat-leaf',
  organizationId: 'org1',
  isLeaf: true,
  fiscalYear: 2026,
  assignedUserIds: [] as string[],
  assignedTeamIds: [] as string[],
  instructorUserIds: [] as string[],
  allowNonAssigneeInput: false,
};

const leafInternal = { ...leafExternal, id: 'cat-staff' };

beforeEach(() => {
  vi.mocked(prisma.category.findFirst).mockReset();
  vi.mocked(prisma.performanceRecord.createMany).mockReset();
  vi.mocked(prisma.performanceRecord.findMany).mockReset();
  vi.mocked(prisma.performanceRecord.findMany).mockResolvedValue([] as never);
  vi.mocked(prisma.programEnrollment.findMany).mockReset();
  vi.mocked(prisma.user.findMany).mockReset();
});

describe('POST /api/performance-records/bulk — 일괄 등록', () => {
  describe('입력 검증', () => {
    it('organizationId 없으면 403', async () => {
      const app = makeApp({ role: 'admin', uid: 'x', organizationId: null });
      const res = await request(app).post('/api/performance-records/bulk').send({});
      expect(res.status).toBe(403);
    });

    it('recordType이 ATTENDANCE/STAFF 외면 Zod 거부(400)', async () => {
      const res = await request(adminApp)
        .post('/api/performance-records/bulk')
        .send({
          recordType: 'INDIVIDUAL',
          categoryId: 'cat',
          date: '2026-01-01',
          entries: [{ clientId: 'c1' }],
        });
      expect(res.status).toBe(400);
    });

    it('entries가 비어있으면 Zod 거부 (min 1)', async () => {
      const res = await request(adminApp)
        .post('/api/performance-records/bulk')
        .send({
          recordType: 'ATTENDANCE',
          categoryId: 'cat',
          date: '2026-01-01',
          entries: [],
        });
      expect(res.status).toBe(400);
    });

    it('entries가 500개를 초과하면 Zod 거부 (max 500)', async () => {
      const entries = Array.from({ length: 501 }, (_, i) => ({ clientId: `c${i}` }));
      const res = await request(adminApp)
        .post('/api/performance-records/bulk')
        .send({
          recordType: 'ATTENDANCE',
          categoryId: 'cat',
          date: '2026-01-01',
          entries,
        });
      expect(res.status).toBe(400);
    });
  });

  describe('ATTENDANCE — 명단 필터링', () => {
    it('명단에 등록된 이용자만 추가되고, 나머지는 skipped로 카운트된다', async () => {
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(leafExternal as never);
      // 명단에 등록된 이용자는 c1, c3
      vi.mocked(prisma.programEnrollment.findMany).mockResolvedValueOnce([
        { clientId: 'c1' },
        { clientId: 'c3' },
      ] as never);
      vi.mocked(prisma.performanceRecord.createMany).mockResolvedValueOnce({ count: 2 } as never);

      const res = await request(adminApp)
        .post('/api/performance-records/bulk')
        .send({
          recordType: 'ATTENDANCE',
          categoryId: leafExternal.id,
          date: '2026-01-01',
          entries: [
            { clientId: 'c1' }, // 명단 ✓
            { clientId: 'c2' }, // 명단 ✗
            { clientId: 'c3' }, // 명단 ✓
            { clientId: 'c4' }, // 명단 ✗
          ],
        });

      expect(res.status).toBe(201);
      expect(res.body).toEqual({
        added: 2,
        requested: 4,
        skipped: 2,
      });

      // createMany에 전달된 records는 명단 통과한 2건만
      const createArg = vi.mocked(prisma.performanceRecord.createMany).mock.calls[0]?.[0] as {
        data: Array<{ clientId: string }>;
        skipDuplicates: boolean;
      };
      expect(createArg.data).toHaveLength(2);
      expect(createArg.data.map((d) => d.clientId).sort()).toEqual(['c1', 'c3']);
      expect(createArg.skipDuplicates).toBe(true);
    });

    it('명단에 아무도 없으면 added=0, skipped=전체', async () => {
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(leafExternal as never);
      vi.mocked(prisma.programEnrollment.findMany).mockResolvedValueOnce([] as never);
      vi.mocked(prisma.performanceRecord.createMany).mockResolvedValueOnce({ count: 0 } as never);

      const res = await request(adminApp)
        .post('/api/performance-records/bulk')
        .send({
          recordType: 'ATTENDANCE',
          categoryId: leafExternal.id,
          date: '2026-01-01',
          entries: [{ clientId: 'c1' }, { clientId: 'c2' }],
        });

      expect(res.status).toBe(201);
      expect(res.body).toEqual({ added: 0, requested: 2, skipped: 2 });
    });

    it('createMany skipDuplicates=true 이므로 added < records.length 가능 (이미 등록된 출석)', async () => {
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(leafExternal as never);
      vi.mocked(prisma.programEnrollment.findMany).mockResolvedValueOnce([
        { clientId: 'c1' },
        { clientId: 'c2' },
      ] as never);
      // 2건 보냈는데 1건은 이미 같은 날 출석 기록 있음 → Prisma가 skip
      vi.mocked(prisma.performanceRecord.createMany).mockResolvedValueOnce({ count: 1 } as never);

      const res = await request(adminApp)
        .post('/api/performance-records/bulk')
        .send({
          recordType: 'ATTENDANCE',
          categoryId: leafExternal.id,
          date: '2026-01-01',
          entries: [{ clientId: 'c1' }, { clientId: 'c2' }],
        });

      expect(res.status).toBe(201);
      expect(res.body.added).toBe(1);
      // requested - validEntries.length 계산이라 skipped는 0(둘 다 명단 통과). 중복 1건은 added로만 반영.
      expect(res.body.requested).toBe(2);
      expect(res.body.skipped).toBe(0);
    });
  });

  describe('STAFF — 명단 검증 없음', () => {
    it('명단 조회 없이 모든 직원이 그대로 등록된다', async () => {
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(leafInternal as never);
      // 세 직원 모두 같은 기관 소속 (org 검증 통과)
      vi.mocked(prisma.user.findMany).mockResolvedValueOnce([{ id: 'u1' }, { id: 'u2' }, { id: 'u3' }] as never);
      vi.mocked(prisma.performanceRecord.createMany).mockResolvedValueOnce({ count: 3 } as never);

      const res = await request(adminApp)
        .post('/api/performance-records/bulk')
        .send({
          recordType: 'STAFF',
          categoryId: leafInternal.id,
          date: '2026-01-01',
          entries: [
            { participantUserId: 'u1' },
            { participantUserId: 'u2' },
            { participantUserId: 'u3' },
          ],
        });

      expect(res.status).toBe(201);
      expect(res.body).toEqual({ added: 3, requested: 3, skipped: 0 });
      // ProgramEnrollment.findMany는 STAFF 경로에서 호출되지 않음
      expect(vi.mocked(prisma.programEnrollment.findMany)).not.toHaveBeenCalled();

      // STAFF는 participantUserId, clientId=null
      const createArg = vi.mocked(prisma.performanceRecord.createMany).mock.calls[0]?.[0] as {
        data: Array<{ participantUserId: string; clientId: null }>;
      };
      expect(createArg.data[0].participantUserId).toBe('u1');
      expect(createArg.data[0].clientId).toBeNull();
    });

    it('유료/무료와 활동(note)을 그대로 저장한다 — 개별 입력과 같은 항목', async () => {
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(leafInternal as never);
      vi.mocked(prisma.user.findMany).mockResolvedValueOnce([{ id: 'u1' }, { id: 'u2' }] as never);
      vi.mocked(prisma.performanceRecord.createMany).mockResolvedValueOnce({ count: 2 } as never);

      const res = await request(adminApp)
        .post('/api/performance-records/bulk')
        .send({
          recordType: 'STAFF',
          categoryId: leafInternal.id,
          date: '2026-01-01',
          entries: [
            { participantUserId: 'u1', isPaid: false, note: '  외부 교육 참석  ' },
            { participantUserId: 'u2' },
          ],
        });

      expect(res.status).toBe(201);
      const createArg = vi.mocked(prisma.performanceRecord.createMany).mock.calls[0]?.[0] as {
        data: Array<{ isPaid: boolean | null; note: string | null }>;
      };
      expect(createArg.data[0]).toMatchObject({ isPaid: false, note: '외부 교육 참석' });
      expect(createArg.data[1]).toMatchObject({ isPaid: null, note: null });
    });

    it('활동이 500자를 넘으면 Zod 거부(400)', async () => {
      const res = await request(adminApp)
        .post('/api/performance-records/bulk')
        .send({
          recordType: 'STAFF',
          categoryId: leafInternal.id,
          date: '2026-01-01',
          entries: [{ participantUserId: 'u1', note: 'a'.repeat(501) }],
        });
      expect(res.status).toBe(400);
      expect(vi.mocked(prisma.performanceRecord.createMany)).not.toHaveBeenCalled();
    });

    // 직원교육은 기관이 교육 시간을 합산해 평가에 낸다(2026-12 요청) — 시간·구분을 실적에 함께 남긴다.
    it('교육 시간·교육 구분(extraValues)을 함께 저장한다', async () => {
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(leafInternal as never);
      vi.mocked(prisma.user.findMany).mockResolvedValueOnce([{ id: 'u1' }, { id: 'u2' }] as never);
      vi.mocked(prisma.performanceRecord.createMany).mockResolvedValueOnce({ count: 2 } as never);

      const res = await request(adminApp)
        .post('/api/performance-records/bulk')
        .send({
          recordType: 'STAFF',
          categoryId: leafInternal.id,
          date: '2026-08-27',
          entries: [
            { participantUserId: 'u1', extraValues: { eduHours: 1.5, eduTopic: '  학습모임 ' } },
            { participantUserId: 'u2' },
          ],
        });

      expect(res.status).toBe(201);
      const createArg = vi.mocked(prisma.performanceRecord.createMany).mock.calls[0]?.[0] as {
        data: Array<{ extraValues?: unknown }>;
      };
      expect(createArg.data[0].extraValues).toEqual({ eduHours: 1.5, eduTopic: '학습모임' });
      expect(createArg.data[1].extraValues).toBeUndefined();
    });

    it.each([
      ['0시간', { eduHours: 0 }],
      ['음수', { eduHours: -1 }],
      ['24시간 초과', { eduHours: 25 }],
      ['숫자가 아닌 시간', { eduHours: '4' }],
      ['50자 넘는 구분', { eduTopic: 'a'.repeat(51) }],
      ['모르는 키', { foo: 'bar' }],
    ])('교육 칸이 잘못되면(%s) Zod 거부(400)', async (_label, extraValues) => {
      const res = await request(adminApp)
        .post('/api/performance-records/bulk')
        .send({
          recordType: 'STAFF',
          categoryId: leafInternal.id,
          date: '2026-01-01',
          entries: [{ participantUserId: 'u1', extraValues }],
        });
      expect(res.status).toBe(400);
      expect(vi.mocked(prisma.performanceRecord.createMany)).not.toHaveBeenCalled();
    });
  });

  describe('카테고리·권한 격리', () => {
    it('타 기관 카테고리는 404 (조직 격리)', async () => {
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({
        ...leafExternal,
        organizationId: 'org-OTHER',
      } as never);

      const res = await request(adminApp)
        .post('/api/performance-records/bulk')
        .send({
          recordType: 'ATTENDANCE',
          categoryId: leafExternal.id,
          date: '2026-01-01',
          entries: [{ clientId: 'c1' }],
        });

      expect(res.status).toBe(404);
    });

    it('instructor가 비담당 카테고리에 일괄 입력 시도 — 403', async () => {
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({
        ...leafExternal,
        assignedUserIds: ['other-uid'],
        allowNonAssigneeInput: false,
      } as never);

      const res = await request(instructorApp)
        .post('/api/performance-records/bulk')
        .send({
          recordType: 'ATTENDANCE',
          categoryId: leafExternal.id,
          date: '2026-01-01',
          entries: [{ clientId: 'c1' }],
        });

      expect(res.status).toBe(403);
    });

    it('강사 명단이 있으면 명단 외 instructor는 미지정 사업으로 보지 않는다 — 403', async () => {
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({
        ...leafExternal,
        instructorUserIds: ['other-instructor'],
      } as never);
      vi.mocked(prisma.programEnrollment.findMany).mockResolvedValueOnce([{ clientId: 'c1' }] as never);
      vi.mocked(prisma.performanceRecord.createMany).mockResolvedValueOnce({ count: 1 } as never);

      const res = await request(instructorApp)
        .post('/api/performance-records/bulk')
        .send({
          recordType: 'ATTENDANCE',
          categoryId: leafExternal.id,
          date: '2026-01-01',
          entries: [{ clientId: 'c1' }],
        });

      expect(res.status).toBe(403);
      expect(vi.mocked(prisma.performanceRecord.createMany)).not.toHaveBeenCalled();
    });

    it('강사 명단(instructorUserIds)에 포함된 강사는 일괄 입력 가능', async () => {
      vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({
        ...leafExternal,
        instructorUserIds: ['inst-uid'],
      } as never);
      vi.mocked(prisma.programEnrollment.findMany).mockResolvedValueOnce([{ clientId: 'c1' }] as never);
      vi.mocked(prisma.performanceRecord.createMany).mockResolvedValueOnce({ count: 1 } as never);

      const res = await request(instructorApp)
        .post('/api/performance-records/bulk')
        .send({
          recordType: 'ATTENDANCE',
          categoryId: leafExternal.id,
          date: '2026-01-01',
          entries: [{ clientId: 'c1' }],
        });

      expect(res.status).toBe(201);
      expect(res.body).toEqual({ added: 1, requested: 1, skipped: 0 });
    });
  });
});

describe('POST /bulk — 이미 실적이 있는 이용자 알려주기', () => {
  const send = (session: number) => request(adminApp).post('/api/performance-records/bulk').send({
    recordType: 'ATTENDANCE', categoryId: 'cat-leaf', date: '2026-05-21', session,
    entries: [{ clientId: 'c1' }, { clientId: 'c2' }, { clientId: 'c3' }],
  });

  beforeEach(() => {
    vi.mocked(prisma.category.findFirst).mockResolvedValue(leafExternal as never);
    vi.mocked(prisma.programEnrollment.findMany).mockResolvedValue(
      [{ clientId: 'c1' }, { clientId: 'c2' }, { clientId: 'c3' }] as never,
    );
    vi.mocked(prisma.performanceRecord.createMany).mockResolvedValue({ count: 1 } as never);
  });

  it('누가 빠졌는지와 비어 있는 다음 회차를 돌려준다', async () => {
    vi.mocked(prisma.performanceRecord.findMany).mockResolvedValue([
      { clientId: 'c1', session: 1 },
      { clientId: 'c2', session: 1 }, { clientId: 'c2', session: 2 },
      { clientId: 'c3', session: 2 }, // 1회차는 비어 있다 — 중복이 아니다
    ] as never);

    const res = await send(1);
    expect(res.status).toBe(201);
    expect(res.body.duplicates).toEqual([
      { clientId: 'c1', nextSession: 2 },
      { clientId: 'c2', nextSession: 3 },
    ]);
    // 다른 기관 실적을 보지 않는다
    expect(vi.mocked(prisma.performanceRecord.findMany).mock.calls[0]?.[0]?.where).toMatchObject({
      organizationId: 'org1', categoryId: 'cat-leaf', clientId: { in: ['c1', 'c2', 'c3'] },
    });
  });

  it('겹치는 사람이 없으면 duplicates를 붙이지 않는다', async () => {
    expect((await send(1)).body).not.toHaveProperty('duplicates');
  });
});
