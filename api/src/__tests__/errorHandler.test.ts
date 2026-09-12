/**
 * 에러 핸들러 — Prisma 에러 전역 매핑과 요청 추적 키.
 *
 * P2002(unique 위반)는 라우트마다 개별 처리돼 있지만, 처리를 빠뜨린 곳은 500이 됐다.
 * P2025(레코드 없음)는 organizations.ts 한 곳만 처리해, 동시 삭제가 겹치면 나머지
 * update/delete가 전부 500이었다. P2003(FK 위반)도 마찬가지다(2026-09-03 전수 감사).
 *
 * 전역 매핑은 안전망이다 — 라우트가 더 구체적인 문구를 낼 수 있으면 그쪽이 이긴다.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { Prisma } from '@prisma/client';
import { ZodError, z } from 'zod';

const captureApiError = vi.fn();
vi.mock('../lib/sentry.js', () => ({
  captureApiError: (...a: unknown[]) => captureApiError(...a),
}));

import { errorHandler } from '../middleware/errorHandler.js';
import { requestContext } from '../middleware/requestContext.js';

function appThrowing(err: unknown) {
  const app = express();
  app.use(requestContext);
  app.get('/x', (_req, _res, next) => next(err));
  app.use(errorHandler);
  return app;
}

function prismaError(code: string, meta?: Record<string, unknown>) {
  return new Prisma.PrismaClientKnownRequestError('boom', {
    code,
    clientVersion: '5.22.0',
    meta,
  });
}

beforeEach(() => {
  captureApiError.mockClear();
});

describe('Prisma 에러 전역 매핑', () => {
  it('P2002(unique 위반)는 409', async () => {
    const res = await request(appThrowing(prismaError('P2002', { target: ['code'] }))).get('/x');

    expect(res.status).toBe(409);
    expect(res.body.error).toContain('이미');
    // 어느 필드가 부딪혔는지 알려 준다 — 화면에서 안내에 쓸 수 있게.
    expect(res.body.field).toEqual(['code']);
  });

  it('P2025(대상 없음)는 404', async () => {
    const res = await request(appThrowing(prismaError('P2025'))).get('/x');

    expect(res.status).toBe(404);
  });

  it('P2003(FK 위반)은 400', async () => {
    const res = await request(appThrowing(prismaError('P2003'))).get('/x');

    expect(res.status).toBe(400);
  });

  it('매핑된 Prisma 에러는 5xx가 아니므로 Sentry로 보내지 않는다', async () => {
    await request(appThrowing(prismaError('P2002'))).get('/x');
    await request(appThrowing(prismaError('P2025'))).get('/x');

    expect(captureApiError).not.toHaveBeenCalled();
  });

  it('매핑하지 않은 Prisma 에러는 그대로 500 + Sentry', async () => {
    const res = await request(appThrowing(prismaError('P1001'))).get('/x');

    expect(res.status).toBe(500);
    expect(captureApiError).toHaveBeenCalledTimes(1);
  });

  it('Prisma 원문 메시지를 응답에 싣지 않는다 — 스키마 구조가 새어 나가지 않게', async () => {
    const err = new Prisma.PrismaClientKnownRequestError(
      'Unique constraint failed on the fields: (`clientNumber`) in table `clients`',
      { code: 'P2002', clientVersion: '5.22.0' },
    );

    const res = await request(appThrowing(err)).get('/x');

    expect(JSON.stringify(res.body)).not.toContain('clients');
    expect(JSON.stringify(res.body)).not.toContain('Unique constraint');
  });
});

describe('기존 동작 유지', () => {
  it('ZodError는 400 + 필드별 상세', async () => {
    let zerr: ZodError;
    try {
      z.object({ name: z.string() }).parse({});
      throw new Error('unreachable');
    } catch (e) {
      zerr = e as ZodError;
    }

    const res = await request(appThrowing(zerr!)).get('/x');

    expect(res.status).toBe(400);
    expect(res.body.details).toHaveProperty('name');
  });

  // 이 모양은 프론트와의 계약이다. src/lib/api/clients.ts의 withValidationDetail이
  // details를 Record<필드명, 문구 배열>로 읽어 "필드: 사유"를 토스트에 붙인다.
  // zod 메이저 업그레이드에서 flatten의 반환 형태가 바뀌면 화면이 사유를 잃는다.
  it('details는 필드명 → 문구 배열 (프론트가 읽는 모양)', async () => {
    let zerr: ZodError;
    try {
      z.object({
        rows: z.array(z.unknown()).min(1),
        name: z.string(),
      }).parse({ rows: [] });
      throw new Error('unreachable');
    } catch (e) {
      zerr = e as ZodError;
    }

    const res = await request(appThrowing(zerr!)).get('/x');

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('입력값이 올바르지 않습니다.');
    // 중첩 details가 아니라 최상위 필드명이 키다
    expect(Object.keys(res.body.details).sort()).toEqual(['name', 'rows']);
    for (const messages of Object.values(res.body.details)) {
      expect(Array.isArray(messages)).toBe(true);
      expect((messages as unknown[]).length).toBeGreaterThan(0);
      for (const m of messages as unknown[]) expect(typeof m).toBe('string');
    }
  });

  it('status가 붙은 4xx 커스텀 에러는 그대로 전달된다', async () => {
    const res = await request(appThrowing(Object.assign(new Error('담당 이용자가 아닙니다.'), { status: 403 }))).get('/x');

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('담당 이용자가 아닙니다.');
  });
});

describe('요청 추적 키 연결', () => {
  it('500 응답에 requestId를 실어 사용자 제보와 로그를 잇게 한다', async () => {
    const res = await request(appThrowing(new Error('terrible'))).get('/x').set('x-request-id', 'trace-me');

    expect(res.status).toBe(500);
    expect(res.body.requestId).toBe('trace-me');
  });

  it('Sentry 컨텍스트에도 requestId를 넣는다', async () => {
    await request(appThrowing(new Error('terrible'))).get('/x').set('x-request-id', 'trace-me');

    const [, context] = captureApiError.mock.calls[0] as [unknown, Record<string, unknown>];
    expect(context.requestId).toBe('trace-me');
  });
});
