import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express from 'express';
import cors from 'cors';
import request from 'supertest';

const { captureApiError } = vi.hoisted(() => ({ captureApiError: vi.fn() }));
vi.mock('../lib/sentry.js', () => ({ captureApiError }));

import { createCorsOrigin } from '../middleware/corsOrigin.js';
import { errorHandler } from '../middleware/errorHandler.js';

const ALLOWED = 'https://app.example.org';

function buildApp() {
  const app = express();
  app.use(cors({ origin: createCorsOrigin([ALLOWED]), credentials: true }));
  app.get('/health', (_req, res) => { res.json({ status: 'ok' }); });
  app.use(errorHandler);
  return app;
}

describe('CORS 출처 검사', () => {
  beforeEach(() => captureApiError.mockClear());
  afterEach(() => vi.unstubAllEnvs());

  it('허용되지 않은 출처는 403으로 막고 Sentry에 올리지 않는다', async () => {
    const res = await request(buildApp()).get('/health').set('Origin', 'https://evil.example');
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: 'CORS 허용되지 않는 출처입니다.' });
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    expect(captureApiError).not.toHaveBeenCalled();
  });

  it('허용되지 않은 출처의 사전 요청(OPTIONS)도 403으로 막는다', async () => {
    const res = await request(buildApp()).options('/health')
      .set('Origin', 'https://evil.example').set('Access-Control-Request-Method', 'POST');
    expect(res.status).toBe(403);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('허용 목록의 출처와 출처 없는 요청은 통과한다', async () => {
    const ok = await request(buildApp()).get('/health').set('Origin', ALLOWED);
    expect(ok.status).toBe(200);
    expect(ok.headers['access-control-allow-origin']).toBe(ALLOWED);
    expect((await request(buildApp()).get('/health')).status).toBe(200);
  });

  it('localhost는 개발에서만 포트와 무관하게 통과하고 운영에서는 막는다', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    expect((await request(buildApp()).get('/health').set('Origin', 'http://localhost:5199')).status).toBe(200);
    vi.stubEnv('NODE_ENV', 'production');
    expect((await request(buildApp()).get('/health').set('Origin', 'http://localhost:5199')).status).toBe(403);
  });
});
