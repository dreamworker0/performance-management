import { describe, it, expect } from 'vitest';
import express from 'express';
import request from 'supertest';
import { createAuthFailureLimiter } from '../middleware/rateLimits.js';

// 전역 limiter는 서명 검증 전 토큰 해시로 버킷을 나눈다. 요청마다 다른 가짜 Bearer를 붙이면
// 매번 새 버킷이라 제한이 없었다. 인증 실패(401)만 IP로 세는 limiter가 이를 막는다.
function makeApp(max: number) {
  const app = express();
  app.set('trust proxy', false);
  app.use(createAuthFailureLimiter({ max, windowMs: 60_000 }));
  app.get('/ok', (_req, res) => res.json({ ok: true }));
  app.get('/denied', (_req, res) => res.status(401).json({ error: '유효하지 않은 토큰입니다.' }));
  return app;
}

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
