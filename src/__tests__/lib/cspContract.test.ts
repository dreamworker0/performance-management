// @vitest-environment node
/**
 * CSP script-src 계약 — 2026-10-03 보안 감사 약한 후보.
 *
 * script-src 에 'unsafe-inline' 과 https://*.googleapis.com 이 있어, XSS 가 생기면 CSP 가
 * 막아 주지 못했다(인라인 실행 허용 + 누구나 파일을 올릴 수 있는 storage.googleapis.com 허용).
 * 유일한 인라인 스크립트(theme-color 초기화)는 public/theme-init.js 로 옮겼다.
 * 해시 방식을 쓰지 않은 이유: 체크아웃 줄바꿈(CRLF/LF)에 따라 해시가 달라져 운영에서 조용히 깨진다.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const read = (p: string) => readFileSync(resolve(root, p), 'utf8');

function scriptSrc(): string[] {
  const fb = JSON.parse(read('firebase.json')) as { hosting: { headers?: { headers: { key: string; value: string }[] }[] } | { headers?: { headers: { key: string; value: string }[] }[] }[] };
  const hostings = Array.isArray(fb.hosting) ? fb.hosting : [fb.hosting];
  const csp = hostings
    .flatMap((h) => h.headers ?? [])
    .flatMap((h) => h.headers)
    .find((h) => h.key.toLowerCase() === 'content-security-policy')?.value;
  expect(csp, 'CSP 헤더가 있어야 한다').toBeTruthy();
  const directive = csp!.split(';').map((d) => d.trim()).find((d) => d.startsWith('script-src '));
  expect(directive).toBeTruthy();
  return directive!.split(/\s+/).slice(1);
}

describe('CSP script-src', () => {
  it("'unsafe-inline' 과 *.googleapis.com 을 허용하지 않는다", () => {
    const src = scriptSrc();
    expect(src).not.toContain("'unsafe-inline'");
    expect(src).not.toContain('https://*.googleapis.com');
    expect(src).not.toContain('https://storage.googleapis.com');
  });

  it('index.html 에 인라인 스크립트가 없다(있으면 CSP 에 막혀 조용히 안 돈다)', () => {
    const html = read('index.html');
    const inline = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)]
      .filter(([, attrs, body]) => !/\bsrc=/.test(attrs!) && body!.trim() !== '');
    expect(inline).toEqual([]);
  });

  it('theme-color 초기화는 외부 파일로 head 에서 동기 실행된다', () => {
    const html = read('index.html');
    expect(html).toMatch(/<script src="\/theme-init\.js"><\/script>/);
    expect(read('public/theme-init.js')).toContain('theme-color');
  });
});
