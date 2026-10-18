// 단체 라우트 — 다중 유형(2026-10-10)과 중복 단체 병합
//
// 현장 요청: "미누플레르"가 상가인사 캠페인 대상이면서 후원처·자원봉사단체이기도 한데,
// 유형이 하나뿐이라 같은 단체를 유형마다 따로 등록해야 했다.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

const db = vi.hoisted(() => {
  const m = {
    partnerOrganization: {
      findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn(), deleteMany: vi.fn(),
    },
    partnerType: { findMany: vi.fn() },
    partnerOrganizationType: { createMany: vi.fn(), deleteMany: vi.fn() },
    performanceRecord: { findMany: vi.fn(), updateMany: vi.fn() },
    auditLog: { create: vi.fn() },
    $transaction: vi.fn(),
  };
  // 트랜잭션 콜백은 같은 모의 객체를 받는다 — 어떤 쿼리가 나갔는지 한곳에서 본다.
  m.$transaction.mockImplementation(async (fn: (tx: typeof m) => unknown) => fn(m));
  return m;
});

vi.mock('../lib/prisma.js', () => ({ prisma: db }));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));

import router from '../routes/partners.js';
import { errorHandler } from '../middleware/errorHandler.js';
import type { Role } from '../middleware/auth.js';

function makeApp(opts: { role: Role; organizationId: string | null }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { Object.assign(req, { uid: 'u1', teamId: null, ...opts }); next(); });
  app.use('/api/partners', router);
  app.use(errorHandler);
  return app;
}

const adminApp = makeApp({ role: 'admin', organizationId: 'org1' });

const SHOP = { id: 't-shop', name: '상가(공항동)' };
const DONOR = { id: 't-donor', name: '후원처' };
const VOLUNTEER = { id: 't-vol', name: '자원봉사단체' };

/** DB에서 읽힌 단체 한 줄(include: withTypes) */
function partnerRow(over: Record<string, unknown> = {}, types = [SHOP]) {
  return {
    id: 'p1',
    organizationId: 'org1',
    partnerTypeId: types[0]?.id ?? null,
    name: '미누플레르',
    contactName: null,
    phone: null,
    isActive: true,
    createdAt: new Date('2026-10-01'),
    updatedAt: new Date('2026-10-01'),
    partnerType: types[0] ?? null,
    types: types.map((t) => ({ partnerType: t })),
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation(async (fn: (tx: typeof db) => unknown) => fn(db));
});

describe('GET /api/partners — 유형 여러 개를 펴서 돌려준다', () => {
  it('partnerTypes 는 이름순, partnerType 은 옛 화면 호환으로 첫 유형', async () => {
    db.partnerOrganization.findMany.mockResolvedValueOnce([partnerRow({}, [SHOP, DONOR])]);

    const res = await request(adminApp).get('/api/partners');

    expect(res.status).toBe(200);
    expect(res.body[0].partnerTypes).toEqual([SHOP, DONOR]);
    expect(res.body[0].partnerType).toEqual(SHOP);
    expect(res.body[0].types).toBeUndefined();
    expect(db.partnerOrganization.findMany.mock.calls[0]![0].where.organizationId).toBe('org1');
  });
});

describe('POST /api/partners — 유형을 여러 개 붙여 등록한다', () => {
  it('고른 유형을 모두 연결하고, 레거시 칸에는 첫 유형을 비춰 적는다', async () => {
    db.partnerType.findMany.mockResolvedValueOnce([{ id: SHOP.id }, { id: DONOR.id }]);
    db.partnerOrganization.findFirst
      .mockResolvedValueOnce(null) // 중복 확인
      .mockResolvedValueOnce(partnerRow({}, [SHOP, DONOR])); // 등록 뒤 다시 읽기
    db.partnerOrganization.create.mockResolvedValueOnce({ id: 'p1' });

    const res = await request(adminApp)
      .post('/api/partners')
      .send({ name: '미누플레르', partnerTypeIds: [SHOP.id, DONOR.id, SHOP.id] });

    expect(res.status).toBe(201);
    expect(res.body.partnerTypes).toEqual([SHOP, DONOR]);
    // 유형은 우리 기관 것만 — 교차 기관 참조를 막는 지점
    expect(db.partnerType.findMany).toHaveBeenCalledWith({
      where: { organizationId: 'org1', id: { in: [SHOP.id, DONOR.id] } },
      select: { id: true },
    });
    expect(db.partnerOrganization.create.mock.calls[0]![0].data).toMatchObject({
      organizationId: 'org1', name: '미누플레르', partnerTypeId: SHOP.id,
    });
    // 같은 id를 두 번 보내도 연결은 한 번씩
    expect(db.partnerOrganizationType.createMany).toHaveBeenCalledWith({
      data: [
        { organizationId: 'org1', partnerId: 'p1', partnerTypeId: SHOP.id },
        { organizationId: 'org1', partnerId: 'p1', partnerTypeId: DONOR.id },
      ],
    });
  });

  it('옛 화면처럼 partnerTypeId 하나만 보내도 등록된다', async () => {
    db.partnerType.findMany.mockResolvedValueOnce([{ id: SHOP.id }]);
    db.partnerOrganization.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(partnerRow());
    db.partnerOrganization.create.mockResolvedValueOnce({ id: 'p1' });

    const res = await request(adminApp).post('/api/partners').send({ name: '미누플레르', partnerTypeId: SHOP.id });

    expect(res.status).toBe(201);
    expect(res.body.partnerType).toEqual(SHOP);
  });

  it('유형이 하나도 없으면 400', async () => {
    const res = await request(adminApp).post('/api/partners').send({ name: '미누플레르', partnerTypeIds: [] });
    expect(res.status).toBe(400);
    expect(db.partnerOrganization.create).not.toHaveBeenCalled();
  });

  it('다른 기관의 유형이 섞이면 404이고 등록하지 않는다', async () => {
    db.partnerType.findMany.mockResolvedValueOnce([{ id: SHOP.id }]);

    const res = await request(adminApp)
      .post('/api/partners')
      .send({ name: '미누플레르', partnerTypeIds: [SHOP.id, 'other-org-type'] });

    expect(res.status).toBe(404);
    expect(db.partnerOrganization.create).not.toHaveBeenCalled();
  });

  it('같은 이름에 겹치는 유형이 있는 단체가 이미 있으면 409 — 기존 단체에 유형을 더하라고 안내한다', async () => {
    db.partnerType.findMany.mockResolvedValueOnce([{ id: SHOP.id }]);
    db.partnerOrganization.findFirst.mockResolvedValueOnce({ id: 'p-old' });

    const res = await request(adminApp).post('/api/partners').send({ name: '미누플레르', partnerTypeIds: [SHOP.id] });

    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/기존 단체에 유형을 추가/);
    expect(db.partnerOrganization.findFirst.mock.calls[0]![0].where).toEqual({
      organizationId: 'org1',
      name: '미누플레르',
      types: { some: { partnerTypeId: { in: [SHOP.id] } } },
    });
    expect(db.partnerOrganization.create).not.toHaveBeenCalled();
  });
});

describe('PATCH /api/partners/:id — 유형을 통째로 바꾼다', () => {
  it('빠진 유형은 끊고 새 유형은 잇는다. 레거시 칸은 첫 유형으로 맞춘다', async () => {
    db.partnerOrganization.findFirst
      .mockResolvedValueOnce({ ...partnerRow(), types: [{ partnerTypeId: SHOP.id }] }) // 존재 확인
      .mockResolvedValueOnce(null) // 중복 확인
      .mockResolvedValueOnce(partnerRow({}, [DONOR, VOLUNTEER])); // 다시 읽기
    db.partnerType.findMany.mockResolvedValueOnce([{ id: DONOR.id }, { id: VOLUNTEER.id }]);

    const res = await request(adminApp)
      .patch('/api/partners/p1')
      .send({ partnerTypeIds: [DONOR.id, VOLUNTEER.id] });

    expect(res.status).toBe(200);
    expect(db.partnerOrganizationType.deleteMany).toHaveBeenCalledWith({
      where: { organizationId: 'org1', partnerId: 'p1', partnerTypeId: { notIn: [DONOR.id, VOLUNTEER.id] } },
    });
    expect(db.partnerOrganizationType.createMany).toHaveBeenCalledWith({
      data: [
        { organizationId: 'org1', partnerId: 'p1', partnerTypeId: DONOR.id },
        { organizationId: 'org1', partnerId: 'p1', partnerTypeId: VOLUNTEER.id },
      ],
      skipDuplicates: true,
    });
    expect(db.partnerOrganization.update).toHaveBeenCalledWith({
      where: { id: 'p1', organizationId: 'org1' },
      data: { partnerTypeId: DONOR.id },
    });
  });

  it('유형을 건드리지 않는 수정은 연결을 손대지 않는다', async () => {
    db.partnerOrganization.findFirst
      .mockResolvedValueOnce({ ...partnerRow(), types: [{ partnerTypeId: SHOP.id }] })
      .mockResolvedValueOnce(partnerRow({ contactName: '김사장' }));

    const res = await request(adminApp).patch('/api/partners/p1').send({ contactName: '김사장' });

    expect(res.status).toBe(200);
    expect(db.partnerOrganizationType.deleteMany).not.toHaveBeenCalled();
    expect(db.partnerOrganizationType.createMany).not.toHaveBeenCalled();
  });

  it('이름을 바꿔 다른 단체와 같은 이름·유형이 되면 409', async () => {
    db.partnerOrganization.findFirst
      .mockResolvedValueOnce({ ...partnerRow({ name: '미누' }), types: [{ partnerTypeId: SHOP.id }] })
      .mockResolvedValueOnce({ id: 'p-other' });

    const res = await request(adminApp).patch('/api/partners/p1').send({ name: '미누플레르' });

    expect(res.status).toBe(409);
    expect(db.partnerOrganization.findFirst.mock.calls[1]![0].where).toMatchObject({
      organizationId: 'org1', name: '미누플레르', id: { not: 'p1' },
    });
    expect(db.partnerOrganization.update).not.toHaveBeenCalled();
  });
});

describe('POST /api/partners/merge — 유형마다 따로 등록한 같은 단체를 합친다', () => {
  const keep = { ...partnerRow({ id: 'p-keep' }, [SHOP]), contactName: null, phone: null, isActive: true };
  const merge = { ...partnerRow({ id: 'p-merge' }, [DONOR, SHOP]), contactName: '김사장', phone: '010-1234-5678', isActive: true };

  function mockMergeData() {
    db.partnerOrganization.findMany.mockResolvedValueOnce([keep, merge]);
    db.performanceRecord.findMany
      // 남길 쪽 실적
      .mockResolvedValueOnce([{ categoryId: 'c1', date: new Date('2026-10-01'), session: 1 }])
      // 흡수 쪽 실적 — 첫 줄은 남길 쪽과 같은 사업·날짜·회차라 겹친다
      .mockResolvedValueOnce([
        { id: 'r1', categoryId: 'c1', date: new Date('2026-10-01'), session: 1 },
        { id: 'r2', categoryId: 'c1', date: new Date('2026-10-02'), session: 1 },
        { id: 'r3', categoryId: 'c2', date: new Date('2026-10-01'), session: 1 },
      ]);
  }

  it('미리보기는 옮길 실적·겹치는 실적·더해질 유형·채워질 칸을 알려주고 아무것도 바꾸지 않는다', async () => {
    mockMergeData();

    const res = await request(adminApp).post('/api/partners/merge/preview').send({ keepId: 'p-keep', mergeId: 'p-merge' });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      keepId: 'p-keep',
      mergeId: 'p-merge',
      performanceRecordsMoved: 2,
      performanceRecordsDropped: 1,
      typesAdded: [DONOR],
      fieldsFilled: ['contactName', 'phone'],
    });
    expect(db.partnerOrganization.findMany.mock.calls[0]![0].where).toEqual({
      organizationId: 'org1', id: { in: ['p-keep', 'p-merge'] },
    });
    expect(db.performanceRecord.updateMany).not.toHaveBeenCalled();
    expect(db.partnerOrganization.deleteMany).not.toHaveBeenCalled();
    expect(db.auditLog.create).not.toHaveBeenCalled();
  });

  it('실행하면 겹치는 실적은 삭제 처리하고, 나머지를 옮기고, 유형을 합친 뒤 흡수 쪽을 지운다', async () => {
    mockMergeData();

    const res = await request(adminApp).post('/api/partners/merge').send({ keepId: 'p-keep', mergeId: 'p-merge' });

    expect(res.status).toBe(200);
    const updates = db.performanceRecord.updateMany.mock.calls.map((c) => c[0]);
    // 1) 겹치는 것부터 삭제 처리 — 먼저 해야 옮길 때 perf_partner_unique 에 걸리지 않는다
    expect(updates[0]).toMatchObject({ where: { organizationId: 'org1', id: { in: ['r1'] } } });
    expect(updates[0].data.deletedAt).toBeInstanceOf(Date);
    // 2) 흡수 쪽 실적 전부(이미 삭제된 것 포함)를 남길 쪽으로
    expect(updates[1]).toEqual({
      where: { organizationId: 'org1', partnerId: 'p-merge' },
      data: { partnerId: 'p-keep' },
    });
    expect(db.partnerOrganizationType.createMany).toHaveBeenCalledWith({
      data: [{ organizationId: 'org1', partnerId: 'p-keep', partnerTypeId: DONOR.id }],
      skipDuplicates: true,
    });
    expect(db.partnerOrganization.update).toHaveBeenCalledWith({
      where: { id: 'p-keep', organizationId: 'org1' },
      data: { contactName: '김사장', phone: '010-1234-5678' },
    });
    expect(db.partnerOrganization.deleteMany).toHaveBeenCalledWith({ where: { organizationId: 'org1', id: 'p-merge' } });
  });

  it('감사 로그(PARTNER_MERGE)에 단체명과 건수를 남기고 담당자·연락처는 남기지 않는다', async () => {
    mockMergeData();

    await request(adminApp).post('/api/partners/merge').send({ keepId: 'p-keep', mergeId: 'p-merge' });

    const audit = db.auditLog.create.mock.calls[0]![0].data;
    expect(audit).toMatchObject({
      organizationId: 'org1',
      action: 'PARTNER_MERGE',
      actorUid: 'u1',
      targetType: 'PartnerOrganization',
      targetId: 'p-keep',
      metadata: {
        mergedId: 'p-merge',
        keepName: '미누플레르',
        mergedName: '미누플레르',
        performanceRecordsMoved: 2,
        performanceRecordsDropped: 1,
        typesAdded: ['후원처'],
      },
    });
    expect(JSON.stringify(audit.metadata)).not.toMatch(/김사장|010-1234-5678/);
  });

  it('다른 기관 단체가 섞이면 404이고 아무것도 옮기지 않는다', async () => {
    db.partnerOrganization.findMany.mockResolvedValueOnce([keep]);

    const res = await request(adminApp).post('/api/partners/merge').send({ keepId: 'p-keep', mergeId: 'p-other-org' });

    expect(res.status).toBe(404);
    expect(db.performanceRecord.updateMany).not.toHaveBeenCalled();
    expect(db.partnerOrganization.deleteMany).not.toHaveBeenCalled();
    expect(db.auditLog.create).not.toHaveBeenCalled();
  });

  it('같은 단체끼리는 합칠 수 없다', async () => {
    const res = await request(adminApp).post('/api/partners/merge').send({ keepId: 'p-keep', mergeId: 'p-keep' });
    expect(res.status).toBe(400);
  });

  it('관리자가 아니면 막는다', async () => {
    const employeeApp = makeApp({ role: 'employee', organizationId: 'org1' });
    const res = await request(employeeApp).post('/api/partners/merge').send({ keepId: 'p-keep', mergeId: 'p-merge' });
    expect(res.status).toBe(403);
  });
});
