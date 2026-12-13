import { describe, it, expect } from 'vitest';
import type { Request } from 'express';
import express from 'express';
import request from 'supertest';
import { createAuthFailureLimiter, createApplicationIpLimiter, generalRateLimitKey } from '../middleware/rateLimits.js';

// 전역 limiter는 서명 검증 전 토큰 해시로 버킷을 나눈다. 요청마다 다른 가짜 Bearer를 붙이면
// 매번 새 버킷이라 제한이 없었다. 인증 실패(401)만 IP로 세는 limiter가 이를 막는다.
function makeApp(max: number) {
  const app = express();
  app.set('trust proxy', false);
  app.use(createAuthFailureLimiter({ max, peerMax: 1000, windowMs: 60_000 }));
  app.get('/ok', (_req, res) => res.json({ ok: true }));
  app.get('/denied', (_req, res) => res.status(401).json({ error: '유효하지 않은 토큰입니다.' }));
  return app;
}

// 2026-12-13 보안 점검 #3 — 구글 계정을 여러 개 만들면 uid당 3회 제한을 계정 수만큼 늘릴 수 있었다.
describe('기관 신청 IP limiter', () => {
  it('같은 IP에서 시간당 10회를 넘으면 429', async () => {
    const app = express();
    app.set('trust proxy', false);
    app.post('/apply', ...createApplicationIpLimiter(), (_req, res) => res.status(201).json({ ok: true }));
    for (let i = 0; i < 10; i++) {
      expect((await request(app).post('/apply')).status).toBe(201);
    }
    expect((await request(app).post('/apply')).status).toBe(429);
  });
});

describe('인증 실패 limiter', () => {
  it('같은 IP의 401이 한도를 넘으면 토큰이 매번 달라도 429로 막는다', async () => {
    const app = makeApp(3);
    for (let i = 0; i < 3; i++) {
      const res = await request(app).get('/denied').set('Authorization', `Bearer fake-${i}`);
      expect(res.status).toBe(401);
    }
    const blocked = await request(app).get('/denied').set('Authorization', 'Bearer fake-new');
    expect(blocked.status).toBe(429);
  });

  it('성공한 요청은 세지 않는다(사무실 공유 IP의 정상 사용자를 막지 않는다)', async () => {
    const app = makeApp(3);
    for (let i = 0; i < 10; i++) {
      const res = await request(app).get('/ok');
      expect(res.status).toBe(200);
    }
  });
});

// ── Firebase Hosting 경유 요청의 IP (2026-10-05 운영 로그) ───────────────────
// 브라우저 요청은 Hosting rewrite 를 거쳐 와서 X-Forwarded-For 가 "실제 클라이언트, Hosting" 이다.
// trust proxy=1 의 req.ip 는 맨 오른쪽(Hosting)이라 전국 사용자가 Hosting IP 몇 개의 버킷을 나눠 썼다.
const HOSTING_IP = '66.249.82.97';

function makeProdLikeApp(max: number, peerMax: number) {
  const app = express();
  app.set('trust proxy', 1); // 운영(index.ts)과 같은 설정
  app.use(createAuthFailureLimiter({ max, peerMax, windowMs: 60_000 }));
  app.get('/denied', (_req, res) => res.status(401).json({ error: '유효하지 않은 토큰입니다.' }));
  return app;
}

describe('인증 실패 limiter — Hosting 경유', () => {
  it('한 클라이언트가 한도를 넘어도 같은 Hosting IP 를 지나는 다른 클라이언트는 막히지 않는다', async () => {
    const app = makeProdLikeApp(3, 100);
    for (let i = 0; i < 3; i++) {
      const res = await request(app).get('/denied').set('X-Forwarded-For', `175.205.123.67, ${HOSTING_IP}`);
      expect(res.status).toBe(401);
    }
    const attacker = await request(app).get('/denied').set('X-Forwarded-For', `175.205.123.67, ${HOSTING_IP}`);
    expect(attacker.status).toBe(429);

    const other = await request(app).get('/denied').set('X-Forwarded-For', `211.36.140.5, ${HOSTING_IP}`);
    expect(other.status).toBe(401);
  });

  it('클라이언트가 X-Forwarded-For 앞쪽을 위조해도 Hosting 이 덧붙인 실제 주소로 센다', async () => {
    const app = makeProdLikeApp(3, 100);
    for (let i = 0; i < 3; i++) {
      await request(app).get('/denied').set('X-Forwarded-For', `1.1.1.${i}, 175.205.123.67, ${HOSTING_IP}`);
    }
    const blocked = await request(app).get('/denied').set('X-Forwarded-For', `9.9.9.9, 175.205.123.67, ${HOSTING_IP}`);
    expect(blocked.status).toBe(429);
  });

  it('run.app 직접 호출로 X-Forwarded-For 를 매번 바꿔도 직접 연결한 주소(peer) 상한에 막힌다', async () => {
    // 직접 호출이면 Cloud Run 앞단이 호출자 실제 주소를 맨 오른쪽에 덧붙인다 — 그 값은 위조할 수 없다.
    const app = makeProdLikeApp(3, 5);
    for (let i = 0; i < 5; i++) {
      const res = await request(app).get('/denied').set('X-Forwarded-For', `10.0.0.${i}, 203.0.113.9`);
      expect(res.status).toBe(401);
    }
    const blocked = await request(app).get('/denied').set('X-Forwarded-For', '10.0.0.99, 203.0.113.9');
    expect(blocked.status).toBe(429);
  });
});

describe('전역 limiter 키', () => {
  function fakeReq(headers: Record<string, string>): Request {
    return { headers, socket: { remoteAddress: '169.254.1.1' }, ip: HOSTING_IP } as unknown as Request;
  }

  it('토큰이 없으면 Hosting 이 본 실제 클라이언트 IP 로 나눈다', () => {
    const a = generalRateLimitKey(fakeReq({ 'x-forwarded-for': `175.205.123.67, ${HOSTING_IP}` }));
    const b = generalRateLimitKey(fakeReq({ 'x-forwarded-for': `211.36.140.5, ${HOSTING_IP}` }));
    expect(a).toBe('ip:175.205.123.67');
    expect(b).toBe('ip:211.36.140.5');
  });

  it('토큰이 있으면 IP와 무관하게 토큰 해시로 나눈다', () => {
    const a = generalRateLimitKey(fakeReq({ authorization: 'Bearer tok-a', 'x-forwarded-for': `175.205.123.67, ${HOSTING_IP}` }));
    const b = generalRateLimitKey(fakeReq({ authorization: 'Bearer tok-a', 'x-forwarded-for': `211.36.140.5, ${HOSTING_IP}` }));
    expect(a).toMatch(/^t:/);
    expect(a).toBe(b);
  });
});
