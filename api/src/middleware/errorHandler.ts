import type { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { captureApiError } from '../lib/sentry.js';

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof ZodError) {
    res.status(400).json({
      error: '입력값이 올바르지 않습니다.',
      details: err.flatten().fieldErrors,
    });
    return;
  }

  // 4xx 범위의 커스텀 에러 처리
  const e = err as { status?: number; message?: string };
  if (e && typeof e === 'object' && typeof e.status === 'number' && e.status >= 400 && e.status < 500) {
    res.status(e.status).json({ error: e.message || '요청이 유효하지 않습니다.' });
    return;
  }

  console.error('[API Error]', err);
  // 5xx만 Sentry로 — 인증/조직 컨텍스트와 요청 경로를 함께 기록.
  captureApiError(err, {
    method: req.method,
    path: req.path,
    organizationId: (req as Request & { organizationId?: string }).organizationId,
    userId: (req as Request & { uid?: string }).uid,
  });
  res.status(500).json({ error: '서버 오류가 발생했습니다.' });
}
