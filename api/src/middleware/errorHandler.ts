import type { Request, Response, NextFunction } from 'express';
import { ZodError, flattenError } from 'zod';
import { Prisma } from '@prisma/client';
import { captureApiError } from '../lib/sentry.js';
import { getRequestId, getLogger } from './requestContext.js';

/**
 * Prisma 에러 → HTTP 상태·문구.
 *
 * 안전망이다. 라우트가 더 구체적인 문구를 낼 수 있으면(예: "같은 이용자 번호가 이미
 * 있습니다") 그쪽에서 먼저 잡아 응답하고 여기까지 오지 않는다. 여기서 막는 것은
 * 처리를 빠뜨린 경로다 — 특히 P2025는 organizations 한 곳만 처리하고 있어, 동시
 * 삭제가 겹치면 나머지 update/delete가 전부 500이었다.
 *
 * Prisma 원문 메시지는 응답에 싣지 않는다. 테이블·컬럼 이름이 그대로 들어 있어
 * 스키마 구조가 새어 나간다.
 */
const PRISMA_ERROR_MAP: Record<string, { status: number; error: string }> = {
  P2002: { status: 409, error: '이미 존재하는 데이터입니다.' },
  P2025: { status: 404, error: '대상을 찾을 수 없습니다.' },
  P2003: { status: 400, error: '참조하는 데이터가 올바르지 않습니다.' },
};

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const requestId = getRequestId(req);

  if (err instanceof ZodError) {
    res.status(400).json({
      error: '입력값이 올바르지 않습니다.',
      details: flattenError(err).fieldErrors,
    });
    return;
  }

  // 4xx 범위의 커스텀 에러 처리
  const e = err as { status?: number; message?: string };
  if (e && typeof e === 'object' && typeof e.status === 'number' && e.status >= 400 && e.status < 500) {
    res.status(e.status).json({ error: e.message || '요청이 유효하지 않습니다.' });
    return;
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    const mapped = PRISMA_ERROR_MAP[err.code];
    if (mapped) {
      // 어느 필드가 부딪혔는지는 화면 안내에 쓸 수 있어 함께 준다(컬럼명 수준).
      const field = (err.meta as { target?: unknown } | undefined)?.target;
      res.status(mapped.status).json({ error: mapped.error, ...(field ? { field } : {}) });
      return;
    }
  }

  getLogger(req).error(
    {
      method: req.method,
      path: req.path,
      err: err instanceof Error ? { name: err.name, message: err.message, stack: err.stack } : String(err),
    },
    '처리되지 않은 오류',
  );

  // 5xx만 Sentry로 — 인증/조직 컨텍스트와 요청 경로를 함께 기록.
  captureApiError(err, {
    requestId,
    method: req.method,
    path: req.path,
    organizationId: (req as Request & { organizationId?: string }).organizationId,
    userId: (req as Request & { uid?: string }).uid,
  });

  // requestId를 응답에 실어 준다 — 사용자가 제보한 화면과 서버 로그를 잇는 유일한 끈.
  res.status(500).json({ error: '서버 오류가 발생했습니다.', ...(requestId ? { requestId } : {}) });
}
