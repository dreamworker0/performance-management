import { describe, it, expect, vi, beforeEach } from 'vitest';

// FCM 토큰의 정본은 PG users.fcmToken이다 (Firestore users 미러 제거).
vi.mock('../lib/prisma.js', () => ({
  prisma: {
    user: { findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn() },
  },
}));

const sendMock = vi.fn();
vi.mock('firebase-admin/messaging', () => ({
  getMessaging: () => ({ send: sendMock }),
}));

const addMock = vi.fn();
vi.mock('firebase-admin/firestore', () => ({
  getFirestore: () => ({
    collection: () => ({ add: addMock }),
  }),
}));

// firebase-admin 14 모듈러 API 전환으로 firebaseAdmin은 App 인스턴스를 app으로
// 직접 내보낸다(이전에는 default로 네임스페이스를 내보내고 admin.app()으로 꺼냈다).
vi.mock('../lib/firebaseAdmin.js', () => ({
  app: {},
  auth: {},
}));

import { sendPushToUser, sendPushToOrgMembers } from '../lib/notification.js';
import { prisma } from '../lib/prisma.js';

beforeEach(() => {
  vi.mocked(prisma.user.findUnique).mockReset();
  vi.mocked(prisma.user.findMany).mockReset();
  vi.mocked(prisma.user.update).mockReset();
  sendMock.mockReset();
  addMock.mockReset();
});

describe('sendPushToUser — PG 토큰 정본', () => {
  it('PG users.fcmToken을 읽어 발송한다', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ fcmToken: 'tok-1' } as never);
    sendMock.mockResolvedValueOnce('ok');

    await sendPushToUser('u1', { title: '제목', body: '본문' });

    expect(vi.mocked(prisma.user.findUnique)).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'u1' } }),
    );
    expect(sendMock).toHaveBeenCalledWith(expect.objectContaining({ token: 'tok-1' }));
  });

  it('토큰이 없으면 발송하지 않는다', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ fcmToken: null } as never);

    await sendPushToUser('u1', { title: 't', body: 'b' });

    expect(sendMock).not.toHaveBeenCalled();
  });

  it('만료 토큰이면 PG에서 토큰을 비운다', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ fcmToken: 'expired' } as never);
    sendMock.mockRejectedValueOnce(
      Object.assign(new Error('gone'), { code: 'messaging/registration-token-not-registered' }),
    );
    vi.mocked(prisma.user.update).mockResolvedValueOnce({} as never);

    await sendPushToUser('u1', { title: 't', body: 'b' });

    expect(vi.mocked(prisma.user.update)).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'u1' }, data: { fcmToken: null } }),
    );
  });
});

describe('sendPushToOrgMembers — PG 멤버 fan-out', () => {
  it('기관의 활성 멤버 중 토큰 보유자에게만 발송한다', async () => {
    vi.mocked(prisma.user.findMany).mockResolvedValueOnce([
      { id: 'u1', fcmToken: 'tok-1' },
      { id: 'u2', fcmToken: 'tok-2' },
    ] as never);
    sendMock.mockResolvedValue('ok');

    const count = await sendPushToOrgMembers('org1', { title: 't', body: 'b' });

    const where = vi.mocked(prisma.user.findMany).mock.calls[0][0]?.where as Record<string, unknown>;
    expect(where.organizationId).toBe('org1');
    expect(sendMock).toHaveBeenCalledTimes(2);
    expect(count).toBe(2);
  });
});
