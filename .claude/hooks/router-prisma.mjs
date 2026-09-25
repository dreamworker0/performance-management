#!/usr/bin/env node
// PostToolUse hook: api/src/routes/ 에서 lib/prisma 직접 import 감지 시 경고.
// CLAUDE.md 디렉토리 컨벤션 — "라우터는 게이트·파싱·호출·응답만 한다, Prisma 접근은 services/".
// 기존 위반은 router-prisma-frozen.json 에 동결돼 있어 경고하지 않는다(CI 정적 검사
// api/src/__tests__/routerLayering.test.ts 가 같은 목록을 읽는다).

import { stdin } from 'node:process';
import { readFileSync, existsSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

let raw = '';
for await (const chunk of stdin) raw += chunk;
let input;
try { input = JSON.parse(raw); } catch { process.exit(0); }

const file = input?.tool_input?.file_path ?? input?.tool_response?.filePath ?? '';

const normalized = file.replace(/\\/g, '/');
if (!/\/api\/src\/routes\/[^/]+\.ts$/.test(normalized)) process.exit(0);
if (!existsSync(file)) process.exit(0);

let frozen = [];
try {
  const listPath = join(dirname(fileURLToPath(import.meta.url)), 'router-prisma-frozen.json');
  frozen = JSON.parse(readFileSync(listPath, 'utf8')).files ?? [];
} catch { /* 목록을 못 읽으면 전부 검사한다 */ }
if (frozen.includes(basename(normalized))) process.exit(0);

const lines = readFileSync(file, 'utf8').split(/\r?\n/);
const re = /from\s+['"][./]*lib\/prisma(?:\.js)?['"]/;
const hits = [];
for (let i = 0; i < lines.length; i++) {
  if (re.test(lines[i])) hits.push(`${i + 1}: ${lines[i].trim().slice(0, 120)}`);
}
if (hits.length === 0) process.exit(0);

const msg = `⚠️ ${file}: 라우터에서 Prisma 직접 import 감지 — CLAUDE.md "라우터는 Prisma를 직접 부르지 않는다" 위반. 쿼리는 api/src/services/ 의 서비스 함수(organizationId 첫 인자)로 옮기고 라우터는 그 함수를 호출하세요. CI(routerLayering.test.ts)도 이 위반을 막습니다.\n${hits.join('\n')}`;

process.stdout.write(JSON.stringify({
  systemMessage: msg,
  hookSpecificOutput: {
    hookEventName: 'PostToolUse',
    additionalContext: msg,
  },
}));
