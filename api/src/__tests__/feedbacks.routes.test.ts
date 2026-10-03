import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

// 1. prisma 모킹
vi.mock('../lib/prisma.js', () => ({
  prisma: {
    feedback: {
      create: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    user: { findUnique: vi.fn() },
  },
}));

// 2. firebase-admin 모킹
// firebase-admin 14 모듈러 API 전환으로 firebaseAdmin은 App 인스턴스를 app으로
// 직접 내보낸다(이전에는 default로 네임스페이스를 내보내고 admin.app()으로 꺼냈다).
// messaging은 firebase-admin/messaging의 getMessaging으로 옮겨져 아래에서 따로 모킹한다.
vi.mock('../lib/firebaseAdmin.js', () => ({
  auth: {},
  app: {},
}));

vi.mock('firebase-admin/firestore', () => ({
  getFirestore: vi.fn(() => ({
    collection: vi.fn(() => ({
      doc: vi.fn(() => ({
        set: vi.fn()
      }))
    }))
  }))
}));

// 3. Discord 웹훅 모킹 — 실제 네트워크 전송 없이 호출 여부만 검증
vi.mock('../lib/discord.js', () => ({
  sendDiscordAlert: vi.fn().mockResolvedValue(undefined),
}));

import router from '../routes/feedbacks.js';
import { prisma } from '../lib/prisma.js';
import { sendDiscordAlert } from '../lib/discord.js';
import { errorHandler } from '../middleware/errorHandler.js';
import type { Role } from '../middleware/auth.js';

import { orgGuard } from '../middleware/orgGuard.js';

function makeApp(opts: { role: Role; uid: string; organizationId: string | null }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, opts);
    next();
  });
  app.use('/api/feedbacks', router);
  app.use(orgGuard);
  app.use(errorHandler);
  return app;
}

const superAdminApp = makeApp({ role: 'superAdmin', uid: 'sa-uid', organizationId: null });

describe('의견 남용·과다 조회 방지', () => {
  it('message가 4000자를 넘으면 400 — Gemini 호출과 저장 모두 막는다', async () => {
    const res = await request(makeApp({ role: 'employee', uid: 'long-uid', organizationId: 'org1' }))
      .post('/api/feedbacks')
      .send({ message: 'ㄱ'.repeat(4001) });

    expect(res.status).toBe(400);
    expect(prisma.feedback.create).not.toHaveBeenCalled();
  });

  it('4000자 이하는 통과한다', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ name: '홍', email: 'h@x.kr', organization: null } as never);
    vi.mocked(prisma.feedback.create).mockResolvedValueOnce({ id: 'f1' } as never);

    const res = await request(makeApp({ role: 'employee', uid: 'ok-uid', organizationId: 'org1' }))
      .post('/api/feedbacks')
      .send({ message: 'ㄱ'.repeat(4000) });

    expect(res.status).toBe(201);
  });

  it('목록은 상한 없이 전량을 내려주지 않는다', async () => {
    vi.mocked(prisma.feedback.findMany).mockResolvedValueOnce([] as never);

    const res = await request(superAdminApp).get('/api/feedbacks');

    expect(res.status).toBe(200);
    expect(vi.mocked(prisma.feedback.findMany).mock.calls[0]?.[0])
      .toMatchObject({ take: 1000, skip: 0 });
  });

  it('목록 limit·offset을 반영하고 상한으로 깎는다', async () => {
    vi.mocked(prisma.feedback.findMany).mockResolvedValue([] as never);

    await request(superAdminApp).get('/api/feedbacks?limit=20&offset=40');
    expect(vi.mocked(prisma.feedback.findMany).mock.calls[0]?.[0]).toMatchObject({ take: 20, skip: 40 });

    await request(superAdminApp).get('/api/feedbacks?limit=99999');
    expect(vi.mocked(prisma.feedback.findMany).mock.calls[1]?.[0]).toMatchObject({ take: 1000 });
  });

  it('같은 사용자가 시간당 10회를 넘겨 등록하면 429', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ name: '홍', email: 'h@x.kr', organization: null } as never);
    vi.mocked(prisma.feedback.create).mockResolvedValue({ id: 'f1' } as never);
    const app = makeApp({ role: 'employee', uid: 'spam-uid', organizationId: 'org1' });

    for (let i = 0; i < 10; i++) {
      const ok = await request(app).post('/api/feedbacks').send({ message: '의견' });
      expect(ok.status).toBe(201);
    }

    const blocked = await request(app).post('/api/feedbacks').send({ message: '의견' });
    expect(blocked.status).toBe(429);
  });
});
const userApp = makeApp({ role: 'employee', uid: 'user-uid', organizationId: 'org1' });

beforeEach(() => {
  vi.mocked(prisma.feedback.create).mockReset();
  vi.mocked(prisma.feedback.findMany).mockReset();
  vi.mocked(prisma.feedback.findUnique).mockReset();
  vi.mocked(prisma.feedback.update).mockReset();
  vi.mocked(prisma.feedback.delete).mockReset();
  vi.mocked(prisma.user.findUnique).mockReset();
  vi.mocked(sendDiscordAlert).mockClear();
});

describe('POST /api/feedbacks', () => {
  it('Zod 검증 실패 시 400을 반환한다 (message 누락)', async () => {
    const res = await request(userApp).post('/api/feedbacks').send({ title: '오류 발생' });
    expect(res.status).toBe(400);
  });

  it('누구나 피드백을 생성할 수 있다 (message -> content 매핑)', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ 
      name: '사용자', 
      email: 'user@test.com',
      organization: { name: '테스트기관' } 
    } as never);
    
    vi.mocked(prisma.feedback.create).mockResolvedValueOnce({ id: 'fb-1', content: '피드백 내용' } as never);

    const res = await request(userApp).post('/api/feedbacks').send({ message: '피드백 내용' });
    expect(res.status).toBe(201);
    expect(vi.mocked(prisma.feedback.create)).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        content: '피드백 내용',
        authorUid: 'user-uid',
        organizationId: 'org1',
      })
    }));
  });

  it('의견 생성 시 관리자 디스코드로 알림을 보낸다', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({
      name: '홍길동',
      email: 'hong@test.com',
      organization: { name: '햇살복지관' },
    } as never);
    vi.mocked(prisma.feedback.create).mockResolvedValueOnce({ id: 'fb-d', content: '건의합니다' } as never);

    const res = await request(userApp).post('/api/feedbacks').send({ message: '건의합니다', category: '기능요청' });
    expect(res.status).toBe(201);
    expect(vi.mocked(sendDiscordAlert)).toHaveBeenCalledTimes(1);
    const arg = vi.mocked(sendDiscordAlert).mock.calls[0]![0];
    expect(arg.description).toContain('건의합니다');
    expect(arg.fields).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: '작성자', value: '홍길동' }),
      expect.objectContaining({ name: '기관', value: '햇살복지관' }),
    ]));
  });

  it('imageUrls에 허용되지 않은 호스트(SSRF 시도)가 있으면 400', async () => {
    const res = await request(userApp).post('/api/feedbacks').send({
      message: '내부망 스캔 시도',
      imageUrls: ['http://169.254.169.254/latest/meta-data/'],
    });
    expect(res.status).toBe(400);
    expect(vi.mocked(prisma.feedback.create)).not.toHaveBeenCalled();
  });

  it('imageUrls가 Firebase Storage 도메인이면 정상 생성', async () => {
    // 허용 범위가 "이 프로젝트 버킷의 feedbacks/ 경로"로 좁아져 픽스처도 실제 업로드 경로 형태를 쓴다.
    vi.stubEnv('FIREBASE_PROJECT_ID', 'test');
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({
      name: '사용자',
      email: 'user@test.com',
      organization: { name: '테스트기관' },
    } as never);
    vi.mocked(prisma.feedback.create).mockResolvedValueOnce({ id: 'fb-img', content: '이미지' } as never);

    const res = await request(userApp).post('/api/feedbacks').send({
      message: '이미지',
      imageUrls: ['https://firebasestorage.googleapis.com/v0/b/test.firebasestorage.app/o/feedbacks%2Fu1%2Fx.png?alt=media'],
    });
    expect(res.status).toBe(201);
    vi.unstubAllEnvs();
  });

  it('organizationId가 없는 사용자(소속 대기/거절)도 피드백을 생성할 수 있다', async () => {
    const noOrgApp = makeApp({ role: 'employee', uid: 'no-org-uid', organizationId: null });
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ 
      name: '소속없는사용자', 
      email: 'noorg@test.com',
      organization: null
    } as never);
    
    vi.mocked(prisma.feedback.create).mockResolvedValueOnce({ id: 'fb-2', content: '소속 전 피드백' } as never);

    const res = await request(noOrgApp).post('/api/feedbacks').send({ message: '소속 전 피드백' });
    expect(res.status).toBe(201);
    expect(vi.mocked(prisma.feedback.create)).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        content: '소속 전 피드백',
        authorUid: 'no-org-uid',
        organizationId: null,
      })
    }));
  });
});

describe('GET /api/feedbacks', () => {
  it('일반 사용자는 403을 반환한다 (슈퍼관리자 전용)', async () => {
    const res = await request(userApp).get('/api/feedbacks');
    expect(res.status).toBe(403);
  });

  it('슈퍼관리자는 전체 피드백을 조회할 수 있다', async () => {
    vi.mocked(prisma.feedback.findMany).mockResolvedValueOnce([
      { id: 'fb-1', content: '내용' } as never,
    ]);

    const res = await request(superAdminApp).get('/api/feedbacks');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(vi.mocked(prisma.feedback.findMany)).toHaveBeenCalledTimes(1);
  });
});

describe('PATCH /api/feedbacks/:id', () => {
  it('일반 사용자는 403을 반환한다', async () => {
    const res = await request(userApp).patch('/api/feedbacks/fb-1').send({ status: 'read' });
    expect(res.status).toBe(403);
  });

  it('슈퍼관리자는 피드백 상태와 답변을 업데이트할 수 있다', async () => {
    vi.mocked(prisma.feedback.findUnique).mockResolvedValueOnce({ id: 'fb-1' } as never);
    vi.mocked(prisma.user.findUnique).mockResolvedValueOnce({ name: '슈퍼관리자' } as never);
    vi.mocked(prisma.feedback.update).mockResolvedValueOnce({ id: 'fb-1', status: 'resolved' } as never);

    const res = await request(superAdminApp)
      .patch('/api/feedbacks/fb-1')
      .send({ status: 'resolved', reply: '처리되었습니다.' });

    expect(res.status).toBe(200);
    expect(vi.mocked(prisma.feedback.update)).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        status: 'resolved',
        reply: '처리되었습니다.',
        repliedBy: '슈퍼관리자',
      })
    }));
  });
});

describe('DELETE /api/feedbacks/:id', () => {
  it('일반 사용자는 403을 반환한다', async () => {
    const res = await request(userApp).delete('/api/feedbacks/fb-1');
    expect(res.status).toBe(403);
  });

  it('슈퍼관리자는 피드백을 삭제할 수 있다', async () => {
    vi.mocked(prisma.feedback.findUnique).mockResolvedValueOnce({ id: 'fb-1' } as never);

    const res = await request(superAdminApp).delete('/api/feedbacks/fb-1');
    expect(res.status).toBe(204);
    expect(vi.mocked(prisma.feedback.delete)).toHaveBeenCalledWith({ where: { id: 'fb-1' } });
  });
});
