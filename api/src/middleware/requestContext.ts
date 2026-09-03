/**
 * 요청 추적 키(requestId) + 요청 스코프 로거 + 액세스 로그.
 *
 * 지금까지 API 로그에는 요청을 이어 볼 키가 없었다. errorHandler가 method·path만
 * 기록해 Sentry 이벤트와 Cloud Logging 로그를 맞춰 볼 방법이 없었고, "이 요청에서
 * 무슨 일이 있었나"를 재구성할 수 없었다(2026-09-03 전수 감사).
 *
 * 프론트가 x-request-id를 보내면 그대로 잇는다 — 브라우저 쪽 로그와 서버 로그가
 * 같은 키로 묶인다. 없으면 여기서 만든다.
 */
import type { Request, Response, NextFunction } from 'express';
import { randomUUID } from 'node:crypto';
import { logger, traceFieldFrom, type Logger } from '../lib/logger.js';

/** 외부에서 온 값을 로그 필드에 그대로 싣기 전에 자르는 상한. */
const MAX_REQUEST_ID_LENGTH = 200;

export interface RequestWithContext extends Request {
  requestId: string;
  log: Logger;
}

/** 핸들러·미들웨어에서 현재 요청의 추적 키를 읽는다. */
export function getRequestId(req: Request): string | undefined {
  return (req as Partial<RequestWithContext>).requestId;
}

/** 요청 스코프 로거. requestContext를 지나지 않은 경로에서는 전역 로거로 떨어진다. */
export function getLogger(req: Request): Logger {
  return (req as Partial<RequestWithContext>).log ?? logger;
}

export function requestContext(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.headers['x-request-id'];
  const supplied = Array.isArray(incoming) ? incoming[0] : incoming;
  // 외부 입력이라 길이를 제한한다 — 로그 필드가 통째로 오염되는 것을 막는다.
  const requestId = (supplied?.trim() || randomUUID()).slice(0, MAX_REQUEST_ID_LENGTH);

  const r = req as RequestWithContext;
  r.requestId = requestId;
  r.log = logger.child({
    requestId,
    ...traceFieldFrom(req.headers['x-cloud-trace-context'] as string | undefined),
  });

  // 호출자가 자기 로그에 같은 키를 남길 수 있도록 되돌려 준다.
  res.setHeader('x-request-id', requestId);

  const startedAt = process.hrtime.bigint();
  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
    r.log.info(
      {
        method: req.method,
        path: req.path,
        status: res.statusCode,
        durationMs: Math.round(durationMs),
        // 인증 미들웨어가 뒤에서 채우므로 여기서 읽으면 이미 들어와 있다.
        organizationId: (req as Request & { organizationId?: string }).organizationId,
        userId: (req as Request & { uid?: string }).uid,
      },
      `${req.method} ${req.path} ${res.statusCode}`,
    );
  });

  next();
}
