import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    $transaction: vi.fn(async (ops: unknown[]) => Promise.all(ops)),
    user: { findUnique: vi.fn(), findMany: vi.fn() },
    auditLog: { create: vi.fn() },
    inAppNotification: { findMany: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() },
    orgNotice: { create: vi.fn(), deleteMany: vi.fn(), findMany: vi.fn(), findFirst: vi.fn() },
    orgNoticeRecipient: { updateMany: vi.fn(), findMany: vi.fn() },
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
  vi.mocked(prisma.orgNotice.create).mockReset();
  vi.mocked(prisma.orgNotice.create).mockResolvedValue({ id: 'k1' } as never);
  vi.mocked(prisma.orgNotice.deleteMany).mockReset();
  vi.mocked(prisma.orgNotice.deleteMany).mockResolvedValue({ count: 1 } as never);
  vi.mocked(prisma.orgNotice.findMany).mockReset();
  vi.mocked(prisma.orgNotice.findFirst).mockReset();
  vi.mocked(prisma.orgNoticeRecipient.updateMany).mockReset();
  vi.mocked(prisma.orgNoticeRecipient.findMany).mockReset();
  vi.mocked(prisma.orgNoticeRecipient.findMany).mockResolvedValue([]);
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

describe('공지 모아보기·읽음 확인', () => {
  const staff = { uid: 'u2', role: 'employee' as Role, organizationId: 'org1' };
  const at = new Date('2026-12-25T01:00:00Z');
  const base = { id: 'k1', title: '휴관', message: '내일 휴관', createdAt: at, sender: { name: '김관리' } };

  it('공지를 보내면 원본을 남기고, 받는 사람 명단에서 보낸 사람은 뺀다', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ name: '김관리', email: 'a@x.kr' } as never);
    vi.mocked(prisma.user.findMany).mockResolvedValueOnce([{ id: 'a1' }, { id: 'u2' }] as never);

    const res = await request(makeApp(admin)).post('/api/notifications/admin-notice').send({ title: '휴관', message: '내일 휴관' });

    expect(res.status).toBe(200);
    expect(vi.mocked(prisma.orgNotice.create).mock.calls[0]![0].data).toEqual({
      organizationId: 'org1', senderUid: 'a1', title: '휴관', message: '내일 휴관',
      recipients: { createMany: { data: [{ userId: 'u2', organizationId: 'org1' }] } },
    });
  });

  it('원본 저장에 실패하면 알림도 푸시도 보내지 않는다', async () => {
    vi.mocked(prisma.user.findMany).mockResolvedValueOnce([{ id: 'u2' }] as never);
    vi.mocked(prisma.orgNotice.create).mockRejectedValueOnce(new Error('db'));

    const res = await request(makeApp(admin)).post('/api/notifications/admin-notice').send({ title: 't', message: 'm' });

    expect(res.status).toBe(500);
    expect(createInAppNotifications).not.toHaveBeenCalled();
    expect(sendPushToOrgMembers).not.toHaveBeenCalled();
  });

  it('알림 저장에 실패하면 남긴 원본을 거둔다 — 다시 보낼 때 두 번 남지 않게', async () => {
    vi.mocked(prisma.user.findMany).mockResolvedValueOnce([{ id: 'u2' }] as never);
    createInAppNotifications.mockRejectedValueOnce(new Error('db'));

    const res = await request(makeApp(admin)).post('/api/notifications/admin-notice').send({ title: 't', message: 'm' });

    expect(res.status).toBe(500);
    expect(prisma.orgNotice.deleteMany).toHaveBeenCalledWith({ where: { id: 'k1', organizationId: 'org1' } });
    expect(sendPushToOrgMembers).not.toHaveBeenCalled();
  });

  it('보낸 사람이 users 표에 없으면 보낸 사람을 비우고 보낸다', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce(null);
    vi.mocked(prisma.user.findMany).mockResolvedValueOnce([{ id: 'u2' }] as never);

    const res = await request(makeApp(admin)).post('/api/notifications/admin-notice').send({ title: 't', message: 'm' });

    expect(res.status).toBe(200);
    expect(vi.mocked(prisma.orgNotice.create).mock.calls[0]![0].data).toMatchObject({ senderUid: null });
  });

  it('관리자는 기관의 모든 공지와 읽은 인원을 본다', async () => {
    vi.mocked(prisma.orgNotice.findMany).mockResolvedValueOnce([
      { ...base, recipients: [{ userId: 'u2', readAt: at }, { userId: 'u3', readAt: null }] },
    ] as never);

    const res = await request(makeApp(admin)).get('/api/notifications/notices');

    expect(res.body).toEqual({
      items: [{
        id: 'k1', title: '휴관', message: '내일 휴관', createdAt: at.toISOString(),
        senderName: '김관리', unread: false, recipientCount: 2, readCount: 1,
      }],
      nextCursor: null,
    });
    expect(vi.mocked(prisma.orgNotice.findMany).mock.calls[0]![0]!.where).toEqual({ organizationId: 'org1' });
  });

  it.each(['employee', 'instructor', 'nutritionist'] as Role[])('%s는 받은 공지만 보고 읽은 인원은 받지 않는다', async (role) => {
    vi.mocked(prisma.orgNotice.findMany).mockResolvedValueOnce([{ ...base, recipients: [{ readAt: null }] }] as never);

    const res = await request(makeApp({ ...staff, role })).get('/api/notifications/notices');

    expect(res.body.items[0]).toEqual({
      id: 'k1', title: '휴관', message: '내일 휴관', createdAt: at.toISOString(), senderName: '김관리', unread: true,
    });
    expect(vi.mocked(prisma.orgNotice.findMany).mock.calls[0]![0]!.where).toEqual({
      organizationId: 'org1', OR: [{ recipients: { some: { userId: 'u2' } } }, { senderUid: 'u2' }],
    });
  });

  it('20건이 넘으면 다음 쪽 표시를 주고, 받은 표시로 이어서 조회한다', async () => {
    const rows = Array.from({ length: 21 }, (_, i) => ({ ...base, id: `k${i}`, recipients: [] }));
    vi.mocked(prisma.orgNotice.findMany).mockResolvedValueOnce(rows as never).mockResolvedValueOnce([] as never);

    const res = await request(makeApp(admin)).get('/api/notifications/notices');
    expect(res.body.items).toHaveLength(20);
    expect(res.body.nextCursor).toBe('k19');

    await request(makeApp(admin)).get('/api/notifications/notices?cursor=k19');
    expect(vi.mocked(prisma.orgNotice.findMany).mock.calls[1]![0]).toMatchObject({ cursor: { id: 'k19' }, skip: 1 });
  });

  it('읽은 사람 명단은 관리자·팀장만 — 직원은 403', async () => {
    const res = await request(makeApp(staff)).get('/api/notifications/notices/k1/readers');

    expect(res.status).toBe(403);
    expect(prisma.orgNoticeRecipient.findMany).not.toHaveBeenCalled();
  });

  it('읽은 사람 명단 — 이름과 읽은 시각', async () => {
    vi.mocked(prisma.orgNotice.findFirst).mockResolvedValueOnce({ id: 'k1' } as never);
    vi.mocked(prisma.orgNoticeRecipient.findMany).mockResolvedValueOnce([{ userId: 'u2', readAt: null, user: { name: '이직원' } }] as never);

    const res = await request(makeApp(admin)).get('/api/notifications/notices/k1/readers');

    expect(res.body).toEqual([{ userId: 'u2', name: '이직원', readAt: null }]);
    expect(vi.mocked(prisma.orgNotice.findFirst).mock.calls[0]![0]!.where).toEqual({ id: 'k1', organizationId: 'org1' });
  });

  it('다른 기관 공지의 명단은 404', async () => {
    vi.mocked(prisma.orgNotice.findFirst).mockResolvedValueOnce(null);

    expect((await request(makeApp(admin)).get('/api/notifications/notices/other/readers')).status).toBe(404);
    expect(prisma.orgNoticeRecipient.findMany).not.toHaveBeenCalled();
  });

  it('하나 읽음 — 내 것 중 아직 안 읽은 것만 바꿔 처음 읽은 시각을 지킨다', async () => {
    const res = await request(makeApp(staff)).post('/api/notifications/notices/k1/read');

    expect(res.status).toBe(204);
    expect(vi.mocked(prisma.orgNoticeRecipient.updateMany).mock.calls[0]![0].where).toEqual({
      organizationId: 'org1', userId: 'u2', readAt: null, noticeId: 'k1',
    });
  });

  it('종을 열면(read-all) 종에 보이는 최근 20건 중 안 읽은 공지만 읽음이 된다', async () => {
    vi.mocked(prisma.inAppNotification.updateMany).mockResolvedValueOnce({ count: 1 } as never);
    vi.mocked(prisma.orgNoticeRecipient.findMany).mockResolvedValueOnce([
      { noticeId: 'k2', readAt: null }, { noticeId: 'k1', readAt: at },
    ] as never);

    await request(makeApp(staff)).post('/api/notifications/read-all');

    expect(vi.mocked(prisma.orgNoticeRecipient.updateMany).mock.calls[0]![0].where).toEqual({
      organizationId: 'org1', userId: 'u2', readAt: null, noticeId: { in: ['k2'] },
    });
    expect(vi.mocked(prisma.orgNoticeRecipient.findMany).mock.calls[0]![0]).toMatchObject({ take: 20 });
  });
});

describe('DELETE /notices/:id — 보낸 공지 삭제', () => {
  const at = new Date('2026-12-25T01:00:00Z');
  beforeEach(() => {
    vi.mocked(prisma.inAppNotification.findMany).mockResolvedValue([]);
    vi.mocked(prisma.auditLog.create).mockReset();
    vi.mocked(prisma.auditLog.create).mockResolvedValue({} as never);
  });
  const row = { senderUid: 'tl1', title: '휴관', message: '내일 휴관', createdAt: at, _count: { recipients: 6 } };
  const leader = { uid: 'tl1', role: 'teamLeader' as Role, organizationId: 'org1' };
  const nothingDeleted = () => {
    expect(prisma.orgNotice.deleteMany).not.toHaveBeenCalled();
    expect(prisma.inAppNotification.deleteMany).not.toHaveBeenCalled();
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  };

  it.each([[admin, false], [leader, true]])('지운 사람과 공지 정보를 감사 로그에 남기되 제목·내용은 넣지 않는다 (%o)', async (who, sentByActor) => {
    vi.mocked(prisma.orgNotice.findFirst).mockResolvedValueOnce(row as never);

    await request(makeApp(who)).delete('/api/notifications/notices/k1');

    const { data } = vi.mocked(prisma.auditLog.create).mock.calls[0]![0];
    expect(data).toMatchObject({
      organizationId: 'org1', action: 'NOTICE_DELETE', actorUid: who.uid, targetType: 'OrgNotice', targetId: 'k1',
      metadata: { sentAt: at.toISOString(), recipientCount: 6, sentByActor },
    });
    expect(JSON.stringify(data)).not.toContain('휴관');
  });

  it('그 사이 이미 지워졌으면 404 — 감사 로그에 두 번 남기지 않는다', async () => {
    vi.mocked(prisma.orgNotice.findFirst).mockResolvedValueOnce(row as never);
    vi.mocked(prisma.orgNotice.deleteMany).mockResolvedValueOnce({ count: 0 } as never);

    expect((await request(makeApp(admin)).delete('/api/notifications/notices/k1')).status).toBe(404);
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });

  it('감사 로그를 못 남겨도 삭제는 성공으로 답한다', async () => {
    vi.mocked(prisma.orgNotice.findFirst).mockResolvedValueOnce(row as never);
    vi.mocked(prisma.auditLog.create).mockRejectedValueOnce(new Error('db'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});

    expect((await request(makeApp(admin)).delete('/api/notifications/notices/k1')).status).toBe(204);
    spy.mockRestore();
  });

  // LIKE 로 견주면 % _ 는 아무 글자나 맞고 \ 는 뒤 글자를 삼킨다 — 글 그대로 견줘야 한다
  it.each(['내일 휴관', '참여율 50%_이상 C:\\공유'])('관리자는 남이 보낸 공지(%s)도 지우고, 알림 종에 남은 같은 공지만 함께 지운다', async (message) => {
    vi.mocked(prisma.orgNotice.findFirst).mockResolvedValueOnce({ ...row, message } as never);
    vi.mocked(prisma.inAppNotification.findMany).mockResolvedValueOnce([
      { message: `박팀장: ${message}` }, { message: '박팀장: 참여율 50점 이상 C:공유' },
    ] as never);

    const res = await request(makeApp(admin)).delete('/api/notifications/notices/k1');

    expect(res.status).toBe(204);
    expect(prisma.orgNotice.deleteMany).toHaveBeenCalledWith({ where: { id: 'k1', organizationId: 'org1' } });
    expect(vi.mocked(prisma.inAppNotification.deleteMany).mock.calls[0]![0]).toEqual({
      where: {
        organizationId: 'org1', type: 'admin_notice', title: '휴관', message: { in: [`박팀장: ${message}`] },
        createdAt: { gte: new Date('2026-12-25T00:59:55Z'), lte: new Date('2026-12-25T01:01:00Z') },
      },
    });
  });

  it('팀장은 본인이 보낸 공지를 지울 수 있다', async () => {
    vi.mocked(prisma.orgNotice.findFirst).mockResolvedValueOnce(row as never);

    expect((await request(makeApp(leader)).delete('/api/notifications/notices/k1')).status).toBe(204);
  });

  it.each(['a1', null])('팀장은 남이 보낸 공지(보낸 사람 %s)를 지울 수 없다(403)', async (senderUid) => {
    vi.mocked(prisma.orgNotice.findFirst).mockResolvedValueOnce({ ...row, senderUid } as never);

    expect((await request(makeApp(leader)).delete('/api/notifications/notices/k1')).status).toBe(403);
    nothingDeleted();
  });

  it.each(['employee', 'instructor', 'nutritionist'] as Role[])('%s는 삭제 불가(403)', async (role) => {
    const res = await request(makeApp({ uid: 'u2', role, organizationId: 'org1' })).delete('/api/notifications/notices/k1');

    expect(res.status).toBe(403);
    expect(prisma.orgNotice.findFirst).not.toHaveBeenCalled();
    nothingDeleted();
  });

  it('다른 기관 공지·없는 공지는 404', async () => {
    vi.mocked(prisma.orgNotice.findFirst).mockResolvedValueOnce(null);

    expect((await request(makeApp(admin)).delete('/api/notifications/notices/other')).status).toBe(404);
    expect(vi.mocked(prisma.orgNotice.findFirst).mock.calls[0]![0]!.where).toEqual({ id: 'other', organizationId: 'org1' });
    nothingDeleted();
  });

  it('목록은 내가 보낸 공지에만 sentByMe 를 붙이고 보낸 사람 id 는 주지 않는다', async () => {
    const base = { title: 't', message: 'm', createdAt: at, sender: { name: '박팀장' }, recipients: [] };
    vi.mocked(prisma.orgNotice.findMany).mockResolvedValueOnce([
      { ...base, id: 'k1', senderUid: 'tl1' }, { ...base, id: 'k2', senderUid: 'a1' },
    ] as never);

    const res = await request(makeApp(leader)).get('/api/notifications/notices');

    expect(res.body.items[0].sentByMe).toBe(true);
    expect(res.body.items[1]).not.toHaveProperty('sentByMe');
    expect(res.body.items[0]).not.toHaveProperty('senderUid');
  });
});
