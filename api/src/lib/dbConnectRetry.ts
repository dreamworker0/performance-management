import { logger } from './logger.js';

// ── DB 연결 실패(P1001) 한 번 다시 시도 ──────────────────────────────
// Cloud Run(서울) → Neon(싱가포르)에서 새 연결을 열 때 가끔 연결 제한 5초를 넘긴다.
// 이미 열린 연결로 가는 쿼리는 같은 순간에도 0.1초대로 성공하므로 DB가 죽은 것이 아니라
// 그 연결 하나의 수립이 늦은 것이다. 2026-11-11 10:01, 2026-11-17 01:57·02:02에 관측됐고,
// 그때마다 해당 요청이 500으로 끝나 화면이 "불러오지 못했습니다"가 되거나, 기다리다 지친
// 사용자가 새로고침해 프론트 Sentry에 `TypeError: Failed to fetch`가 함께 찍혔다.
//
// P1001은 연결이 아예 안 된 상태라 쿼리가 서버에 닿지 않았다 — 쓰기여도 두 번 실행될 수 없다.
// 그래서 이 코드만 다시 시도한다. 쿼리가 실행됐을 수 있는 다른 오류(P2002 등)는 건드리지 않는다.
// 다시 시도는 한 번뿐이다 — 진짜 장애에서 요청마다 대기가 쌓이지 않게.
const CONNECT_FAILURE_CODES = new Set(['P1001']);

export function isConnectFailure(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: unknown }).code;
  return typeof code === 'string' && CONNECT_FAILURE_CODES.has(code);
}

export async function withConnectRetry<T>(run: () => Promise<T>, label?: string): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (!isConnectFailure(err)) throw err;
    logger.warn({ op: label }, 'DB 연결 실패(P1001) — 한 번 다시 시도한다');
    return await run();
  }
}
