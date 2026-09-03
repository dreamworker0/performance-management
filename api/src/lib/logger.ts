/**
 * 구조화 로깅 — Cloud Logging이 그대로 읽는 JSON 한 줄.
 *
 * 그동안 API는 raw console + 문자열 보간만 썼다. 사람이 읽을 수는 있어도
 * "이 요청에서 무슨 일이 있었나"를 이어 볼 키가 없었다 — Sentry 이벤트와 로그를
 * 상관시킬 방법도 없었다(2026-09-03 전수 감사, 관측성 5.5/10).
 *
 * Cloud Logging 규약
 * - `severity`: 로그 레벨. pino의 기본 `level`(숫자)은 GCP가 읽지 못한다.
 * - `message`: 본문. pino 기본 키는 `msg`라 messageKey로 바꾼다.
 * - `logging.googleapis.com/trace`: 이 값을 넣으면 콘솔에서 요청 단위로 묶인다.
 *   Cloud Run이 넣어 주는 X-Cloud-Trace-Context 헤더에서 뽑는다.
 *
 * pid·hostname은 지운다 — Cloud Run 인스턴스에서는 매번 달라지기만 하고 쓸모가 없다.
 */
import pino from 'pino';

/** pino 레벨 → Cloud Logging severity */
const SEVERITY: Record<string, string> = {
  trace: 'DEBUG',
  debug: 'DEBUG',
  info: 'INFO',
  warn: 'WARNING',
  error: 'ERROR',
  fatal: 'CRITICAL',
};

export const logger = pino({
  level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === 'test' ? 'silent' : 'info'),
  messageKey: 'message',
  timestamp: pino.stdTimeFunctions.isoTime,
  formatters: {
    level: (label) => ({ severity: SEVERITY[label] ?? 'DEFAULT' }),
    bindings: () => ({}),
  },
});

export type Logger = typeof logger;

/**
 * X-Cloud-Trace-Context 헤더에서 Cloud Logging이 쓰는 trace 리소스 이름을 만든다.
 *
 * 헤더 형식: `TRACE_ID/SPAN_ID;o=1`
 * 프로젝트 ID를 모르면 묶을 수 없으므로 그때는 넣지 않는다.
 */
export function traceFieldFrom(header: string | undefined): Record<string, string> {
  const projectId = process.env.FIREBASE_PROJECT_ID ?? process.env.GOOGLE_CLOUD_PROJECT;
  if (!header || !projectId) return {};
  const traceId = header.split('/')[0];
  if (!traceId) return {};
  return { 'logging.googleapis.com/trace': `projects/${projectId}/traces/${traceId}` };
}
