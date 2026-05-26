#!/usr/bin/env node
// PostToolUse hook: src/components/ 내부에서 fetch() 직접 호출 감지 시 경고.
// CLAUDE.md 절대 규칙 #6 — apiFetch 래퍼 사용 강제.

import { stdin } from 'node:process';
import { readFileSync, existsSync } from 'node:fs';

let raw = '';
for await (const chunk of stdin) raw += chunk;
let input;
try { input = JSON.parse(raw); } catch { process.exit(0); }

const file = input?.tool_input?.file_path ?? input?.tool_response?.filePath ?? '';

// 대상: src/components/**/*.ts(x)
const normalized = file.replace(/\\/g, '/');
if (!/\/src\/components\/.+\.(ts|tsx)$/.test(normalized)) process.exit(0);
if (!existsSync(file)) process.exit(0);

const text = readFileSync(file, 'utf8');
const lines = text.split(/\r?\n/);
const hits = [];
// \bfetch\( — word boundary 덕에 apiFetch( 는 매치 안 됨
const re = /\bfetch\s*\(/;
for (let i = 0; i < lines.length; i++) {
  if (re.test(lines[i])) hits.push(`${i + 1}: ${lines[i].trim().slice(0, 120)}`);
  if (hits.length >= 3) break;
}

if (hits.length === 0) process.exit(0);

const msg = `⚠️ ${file}: src/components/ 내 fetch() 직접 호출 감지 — CLAUDE.md 절대 규칙 #6 위반. src/lib/api/의 apiFetch 래퍼로 교체하세요.\n${hits.join('\n')}`;

process.stdout.write(JSON.stringify({
  systemMessage: msg,
  hookSpecificOutput: {
    hookEventName: 'PostToolUse',
    additionalContext: msg,
  },
}));
