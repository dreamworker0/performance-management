/**
 * 라우터 계층 규칙의 정적 검사 — "라우터는 게이트·파싱·호출·응답만 한다, Prisma는 서비스에서만"(CLAUDE.md).
 *
 * 2026-09-25 평가 때 라우터 8개가 lib/prisma를 직접 import하고 있었다. 그 8개는
 * `.claude/hooks/router-prisma-frozen.json`에 동결하고, 목록 밖의 새 위반을 CI에서 막는다.
 * Claude Code 훅(router-prisma.mjs)도 같은 목록을 읽는다 — 목록은 한 곳뿐이다.
 * 위반을 서비스로 옮기면 목록에서도 지운다(아래 두 번째 테스트가 요구한다).
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const routesDir = fileURLToPath(new URL('../routes', import.meta.url));
const frozenPath = fileURLToPath(new URL('../../../.claude/hooks/router-prisma-frozen.json', import.meta.url));
const frozen = new Set<string>(JSON.parse(readFileSync(frozenPath, 'utf8')).files);

const PRISMA_IMPORT = /from\s+['"][./]*lib\/prisma(?:\.js)?['"]/;

const importers = readdirSync(routesDir)
  .filter((f) => f.endsWith('.ts'))
  .filter((f) => PRISMA_IMPORT.test(readFileSync(join(routesDir, f), 'utf8')));

describe('라우터 계층 — Prisma는 서비스에서만', () => {
  it('동결 목록 밖의 라우터는 lib/prisma를 import하지 않는다', () => {
    expect(importers.filter((f) => !frozen.has(f))).toEqual([]);
  });

  it('동결 목록에는 실제로 아직 위반 중인 파일만 남는다(고친 파일은 목록에서 지운다)', () => {
    expect([...frozen].filter((f) => !importers.includes(f))).toEqual([]);
  });
});
