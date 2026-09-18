/**
 * 라우트 정의 순서 계약 — 파라미터 경로가 리터럴 경로를 가리지 않는다.
 *
 * 2026-09-18: 중복 정리 화면이 늘 "이름·생년월일이 같은 이용자가 없습니다"를 띄웠다.
 * 원인은 탐지 규칙이 아니라 정의 순서였다 — `GET /:id`가 `GET /duplicates`보다 먼저
 * 정의돼 있어, `/clients/duplicates` 요청이 id="duplicates"인 이용자 조회로 들어가
 * 404가 났다. 화면에는 빈 목록과 "이용자를 찾을 수 없습니다"만 남았다.
 *
 * 더 나쁜 것은 **게이트가 함께 우회된다**는 점이다. 가려진 쪽에 걸어 둔
 * `requireAdmin`은 실행되지 않고, 먼저 잡은 쪽의 느슨한 권한이 적용된다.
 *
 * Express는 정의 순서대로 매칭하므로 이것은 실행해 봐야만 드러난다.
 * 라우트가 늘 때마다 같은 실수가 가능하니 소스에서 직접 막는다.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const routesDir = fileURLToPath(new URL('../routes', import.meta.url));

const ROUTE_RE = /router\.(get|post|put|patch|delete)\(\s*['"`]([^'"`]+)['"`]/g;

interface Route {
  method: string;
  path: string;
  line: number;
}

function parseRoutes(src: string): Route[] {
  const out: Route[] = [];
  for (const m of src.matchAll(ROUTE_RE)) {
    out.push({
      method: m[1]!,
      path: m[2]!,
      line: src.slice(0, m.index).split('\n').length,
    });
  }
  return out;
}

const segments = (p: string) => p.split('/').filter(Boolean);

/** 파라미터를 가진 `pattern`이 리터럴 `literal`을 삼키는가. */
function shadows(pattern: string, literal: string): boolean {
  const a = segments(pattern);
  const b = segments(literal);
  if (a.length !== b.length) return false;
  return a.every((s, i) => s.startsWith(':') || s === b[i]);
}

/** 먼저 정의된 파라미터 경로에 뒤의 리터럴 경로가 가려지는 짝을 모두 찾는다. */
function findShadowed(routes: Route[]): string[] {
  const hits: string[] = [];
  routes.forEach((earlier, i) => {
    if (!earlier.path.includes(':')) return;
    routes.slice(i + 1).forEach((later) => {
      if (later.method !== earlier.method) return;
      if (later.path.includes(':')) return;
      if (!shadows(earlier.path, later.path)) return;
      hits.push(
        `${later.method.toUpperCase()} ${later.path}(${later.line}줄)이 ` +
          `${earlier.path}(${earlier.line}줄)에 가려진다`,
      );
    });
  });
  return hits;
}

describe('라우트 정의 순서', () => {
  const files = readdirSync(routesDir).filter((f) => f.endsWith('.ts'));

  it('점검할 라우터 파일을 찾는다', () => {
    expect(files.length).toBeGreaterThan(5);
  });

  it.each(files)('%s — 리터럴 경로가 파라미터 경로에 가려지지 않는다', (file) => {
    const src = readFileSync(resolve(routesDir, file), 'utf8');
    expect(findShadowed(parseRoutes(src))).toEqual([]);
  });

  // 판정 자체가 틀리면 위 검사가 조용히 통과한다.
  describe('판정 규칙', () => {
    it('같은 자리의 리터럴은 파라미터에 가려진다', () => {
      const routes = parseRoutes(`
        router.get('/:id', h);
        router.get('/duplicates', h);
      `);
      expect(findShadowed(routes)).toHaveLength(1);
    });

    it('리터럴을 먼저 정의하면 가려지지 않는다', () => {
      const routes = parseRoutes(`
        router.get('/duplicates', h);
        router.get('/:id', h);
      `);
      expect(findShadowed(routes)).toEqual([]);
    });

    it('메서드가 다르면 서로 가리지 않는다', () => {
      const routes = parseRoutes(`
        router.patch('/:id', h);
        router.get('/duplicates', h);
      `);
      expect(findShadowed(routes)).toEqual([]);
    });

    it('세그먼트 수가 다르면 가리지 않는다', () => {
      const routes = parseRoutes(`
        router.get('/:id', h);
        router.get('/bulk/preview', h);
      `);
      expect(findShadowed(routes)).toEqual([]);
    });

    it('중첩 경로도 같은 규칙으로 본다', () => {
      const routes = parseRoutes(`
        router.post('/:id/close', h);
        router.post('/bulk/close', h);
      `);
      expect(findShadowed(routes)).toHaveLength(1);
    });
  });
});
