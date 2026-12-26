import { logger } from '../lib/logger.js';

/**
 * CORS 출처 검사. 허용되지 않은 출처는 403으로 막는다.
 *
 * status 를 붙이지 않으면 errorHandler 가 서버 고장(500)으로 보고 Sentry 에 올린다 — 아무나
 * 엉뚱한 Origin 으로 부르기만 해도 운영자에게 장애 메일이 갔다(2026-12-26, API-F).
 * 대신 경고 로그를 남긴다 — CORS_ORIGINS 를 잘못 설정해 정상 화면이 막힌 경우를 찾는 단서다.
 */
export function createCorsOrigin(allowedOrigins: string[]) {
  return (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) => {
    // origin이 없으면 같은 서버 또는 curl 등 → 허용
    if (!origin) { cb(null, true); return; }
    // 명시적 허용 목록
    if (allowedOrigins.includes(origin)) { cb(null, true); return; }
    // 개발 편의: localhost는 포트 무관 허용 (Vite가 5173→5174→... 로 자동 변경할 수 있음).
    // 운영에서는 열지 않는다 — 사용자 기기의 localhost에서 서비스되는 페이지가 그 사용자의
    // 토큰으로 운영 API를 호출하는 경로를 만들지 않기 위해서다(다른 검사와 동일하게 fail-closed).
    if (process.env.NODE_ENV !== 'production' && /^http:\/\/localhost(:\d+)?$/.test(origin)) {
      cb(null, true);
      return;
    }
    logger.warn({ event: 'cors_rejected', origin: origin.slice(0, 200) }, 'CORS 허용되지 않는 출처 차단');
    cb(Object.assign(new Error('CORS 허용되지 않는 출처입니다.'), { status: 403 }));
  };
}
