import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    user: { findUnique: vi.fn(), findMany: vi.fn() },
  },
}));

const sendPushToOrgMembers = vi.fn();
const createInAppNotification = vi.fn();
vi.mock('../lib/notification.js', () => ({
  sendPushToOrgMembers: (...args: unknown[]) => sendPushToOrgMembers(...args),
  createInAppNotification: (...args: unknown[]) => createInAppNotification(...args),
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
  createInAppNotification.mockReset();
});

describe('POST /api/notifications/admin-notice — 기관 공지 (Functions sendAdminNotice 이관)', () => {
  it('PG 멤버 전원에 인앱 알림 + 발신자 제외 푸시를 발송한다', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ name: '김관리', email: 'a@x.kr' } as never);
    vi.mocked(prisma.user.findMany).mockResolvedValueOnce([{ id: 'a1' }, { id: 'u2' }, { id: 'u3' }] as never);
    createInAppNotification.mockResolvedValue(undefined);
    sendPushToOrgMembers.mockResolvedValueOnce(2);

    const res = await request(makeApp(admin))
      .post('/api/notifications/admin-notice')
      .send({ title: '휴관 안내', message: '내일 휴관합니다.' });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, notified: 3, pushed: 2 });
    expect(createInAppNotification).toHaveBeenCalledTimes(3);
    expect(createInAppNotification).toHaveBeenCalledWith(
      'u2', 'admin_notice', '휴관 안내', '김관리: 내일 휴관합니다.', 'org1',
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
    expect(createInAppNotification).not.toHaveBeenCalled();
  });

  it('teamLeader는 발송 가능', async () => {
    // 프론트는 AdminNotice 버튼을 관리자 화면 헤더에 무조건 그린다. 팀장이 빠져 있어
    // 버튼은 보이는데 누르면 403이었다.
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ name: '박팀장', email: 't@x.kr' } as never);
    vi.mocked(prisma.user.findMany).mockResolvedValueOnce([{ id: 'tl1' }] as never);
    createInAppNotification.mockResolvedValue(undefined);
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
    expect(createInAppNotification).not.toHaveBeenCalled();
  });

  it('제목·내용 누락은 400', async () => {
    const res = await request(makeApp(admin))
      .post('/api/notifications/admin-notice')
      .send({ title: '', message: '' });

    expect(res.status).toBe(400);
  });
});
