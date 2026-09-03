// Cloud Run API용 Sentry 초기화 / 캡처 헬퍼.
// DSN 환경변수(SENTRY_DSN_API) 미설정 시 no-op으로 동작하여 로컬·CI에 영향이 없다.
import * as Sentry from '@sentry/node';
import { logger } from './logger.js';

let initialized = false;

export function initSentry(): boolean {
  const dsn = process.env.SENTRY_DSN_API;
  if (!dsn) {
    logger.warn('SENTRY_DSN_API 미설정 — Sentry 비활성');
    return false;
  }

  Sentry.init({
    dsn,
    environment: process.env.NODE_ENV ?? 'production',
    release: process.env.SENTRY_RELEASE ?? undefined,
    // 프론트와 동일한 정책: 트래픽이 적은 운영 초기에는 30% 샘플링.
    tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE ?? '0.3'),
    // 비즈니스 4xx는 Sentry로 보내지 않음(errorHandler에서 5xx만 capture).
    beforeSend(event) {
      // ZodError 등 검증 에러는 errorHandler가 이미 걸러내지만 이중 방어.
      const type = event.exception?.values?.[0]?.type;
      if (type === 'ZodError') return null;
      return event;
    },
  });

  initialized = true;
  return true;
}

export function isSentryInitialized(): boolean {
  return initialized;
}

export function captureApiError(err: unknown, context?: Record<string, unknown>): void {
  if (!initialized) return;
  if (context) {
    Sentry.withScope((scope) => {
      scope.setExtras(context);
      Sentry.captureException(err);
    });
    return;
  }
  Sentry.captureException(err);
}
