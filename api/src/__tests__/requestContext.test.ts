/**
 * 요청 추적 키(requestId)와 요청 스코프 로거.
 *
 * errorHandler가 method·path만 기록해, Sentry 이벤트와 Cloud Logging 로그를
 * 이어 볼 키가 없었다(2026-09-03 전수 감사). 클라이언트가 보낸 x-request-id가
 * 있으면 그대로 잇고, 없으면 새로 만든다.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

import { requestContext, getRequestId } from '../middleware/requestContext.js';
import { traceFieldFrom } from '../lib/logger.js';

function makeApp(handler?: express.RequestHandler) {
  const app = express();
  app.use(requestContext);
  app.get('/x', handler ?? ((_req, res) => { res.json({ ok: true }); }));
  return app;
}

describe('requestContext 미들웨어', () => {
  it('응답 헤더로 x-request-id를 돌려준다', async () => {
    const res = await request(makeApp()).get('/x');

    expect(res.status).toBe(200);
    expect(res.headers['x-request-id']).toBeTruthy();
  });

  it('요청이 보낸 x-request-id를 그대로 잇는다', async () => {
    const res = await request(makeApp()).get('/x').set('x-request-id', 'caller-supplied-id');

    expect(res.headers['x-request-id']).toBe('caller-supplied-id');
  });

  it('없으면 매 요청 서로 다른 값을 만든다', async () => {
    const app = makeApp();
    const a = await request(app).get('/x');
    const b = await request(app).get('/x');

    expect(a.headers['x-request-id']).not.toBe(b.headers['x-request-id']);
  });

  it('터무니없이 긴 값은 잘라서 쓴다 — 로그 필드를 오염시키지 않게', async () => {
    const res = await request(makeApp()).get('/x').set('x-request-id', 'z'.repeat(500));

    expect(res.headers['x-request-id']!.length).toBeLessThanOrEqual(200);
  });

  it('핸들러에서 requestId를 읽을 수 있다', async () => {
    let seen: string | undefined;
    const app = makeApp((req, res) => {
      seen = getRequestId(req);
      res.json({ ok: true });
    });

    const res = await request(app).get('/x').set('x-request-id', 'abc-123');

    expect(seen).toBe('abc-123');
    expect(res.headers['x-request-id']).toBe('abc-123');
  });

  it('요청 스코프 로거를 req.log로 붙인다', async () => {
    let hasLog = false;
    const app = makeApp((req, res) => {
      hasLog = typeof (req as express.Request & { log?: { info: unknown } }).log?.info === 'function';
      res.json({ ok: true });
    });

    await request(app).get('/x');

    expect(hasLog).toBe(true);
  });
});

describe('traceFieldFrom', () => {
  const ORIGINAL = process.env.FIREBASE_PROJECT_ID;

  beforeEach(() => {
    process.env.FIREBASE_PROJECT_ID = 'proj-1';
  });

  it('헤더의 TRACE_ID로 Cloud Logging trace 리소스 이름을 만든다', () => {
    expect(traceFieldFrom('abc123/456;o=1')).toEqual({
      'logging.googleapis.com/trace': 'projects/proj-1/traces/abc123',
    });
  });

  it('헤더가 없으면 아무 필드도 넣지 않는다', () => {
    expect(traceFieldFrom(undefined)).toEqual({});
  });

  it('프로젝트 ID를 모르면 넣지 않는다 — 잘못된 리소스 이름은 무의미하다', () => {
    delete process.env.FIREBASE_PROJECT_ID;
    const saved = process.env.GOOGLE_CLOUD_PROJECT;
    delete process.env.GOOGLE_CLOUD_PROJECT;

    expect(traceFieldFrom('abc123/456;o=1')).toEqual({});

    if (saved !== undefined) process.env.GOOGLE_CLOUD_PROJECT = saved;
    if (ORIGINAL !== undefined) process.env.FIREBASE_PROJECT_ID = ORIGINAL;
  });
});

describe('액세스 로그', () => {
  it('응답이 끝나면 상태·소요시간을 한 줄로 남긴다', async () => {
    const { logger } = await import('../lib/logger.js');
    const info = vi.fn();
    // requestContext는 요청마다 child 로거를 만든다 — 그 child를 가로채 관찰한다.
    const child = vi.spyOn(logger, 'child').mockReturnValue({ info } as never);

    await request(makeApp()).get('/x').set('x-request-id', 'log-check');

    expect(child).toHaveBeenCalledWith(expect.objectContaining({ requestId: 'log-check' }));
    expect(info).toHaveBeenCalledTimes(1);
    const [fields, message] = info.mock.calls[0] as [Record<string, unknown>, string];
    expect(fields).toMatchObject({ method: 'GET', path: '/x', status: 200 });
    expect(typeof fields.durationMs).toBe('number');
    expect(message).toContain('GET /x');

    child.mockRestore();
  });
});
