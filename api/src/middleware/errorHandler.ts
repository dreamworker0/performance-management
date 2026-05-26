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
