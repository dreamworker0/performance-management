/**
 * 감사·변경 이력에 남길 접속 IP를 고른다.
 *
 * 개인정보의 안전성 확보조치 기준 제8조는 접속기록에 접속지 정보(IP)를 요구한다.
 *
 * ── 왜 req.ip 가 아닌가 ─────────────────────────────────────────
 * 브라우저 요청은 Firebase Hosting(rewrite) → Cloud Run 프런트엔드 → 컨테이너 순으로 온다.
 * `trust proxy = 1`(index.ts)은 마지막 1홉만 믿으므로 req.ip 는 **Firebase Hosting 의 IP**가
 * 된다. 2026-10-05 운영 로그에서 확인했다 — 화면에서 온 요청의 IP가 전부 구글 대역
 * (66.249.x · 192.178.x)이었고, run.app 으로 직접 부른 요청만 실제 IP가 찍혔다.
 *
 * X-Forwarded-For 는 왼쪽부터 "원래 클라이언트, …, Hosting" 순이고 Cloud Run 이 마지막
 * 연결 주소를 덧붙인다. 그래서 **오른쪽에서 두 번째**가 Hosting 이 본 실제 클라이언트다
 * (proxy-addr 의 trust=2 와 같은 규칙). 값이 하나뿐이면(run.app 직접 호출) 그것을 쓴다.
 *
 * 한계: run.app 주소로 직접 부르면서 X-Forwarded-For 를 위조하면 그 값이 남는다.
 * Hosting 경유 요청은 Hosting 이 실제 주소를 덧붙이므로 위조가 오른쪽 두 번째에 닿지 않는다.
 * 그래서 rate limit 은 이 값만 믿지 않고 **맨 오른쪽(peer)** 기준 상한을 함께 건다
 * (middleware/rateLimits.ts). 맨 오른쪽은 Cloud Run 앞단이 직접 덧붙이므로 위조할 수 없다.
 * 접속기록(감사 로그·실적 변경 이력)에도 peer 를 peerIp 로 함께 남긴다 — peerIp 가 구글 대역이
 * 아니면 직접 호출이므로 ipAddress 대신 peerIp 가 진짜 출처다. run.app 직접 접근 자체는
 * Hosting rewrite 를 쓰는 한 막을 수 없다(기본 URL 비활성화·ingress 제한이 Hosting 도 끊는다).
 *
 * `trust proxy` 를 2로 올리지 않은 이유: req.ip 가 위조 가능한 값이 되면, 그것을 그대로 키로 쓰는
 * 곳(express-rate-limit 기본 keyGenerator 등)이 조용히 우회 가능해진다. req.ip 는 위조 불가능한
 * peer 로 두고, 실제 클라이언트가 필요한 곳은 이 파일의 함수로 명시적으로 고른다.
 */
import type { IncomingMessage } from 'node:http';

/** IPv6 최대 길이(45)에 맞춘다 — 컬럼이 VARCHAR(45)다. */
const MAX_IP_LENGTH = 45;

function splitHops(forwardedFor: string | string[] | undefined): string[] {
  const raw = Array.isArray(forwardedFor) ? forwardedFor.join(',') : (forwardedFor ?? '');
  return raw.split(',').map((s) => s.trim()).filter(Boolean);
}

function normalize(ip: string | undefined | null): string | null {
  if (!ip) return null;
  // IPv4-mapped IPv6(::ffff:1.2.3.4)는 읽기 쉬운 IPv4로 줄인다.
  const normalized = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
  return normalized.slice(0, MAX_IP_LENGTH);
}

export function resolveClientIp(
  forwardedFor: string | string[] | undefined,
  fallback: string | undefined | null,
): string | null {
  const hops = splitHops(forwardedFor);
  return normalize(hops.length >= 2 ? hops[hops.length - 2] : (hops[0] ?? fallback));
}

/**
 * 직접 연결한 상대(peer) — X-Forwarded-For 의 맨 오른쪽(Cloud Run 앞단이 덧붙인 값).
 * 브라우저 요청이면 Firebase Hosting, run.app 직접 호출이면 호출자 자신이다.
 * 위조할 수 없으므로 rate limit 의 위조 방어선으로 쓴다(trust proxy=1 의 req.ip 와 같은 값).
 */
export function resolvePeerIp(
  forwardedFor: string | string[] | undefined,
  fallback: string | undefined | null,
): string | null {
  const hops = splitHops(forwardedFor);
  return normalize(hops[hops.length - 1] ?? fallback);
}

/** 요청의 실제 클라이언트 IP(위 규칙). */
export function clientIpOf(req: IncomingMessage): string | null {
  return resolveClientIp(req.headers['x-forwarded-for'], req.socket?.remoteAddress);
}

/** 요청의 peer IP(resolvePeerIp). */
export function peerIpOf(req: IncomingMessage): string | null {
  return resolvePeerIp(req.headers['x-forwarded-for'], req.socket?.remoteAddress);
}
