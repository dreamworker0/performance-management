import rateLimit, { type Options } from 'express-rate-limit';
import type { Request, RequestHandler } from 'express';
import { createHash } from 'node:crypto';
import { clientIpOf, peerIpOf } from '../lib/clientIp.js';

/**
 * IP로 세는 limiter는 두 겹이다(2026-10-05).
 *
 * 브라우저 요청은 Firebase Hosting 을 거쳐 와서 req.ip 가 Hosting IP다. req.ip 로 세면 전국 사용자가
 * Hosting IP 몇 개의 버킷을 나눠 써서, 한 사람의 실패가 모두를 429로 막았다.
 * → 1차: 실제 클라이언트 IP(lib/clientIp.ts, X-Forwarded-For 오른쪽 두 번째)로 센다.
 *
 * 그런데 run.app 주소로 직접 부르면 그 "오른쪽 두 번째"를 호출자가 마음대로 적을 수 있어
 * 요청마다 새 버킷을 받는다.
 * → 2차: 위조할 수 없는 peer(맨 오른쪽, Cloud Run 앞단이 덧붙인 값)로 넉넉한 상한을 건다.
 *   Hosting 경유 정상 트래픽은 1차에서 사람별로 걸러지므로 2차는 Hosting 버킷에 거의 닿지 않고,
 *   직접 호출 공격자는 자기 실제 주소 버킷 하나에 갇힌다.
 */
type IpLimiterOptions = Partial<Pick<Options, 'skipSuccessfulRequests' | 'requestWasSuccessful'>> & {
  prefix: string;
  windowMs: number;
  /** 실제 클라이언트 IP당 한도 */
  max: number;
  /** peer(직접 연결한 주소)당 한도 — Hosting 경유 정상 트래픽이 모이는 곳이라 넉넉하게 */
  peerMax: number;
  message: { error: string };
};

function createIpLimiters(opts: IpLimiterOptions): RequestHandler[] {
  const { prefix, max, peerMax, ...common } = opts;
  const base = { ...common, standardHeaders: true, legacyHeaders: false } as const;
  return [
    rateLimit({ ...base, max, keyGenerator: (req) => `${prefix}:${clientIpOf(req) ?? 'unknown'}` }),
    rateLimit({ ...base, max: peerMax, keyGenerator: (req) => `${prefix}:peer:${peerIpOf(req) ?? 'unknown'}` }),
  ];
}

/**
 * 인증 실패(401)만 IP별로 세는 limiter.
 *
 * 전역 limiter는 서명 검증 전의 Authorization 토큰 해시로 버킷을 나눈다(사무실 공유 IP 대책).
 * 그래서 요청마다 다른 가짜 Bearer를 붙이면 매번 새 버킷을 받아 제한을 피할 수 있었다.
 * 가짜 토큰은 반드시 401로 끝나므로, 401만 IP로 세면 정상 사용자(성공 응답)는 건드리지 않고
 * 위조 토큰 난사만 막는다.
 */
export function createAuthFailureLimiter(opts: { max: number; peerMax: number; windowMs: number }): RequestHandler[] {
  return createIpLimiters({
    ...opts,
    prefix: 'authfail',
    skipSuccessfulRequests: true,
    requestWasSuccessful: (_req, res) => res.statusCode !== 401,
    message: { error: '인증 실패가 너무 많습니다. 잠시 후 다시 시도해주세요.' },
  });
}

/** 비로그인 공개 문의 — 스팸·저장소 오염 방지로 IP당 시간당 5회. */
export function createPublicFeedbackLimiter(): RequestHandler[] {
  return createIpLimiters({
    prefix: 'pubfb',
    windowMs: 60 * 60_000,
    max: 5,
    peerMax: 60,
    message: { error: '문의 접수가 너무 많습니다. 1시간 후 다시 시도해주세요.' },
  });
}

/**
 * 기관 신청 — uid당 시간당 3회(routes/index.ts)에 더해 IP당 시간당 10회.
 * 구글 계정은 얼마든지 새로 만들 수 있어 uid 제한만으로는 신청(=서류 저장·AI 판독·메일·알림톡)을
 * 계정 수만큼 늘릴 수 있었다(2026-12-13 보안 점검 #3).
 */
export function createApplicationIpLimiter(): RequestHandler[] {
  return createIpLimiters({
    prefix: 'orgapp',
    windowMs: 60 * 60_000,
    max: 10,
    peerMax: 100,
    message: { error: '신청 시도가 너무 많습니다. 1시간 후 다시 시도해주세요.' },
  });
}

/**
 * 전역 limiter 키.
 * 인증된 요청은 토큰 해시(사람별), 토큰이 없는 요청만 실제 클라이언트 IP로 나눈다.
 * 토큰 없는 /api 요청은 공개 문의(자체 2겹 limiter)를 빼면 전부 401로 끝나 인증 실패 limiter의
 * peer 상한에 걸리므로, 여기서 따로 peer 상한을 두지 않는다.
 */
export function generalRateLimitKey(req: Request): string {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    return `t:${createHash('sha256').update(authHeader.slice(7)).digest('base64url').slice(0, 22)}`;
  }
  return `ip:${clientIpOf(req) ?? 'unknown'}`;
}
