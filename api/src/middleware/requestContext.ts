/**
 * 요청 추적 키(requestId) + 요청 스코프 로거 + 액세스 로그.
 *
 * 지금까지 API 로그에는 요청을 이어 볼 키가 없었다. errorHandler가 method·path만
 * 기록해 Sentry 이벤트와 Cloud Logging 로그를 맞춰 볼 방법이 없었고, "이 요청에서
 * 무슨 일이 있었나"를 재구성할 수 없었다(2026-09-03 전수 감사).
 *
 * 프론트가 x-request-id를 보내면 그대로 잇는다 — 브라우저 쪽 로그와 서버 로그가
 * 같은 키로 묶인다. 없으면 여기서 만든다.
 *
 * 접속 IP를 요청 스코프 저장소(AsyncLocalStorage)에 담는다(2026-10-05). 감사 로그·실적 변경
 * 이력이 접속지 정보를 남겨야 하는데(안전성 확보조치 기준 제8조), 기록을 부르는 곳이 15곳이
 * 넘어 req 를 일일이 넘기는 대신 기록 함수가 여기서 읽는다(getRequestClientIp).
 */
import type { Request, Response, NextFunction } from 'express';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { logger, traceFieldFrom, type Logger } from '../lib/logger.js';
import { clientIpOf, peerIpOf } from '../lib/clientIp.js';

interface RequestStore {
  clientIp: string | null;
  peerIp: string | null;
}

const requestStore = new AsyncLocalStorage<RequestStore>();

/**
 * 지금 처리 중인 요청의 접속 IP. 요청 밖(배치·테스트)에서는 null.
 * 기준은 lib/clientIp.ts — req.ip 는 Firebase Hosting 의 IP라 쓰지 않는다.
 */
export function getRequestClientIp(): string | null {
  return requestStore.getStore()?.clientIp ?? null;
}

/**
 * 지금 처리 중인 요청의 peer IP(직접 연결한 주소, 위조 불가). 요청 밖에서는 null.
 * clientIp 는 run.app 직접 호출로 위조될 수 있어 접속기록에 이 값을 함께 남긴다.
 */
export function getRequestPeerIp(): string | null {
  return requestStore.getStore()?.peerIp ?? null;
}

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

  requestStore.run({ clientIp: clientIpOf(req), peerIp: peerIpOf(req) }, () => next());
}
