import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    feedback: { create: vi.fn() },
  },
}));

vi.mock('../lib/discord.js', () => ({
  sendDiscordAlert: vi.fn().mockResolvedValue(undefined),
}));

import router from '../routes/publicFeedbacks.js';
import { prisma } from '../lib/prisma.js';
import { sendDiscordAlert } from '../lib/discord.js';

// 레이트리미터가 모듈 레벨 MemoryStore를 공유하므로 테스트마다 고유 IP를 부여해 격리한다.
// 운영처럼 Firebase Hosting 을 거친 모양(X-Forwarded-For: "클라이언트, Hosting[, peer]")으로 넣는다.
const HOSTING_IP = '66.249.82.97';
let ipSeq = 1;
function makeApp(opts: { peer?: string } = {}) {
  const ip = `10.0.0.${ipSeq++}`;
  const peer = opts.peer ?? HOSTING_IP;
  const app = express();
  app.set('trust proxy', 1); // 운영(index.ts)과 같은 설정
  app.use(express.json());
  app.use((req, _res, next) => {
    // 테스트가 직접 넣은 X-Forwarded-For 가 있으면 그대로 둔다
    req.headers['x-forwarded-for'] ??= `${ip}, ${peer}`;
    next();
  });
  app.use('/api/public-feedbacks', router);
  return app;
}

const validBody = {
  userName: '홍길동',
  userEmail: 'hong@example.com',
  message: '문의드립니다.',
};

describe('POST /api/public-feedbacks — 비로그인 공개 문의', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.feedback.create).mockResolvedValue({ id: 'fb-1' } as never);
  });

  it('정상 입력은 201을 반환한다', async () => {
    const res = await request(makeApp()).post('/api/public-feedbacks').send(validBody);
    expect(res.status).toBe(201);
    expect(prisma.feedback.create).toHaveBeenCalledTimes(1);
  });

  it('Discord 알림에는 이메일 원문 대신 가린 이메일을 보낸다', async () => {
    await request(makeApp()).post('/api/public-feedbacks').send(validBody);
    const alert = vi.mocked(sendDiscordAlert).mock.calls[0]?.[0];
    expect(JSON.stringify(alert)).not.toContain('hong@example.com');
    // '*' 는 Discord 서식 글자라 역슬래시로 무력화된 채 들어간다.
    expect(alert?.fields?.find((f) => f.name === '이메일')?.value).toBe('ho\\*\\*\\*@example.com');
  });

  it('본문·이름의 [글자](주소) 위장 링크는 Discord에서 링크로 바뀌지 않게 막는다', async () => {
    await request(makeApp()).post('/api/public-feedbacks').send({
      ...validBody,
      userName: '[관리자](https://evil.example)',
      message: '확인 부탁드립니다 [공식 안내](https://evil.example/login) **긴급**',
    });
    const alert = vi.mocked(sendDiscordAlert).mock.calls[0]?.[0];
    const texts = [alert?.description ?? '', ...(alert?.fields ?? []).map((f) => f.value)];
    for (const t of texts) {
      // 앞에 역슬래시가 없는 [ ] ( ) * 가 남으면 Discord 가 서식으로 해석한다.
      expect(t).not.toMatch(/(^|[^\\])[[\]()*]/);
    }
    expect(alert?.description).toContain('공식 안내');
  });

  it('필수 필드 누락 시 400을 반환한다', async () => {
    const res = await request(makeApp())
      .post('/api/public-feedbacks')
      .send({ userName: '홍길동', message: '문의' });
    expect(res.status).toBe(400);
    expect(prisma.feedback.create).not.toHaveBeenCalled();
  });

  it('이메일 형식이 아니면 400을 반환한다', async () => {
    const res = await request(makeApp())
      .post('/api/public-feedbacks')
      .send({ ...validBody, userEmail: '이메일아님' });
    expect(res.status).toBe(400);
    expect(prisma.feedback.create).not.toHaveBeenCalled();
  });

  it('이름이 50자를 초과하면 400을 반환한다', async () => {
    const res = await request(makeApp())
      .post('/api/public-feedbacks')
      .send({ ...validBody, userName: '가'.repeat(51) });
    expect(res.status).toBe(400);
  });

  it('문의 내용이 2000자를 초과하면 400을 반환한다', async () => {
    const res = await request(makeApp())
      .post('/api/public-feedbacks')
      .send({ ...validBody, message: 'a'.repeat(2001) });
    expect(res.status).toBe(400);
  });

  it('문자열이 아닌 값(객체 주입)은 400을 반환한다', async () => {
    const res = await request(makeApp())
      .post('/api/public-feedbacks')
      .send({ ...validBody, userName: { $gt: '' } });
    expect(res.status).toBe(400);
  });

  it('같은 IP에서 시간당 5회를 초과하면 429를 반환한다', async () => {
    const app = makeApp();
    for (let i = 0; i < 5; i++) {
      const res = await request(app).post('/api/public-feedbacks').send(validBody);
      expect(res.status).toBe(201);
    }
    const res = await request(app).post('/api/public-feedbacks').send(validBody);
    expect(res.status).toBe(429);
  });

  it('같은 Hosting IP 를 지나는 다른 클라이언트는 서로의 한도를 나눠 쓰지 않는다', async () => {
    // 브라우저 요청은 전부 Hosting 을 거친다 — req.ip(=Hosting)로 세면 전국이 시간당 5건을 나눠 쓴다.
    const app = makeApp();
    for (let i = 0; i < 5; i++) {
      const res = await request(app)
        .post('/api/public-feedbacks')
        .set('X-Forwarded-For', `175.205.123.67, ${HOSTING_IP}`)
        .send(validBody);
      expect(res.status).toBe(201);
    }
    const other = await request(app)
      .post('/api/public-feedbacks')
      .set('X-Forwarded-For', `211.36.140.5, ${HOSTING_IP}`)
      .send(validBody);
    expect(other.status).toBe(201);
  });

  it('run.app 직접 호출로 X-Forwarded-For 를 매번 바꿔도 직접 연결한 주소(peer) 상한에 막힌다', async () => {
    const app = makeApp({ peer: '203.0.113.77' });
    let lastStatus = 0;
    for (let i = 0; i < 200 && lastStatus !== 429; i++) {
      const res = await request(app)
        .post('/api/public-feedbacks')
        .set('X-Forwarded-For', `172.16.${Math.floor(i / 250)}.${i % 250}, 203.0.113.77`)
        .send(validBody);
      lastStatus = res.status;
    }
    expect(lastStatus).toBe(429);
  });
});
