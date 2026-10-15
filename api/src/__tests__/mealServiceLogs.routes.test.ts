import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

// 급식 운영일지 — Firestore mealServiceLogs 에서 PG 로 옮겼다(2026-10-15, Firestore 종결 A1).
// Firestore 시절에는 작성자·사업명을 클라이언트가 채웠다. 이제 서버가 정하고 검증한다.

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    mealServiceLog: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
    category: { findFirst: vi.fn() },
    user: { findFirst: vi.fn() },
  },
}));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));
// 이 도메인은 더 이상 Firestore 를 쓰지 않는다 — 건드리면 바로 드러나게 한다.
vi.mock('firebase-admin/firestore', () => ({
  getFirestore: () => { throw new Error('급식 운영일지가 Firestore 를 건드렸다'); },
}));

import router from '../routes/mealServiceLogs.js';
import { isAllowedPhotoUrl } from '../services/mealServiceLogService.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';
import type { Role } from '../middleware/auth.js';

function makeApp(role: Role = 'nutritionist', uid = 'u-nut', organizationId: string | null = 'org1') {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { Object.assign(req, { role, uid, organizationId }); next(); });
  app.use('/api/meal-service-logs', router);
  app.use(errorHandler);
  return app;
}

const log = prisma.mealServiceLog;
const PHOTO = 'https://firebasestorage.googleapis.com/v0/b/proj.firebasestorage.app/o/mealServicePhotos%2Forg1%2F2026-10-15_1_0.jpg?alt=media&token=t';
const validBody = { categoryId: 'cat-meal', date: '2026-10-15', menu: ' 비빔밥 ', photoUrls: [PHOTO], personnel: '3명' };

beforeEach(() => {
  for (const fn of [log.findMany, log.findFirst, log.create, log.update, log.delete, prisma.category.findFirst, prisma.user.findFirst]) {
    vi.mocked(fn).mockReset();
  }
});

describe('GET /api/meal-service-logs', () => {
  it('본인 일지만 자기 기관에서 최신 날짜순으로 상한을 두고 조회한다', async () => {
    vi.mocked(log.findMany).mockResolvedValueOnce([{ id: 'l1' }] as never);

    const res = await request(makeApp()).get('/api/meal-service-logs');

    expect(res.status).toBe(200);
    const arg = vi.mocked(log.findMany).mock.calls[0]![0]!;
    expect(arg.where).toEqual({ organizationId: 'org1', createdById: 'u-nut' });
    expect(arg.orderBy).toEqual([{ date: 'desc' }, { createdAt: 'desc' }]);
    expect(arg.take).toBeGreaterThan(0);
  });

  it('기관 정보가 없으면 403', async () => {
    const res = await request(makeApp('nutritionist', 'u-nut', null)).get('/api/meal-service-logs');
    expect(res.status).toBe(403);
  });
});

describe('GET /api/meal-service-logs/existing', () => {
  it('같은 사업·날짜의 본인 일지를 자기 기관에서 찾는다', async () => {
    vi.mocked(log.findFirst).mockResolvedValueOnce(null);

    const res = await request(makeApp()).get('/api/meal-service-logs/existing?categoryId=cat-meal&date=2026-10-15');

    expect(res.status).toBe(200);
    expect(res.body).toBeNull();
    expect(vi.mocked(log.findFirst).mock.calls[0]![0]!.where)
      .toEqual({ organizationId: 'org1', categoryId: 'cat-meal', date: '2026-10-15', createdById: 'u-nut' });
  });

  it('날짜 형식이 틀리면 400', async () => {
    const res = await request(makeApp()).get('/api/meal-service-logs/existing?categoryId=c&date=2026/10/15');
    expect(res.status).toBe(400);
  });
});

describe('POST /api/meal-service-logs', () => {
  it('작성자·사업명은 서버가 정한다 — 클라이언트가 보낸 값은 쓰지 않는다', async () => {
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({ name: '경로식당' } as never);
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce({ name: '김영양' } as never);
    vi.mocked(log.create).mockResolvedValueOnce({ id: 'l1' } as never);

    const res = await request(makeApp()).post('/api/meal-service-logs').send({
      ...validBody,
      // 예전 클라이언트가 보내던 값 — 무시돼야 한다
      createdById: 'someone-else', createdByName: '가짜', categoryName: '가짜 사업', organizationId: 'org2',
    });

    expect(res.status).toBe(201);
    expect(vi.mocked(prisma.category.findFirst).mock.calls[0]![0]!.where)
      .toEqual({ id: 'cat-meal', organizationId: 'org1', isMealService: true, isLeaf: true });
    expect(vi.mocked(prisma.user.findFirst).mock.calls[0]![0]!.where).toEqual({ id: 'u-nut', organizationId: 'org1' });
    expect(vi.mocked(log.create).mock.calls[0]![0]!.data).toEqual({
      organizationId: 'org1',
      categoryId: 'cat-meal',
      categoryName: '경로식당',
      date: '2026-10-15',
      menu: '비빔밥',
      photoUrls: [PHOTO],
      personnel: '3명',
      issues: '',
      unreceivedReason: '',
      notes: '',
      createdById: 'u-nut',
      createdByName: '김영양',
    });
  });

  it('우리 기관 급식 사업이 아니면 400 — 다른 기관 사업·급식 아닌 사업 모두', async () => {
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce(null);
    const res = await request(makeApp()).post('/api/meal-service-logs').send(validBody);
    expect(res.status).toBe(400);
    expect(log.create).not.toHaveBeenCalled();
  });

  it('다른 기관 Storage 경로의 사진은 받지 않는다', async () => {
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({ name: '경로식당' } as never);
    const otherOrgPhoto = PHOTO.replace('%2Forg1%2F', '%2Forg2%2F');
    const res = await request(makeApp()).post('/api/meal-service-logs').send({ ...validBody, photoUrls: [otherOrgPhoto] });
    expect(res.status).toBe(400);
    expect(log.create).not.toHaveBeenCalled();
  });

  it('같은 사업·날짜에 이미 쓴 일지가 있으면 409', async () => {
    vi.mocked(prisma.category.findFirst).mockResolvedValueOnce({ name: '경로식당' } as never);
    vi.mocked(prisma.user.findFirst).mockResolvedValueOnce({ name: '김영양' } as never);
    vi.mocked(log.create).mockRejectedValueOnce(Object.assign(new Error('unique'), { code: 'P2002' }));

    const res = await request(makeApp()).post('/api/meal-service-logs').send(validBody);

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('같은 날짜·사업으로 작성한 일지가 이미 있습니다.');
  });

  it('필수 칸이 빠지면 400', async () => {
    const res = await request(makeApp()).post('/api/meal-service-logs').send({ date: '2026-10-15' });
    expect(res.status).toBe(400);
  });
});

describe('PATCH·DELETE /api/meal-service-logs/:id', () => {
  it('작성자는 내용을 고칠 수 있다 — 자기 기관 조건으로 고친다', async () => {
    vi.mocked(log.findFirst).mockResolvedValueOnce({ id: 'l1', createdById: 'u-nut' } as never);
    vi.mocked(log.update).mockResolvedValueOnce({ id: 'l1' } as never);

    const res = await request(makeApp()).patch('/api/meal-service-logs/l1').send({ menu: '국수' });

    expect(res.status).toBe(200);
    expect(vi.mocked(log.findFirst).mock.calls[0]![0]!.where).toEqual({ id: 'l1', organizationId: 'org1' });
    expect(vi.mocked(log.update).mock.calls[0]![0]!).toMatchObject({ where: { id: 'l1', organizationId: 'org1' }, data: { menu: '국수' } });
  });

  it('남이 쓴 일지는 일반 직원이 고치거나 지울 수 없다', async () => {
    vi.mocked(log.findFirst).mockResolvedValue({ id: 'l1', createdById: 'u-other' } as never);

    expect((await request(makeApp()).patch('/api/meal-service-logs/l1').send({ menu: 'x' })).status).toBe(403);
    expect((await request(makeApp()).delete('/api/meal-service-logs/l1')).status).toBe(403);
    expect(log.update).not.toHaveBeenCalled();
    expect(log.delete).not.toHaveBeenCalled();
  });

  it('기관 관리자는 남이 쓴 일지를 지울 수 있다 (예전 rules 와 같다)', async () => {
    vi.mocked(log.findFirst).mockResolvedValueOnce({ id: 'l1', createdById: 'u-other' } as never);
    vi.mocked(log.delete).mockResolvedValueOnce({} as never);

    const res = await request(makeApp('admin', 'u-admin')).delete('/api/meal-service-logs/l1');

    expect(res.status).toBe(204);
    expect(vi.mocked(log.delete).mock.calls[0]![0]!.where).toEqual({ id: 'l1', organizationId: 'org1' });
  });

  it('다른 기관 일지는 404 — 손대지 않는다', async () => {
    vi.mocked(log.findFirst).mockResolvedValueOnce(null);
    const res = await request(makeApp('admin', 'u-admin')).delete('/api/meal-service-logs/l-of-org2');
    expect(res.status).toBe(404);
    expect(log.delete).not.toHaveBeenCalled();
  });

  it('수정할 때도 다른 기관 사진 URL 은 받지 않는다', async () => {
    vi.mocked(log.findFirst).mockResolvedValueOnce({ id: 'l1', createdById: 'u-nut' } as never);
    const res = await request(makeApp()).patch('/api/meal-service-logs/l1')
      .send({ photoUrls: ['https://evil.example.com/a.jpg'] });
    expect(res.status).toBe(400);
    expect(log.update).not.toHaveBeenCalled();
  });
});

describe('isAllowedPhotoUrl', () => {
  it('그 기관의 Storage 급식 사진 경로만 받는다', () => {
    expect(isAllowedPhotoUrl('org1', PHOTO)).toBe(true);
    expect(isAllowedPhotoUrl('org2', PHOTO)).toBe(false);
    expect(isAllowedPhotoUrl('org1', PHOTO.replace('https:', 'http:'))).toBe(false);
    expect(isAllowedPhotoUrl('org1', PHOTO.replace('firebasestorage.googleapis.com', 'evil.com'))).toBe(false);
    expect(isAllowedPhotoUrl('org1', PHOTO.replace('mealServicePhotos', 'organizations'))).toBe(false);
    expect(isAllowedPhotoUrl('org1', 'not a url')).toBe(false);
  });
});
