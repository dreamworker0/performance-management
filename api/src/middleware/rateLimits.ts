import rateLimit from 'express-rate-limit';
import type { RequestHandler } from 'express';

/**
 * 인증 실패(401)만 IP별로 세는 limiter.
 *
 * 전역 limiter는 서명 검증 전의 Authorization 토큰 해시로 버킷을 나눈다(사무실 공유 IP 대책).
 * 그래서 요청마다 다른 가짜 Bearer를 붙이면 매번 새 버킷을 받아 제한을 피할 수 있었다.
 * 가짜 토큰은 반드시 401로 끝나므로, 401만 IP로 세면 정상 사용자(성공 응답)는 건드리지 않고
 * 위조 토큰 난사만 막는다.
 */
export function createAuthFailureLimiter(opts: { max: number; windowMs: number }): RequestHandler {
  return rateLimit({
    windowMs: opts.windowMs,
    max: opts.max,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => `authfail:${req.ip ?? 'unknown'}`,
    skipSuccessfulRequests: true,
    requestWasSuccessful: (_req, res) => res.statusCode !== 401,
    message: { error: '인증 실패가 너무 많습니다. 잠시 후 다시 시도해주세요.' },
  });
}
