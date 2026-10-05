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
 */

/** IPv6 최대 길이(45)에 맞춘다 — 컬럼이 VARCHAR(45)다. */
const MAX_IP_LENGTH = 45;

export function resolveClientIp(
  forwardedFor: string | string[] | undefined,
  fallback: string | undefined | null,
): string | null {
  const raw = Array.isArray(forwardedFor) ? forwardedFor.join(',') : (forwardedFor ?? '');
  const hops = raw.split(',').map((s) => s.trim()).filter(Boolean);
  const picked = hops.length >= 2 ? hops[hops.length - 2] : (hops[0] ?? fallback ?? null);
  if (!picked) return null;
  // IPv4-mapped IPv6(::ffff:1.2.3.4)는 읽기 쉬운 IPv4로 줄인다.
  const normalized = picked.startsWith('::ffff:') ? picked.slice(7) : picked;
  return normalized.slice(0, MAX_IP_LENGTH);
}
