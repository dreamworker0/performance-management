// @vitest-environment node
/**
 * 화면 주소의 캐시 계약 — 2026-12-25.
 *
 * Hosting 헤더 규칙은 rewrite 전의 요청 주소로 맞춘다. 그래서 index.html 에만 걸어 둔 no-cache 가
 * /faq·/privacy 처럼 주소로 바로 열 때는 적용되지 않아 기본값(max-age=3600)이 나갔고,
 * 배포한 뒤에도 최대 1시간 옛 화면이 보였다.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../..', import.meta.url));

interface HeaderRule { source?: string; regex?: string; headers: { key: string; value: string }[] }

function screenRule() {
  const fb = JSON.parse(readFileSync(resolve(root, 'firebase.json'), 'utf8')) as { hosting: { headers: HeaderRule[] } };
  const rules = fb.hosting.headers.filter((r) => r.regex && r.headers.some((h) => h.key === 'Cache-Control'));
  expect(rules).toHaveLength(1);
  return { pattern: new RegExp(rules[0]!.regex!), value: rules[0]!.headers.find((h) => h.key === 'Cache-Control')!.value };
}

describe('화면 주소 캐시', () => {
  it('열 때마다 서버에 새 화면이 있는지 확인한다', () => {
    expect(screenRule().value).toBe('no-cache');
  });

  it.each([
    '/', '/faq', '/privacy', '/privacy/2026-10-12', '/login', '/apply', '/invite', '/pending', '/payment/success',
    '/admin', '/admin/records', '/employee/records', '/super-admin/dashboard', '/a', '/ap', '/app',
  ])('%s 는 화면 주소다', (path) => {
    expect(screenRule().pattern.test(path)).toBe(true);
  });

  // API 는 스스로 no-store 를 붙인다 — 덮어쓰면 개인정보 응답이 브라우저에 남을 수 있다.
  it.each([
    '/api', '/api/clients', '/__/auth/handler', '/assets/index-abc123.js', '/manifest.json', '/icons/icon.png', '/sw.js',
  ])('%s 는 건드리지 않는다', (path) => {
    expect(screenRule().pattern.test(path)).toBe(false);
  });
});
