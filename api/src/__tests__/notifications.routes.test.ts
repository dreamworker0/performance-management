import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    user: { findUnique: vi.fn(), findMany: vi.fn() },
    inAppNotification: { findMany: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() },
  },
}));

const sendPushToOrgMembers = vi.fn();
const createInAppNotifications = vi.fn();
vi.mock('../lib/notification.js', () => ({
  sendPushToOrgMembers: (...args: unknown[]) => sendPushToOrgMembers(...args),
  createInAppNotifications: (...args: unknown[]) => createInAppNotifications(...args),
}));

import notificationsRouter from '../routes/notifications.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';
import type { Role } from '../middleware/auth.js';

function makeApp(auth: { uid: string; role: Role; organizationId: string | null }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { Object.assign(req, auth); next(); });
  app.use('/api/notifications', notificationsRouter);
  app.use(errorHandler);
  return app;
}

const admin = { uid: 'a1', role: 'admin' as Role, organizationId: 'org1' };

beforeEach(() => {
  vi.mocked(prisma.user.findUnique).mockReset();
  vi.mocked(prisma.user.findMany).mockReset();
  sendPushToOrgMembers.mockReset();
  createInAppNotifications.mockReset();
  vi.mocked(prisma.inAppNotification.findMany).mockReset();
  vi.mocked(prisma.inAppNotification.updateMany).mockReset();
  vi.mocked(prisma.inAppNotification.deleteMany).mockReset();
});

describe('POST /api/notifications/admin-notice — 기관 공지 (Functions sendAdminNotice 이관)', () => {
  it('PG 멤버 전원에 인앱 알림 + 발신자 제외 푸시를 발송한다', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ name: '김관리', email: 'a@x.kr' } as never);
    vi.mocked(prisma.user.findMany).mockResolvedValueOnce([{ id: 'a1' }, { id: 'u2' }, { id: 'u3' }] as never);
    createInAppNotifications.mockResolvedValue(undefined);
    sendPushToOrgMembers.mockResolvedValueOnce(2);

    const res = await request(makeApp(admin))
      .post('/api/notifications/admin-notice')
      .send({ title: '휴관 안내', message: '내일 휴관합니다.' });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, notified: 3, pushed: 2 });
    // 멤버 수만큼 한 건씩이 아니라 한 번에 넣는다(2026-10-16 PG 이관)
    expect(createInAppNotifications).toHaveBeenCalledTimes(1);
    expect(createInAppNotifications).toHaveBeenCalledWith(
      ['a1', 'u2', 'u3'], 'admin_notice', '휴관 안내', '김관리: 내일 휴관합니다.', 'org1',
    );
    expect(sendPushToOrgMembers).toHaveBeenCalledWith(
      'org1', { title: '공지: 휴관 안내', body: '내일 휴관합니다.' }, {}, 'a1',
    );
  });

  it('instructor는 발송 불가(403)', async () => {
    const res = await request(makeApp({ uid: 'i1', role: 'instructor', organizationId: 'org1' }))
      .post('/api/notifications/admin-notice')
      .send({ title: 't', message: 'm' });

    expect(res.status).toBe(403);
    expect(createInAppNotifications).not.toHaveBeenCalled();
  });

  it('teamLeader는 발송 가능', async () => {
    // 프론트는 AdminNotice 버튼을 관리자 화면 헤더에 무조건 그린다. 팀장이 빠져 있어
    // 버튼은 보이는데 누르면 403이었다.
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ name: '박팀장', email: 't@x.kr' } as never);
    vi.mocked(prisma.user.findMany).mockResolvedValueOnce([{ id: 'tl1' }] as never);
    createInAppNotifications.mockResolvedValue(undefined);
    sendPushToOrgMembers.mockResolvedValueOnce(0);

    const res = await request(makeApp({ uid: 'tl1', role: 'teamLeader', organizationId: 'org1' }))
      .post('/api/notifications/admin-notice')
      .send({ title: 't', message: 'm' });

    expect(res.status).toBe(200);
  });

  it('employee는 발송 불가(403)', async () => {
    // 일반 직원이 기관 전체에 "관리자" 명의 공지를 보낼 수 있었다.
    const res = await request(makeApp({ uid: 'e1', role: 'employee', organizationId: 'org1' }))
      .post('/api/notifications/admin-notice')
      .send({ title: 't', message: 'm' });

    expect(res.status).toBe(403);
    expect(createInAppNotifications).not.toHaveBeenCalled();
  });

  it('제목·내용 누락은 400', async () => {
    const res = await request(makeApp(admin))
      .post('/api/notifications/admin-notice')
      .send({ title: '', message: '' });

    expect(res.status).toBe(400);
  });
});

describe('내 인앱 알림 — 2026-10-16 Firestore notifications 에서 PG 로(Firestore 종결 A4)', () => {
  const me = { uid: 'u2', role: 'employee' as Role, organizationId: 'org1' };
  const ROW = { id: 'n1', type: 'admin_notice', title: '휴관', message: '김관리: 내일 휴관', read: false, createdAt: new Date('2026-10-16T01:00:00Z') };

  it('GET / — 본인·본 기관 것만 최근순 20건', async () => {
    vi.mocked(prisma.inAppNotification.findMany).mockResolvedValueOnce([ROW] as never);

    const res = await request(makeApp(me)).get('/api/notifications');

    expect(res.status).toBe(200);
    expect(res.body).toEqual([{ ...ROW, createdAt: '2026-10-16T01:00:00.000Z' }]);
    expect(vi.mocked(prisma.inAppNotification.findMany).mock.calls[0]![0]).toMatchObject({
      where: { organizationId: 'org1', targetUid: 'u2' },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
  });

  it('GET /unread — 읽지 않은 것만 10건(예전 onSnapshot 구독과 같은 조건)', async () => {
    vi.mocked(prisma.inAppNotification.findMany).mockResolvedValueOnce([] as never);

    const res = await request(makeApp(me)).get('/api/notifications/unread');

    expect(res.status).toBe(200);
    expect(vi.mocked(prisma.inAppNotification.findMany).mock.calls[0]![0]).toMatchObject({
      where: { organizationId: 'org1', targetUid: 'u2', read: false },
      take: 10,
    });
  });

  it('POST /read-all — 내 미읽음만 읽음으로, 바뀐 건수를 준다', async () => {
    vi.mocked(prisma.inAppNotification.updateMany).mockResolvedValueOnce({ count: 3 } as never);

    const res = await request(makeApp(me)).post('/api/notifications/read-all');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ updated: 3 });
    expect(vi.mocked(prisma.inAppNotification.updateMany).mock.calls[0]![0]).toEqual({
      where: { organizationId: 'org1', targetUid: 'u2', read: false },
      data: { read: true },
    });
  });

  it('PATCH /:id/read — 조건에 본인·기관을 함께 건다', async () => {
    vi.mocked(prisma.inAppNotification.updateMany).mockResolvedValueOnce({ count: 1 } as never);

    const res = await request(makeApp(me)).patch('/api/notifications/n1/read');

    expect(res.status).toBe(204);
    expect(vi.mocked(prisma.inAppNotification.updateMany).mock.calls[0]![0]).toEqual({
      where: { id: 'n1', organizationId: 'org1', targetUid: 'u2' },
      data: { read: true },
    });
  });

  it('남의 알림·없는 알림은 404 — 읽음도 삭제도', async () => {
    vi.mocked(prisma.inAppNotification.updateMany).mockResolvedValueOnce({ count: 0 } as never);
    vi.mocked(prisma.inAppNotification.deleteMany).mockResolvedValueOnce({ count: 0 } as never);

    expect((await request(makeApp(me)).patch('/api/notifications/other/read')).status).toBe(404);
    expect((await request(makeApp(me)).delete('/api/notifications/other')).status).toBe(404);
  });

  it('DELETE /:id — 본인 것을 지운다', async () => {
    vi.mocked(prisma.inAppNotification.deleteMany).mockResolvedValueOnce({ count: 1 } as never);

    const res = await request(makeApp(me)).delete('/api/notifications/n1');

    expect(res.status).toBe(204);
    expect(vi.mocked(prisma.inAppNotification.deleteMany).mock.calls[0]![0]).toEqual({
      where: { id: 'n1', organizationId: 'org1', targetUid: 'u2' },
    });
  });

  it('기관 정보가 없으면 403 — DB 를 건드리지 않는다', async () => {
    const res = await request(makeApp({ uid: 'u9', role: 'employee', organizationId: null })).get('/api/notifications/unread');

    expect(res.status).toBe(403);
    expect(prisma.inAppNotification.findMany).not.toHaveBeenCalled();
  });
});
