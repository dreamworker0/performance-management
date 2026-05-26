#!/usr/bin/env node
// PreToolUse hook: Write/Edit으로 실제 시크릿 값이 평문 박히는 것을 차단.

import { stdin } from 'node:process';

let raw = '';
for await (const chunk of stdin) raw += chunk;
let input;
try { input = JSON.parse(raw); } catch { process.exit(0); }

const file = input?.tool_input?.file_path ?? '';
const content =
  (input?.tool_input?.content ?? '') + '\n' +
  (input?.tool_input?.new_string ?? '');

// 문서·예시 파일은 통과 — 이름 언급 허용
if (/\.(md|example|sample)$/i.test(file) || /[\\/](docs|memory)[\\/]/.test(file)) {
  process.exit(0);
}

const checks = [
  [/DATABASE_URL\s*=\s*["']?postgres(?:ql)?:\/\/[^$]/, 'DATABASE_URL에 실제 Postgres 연결 문자열이 평문으로 작성됨. process.env.DATABASE_URL을 사용하세요.'],
  [/GEMINI_API_KEY\s*=\s*["']?AIza[A-Za-z0-9_-]{20,}/, 'GEMINI_API_KEY에 실제 API 키 평문 감지. 환경변수로 처리하세요.'],
  [/-{5}BEGIN (?:RSA |EC )?PRIVATE KEY-{5}/, 'PEM Private Key 평문 감지.'],
  [/FIREBASE_PRIVATE_KEY\s*=\s*["']?-----BEGIN/, 'FIREBASE_PRIVATE_KEY 평문 감지.'],
  [/sk[-_]live[-_][A-Za-z0-9]{16,}/, 'Stripe live secret key 평문 감지.'],
];

for (const [re, reason] of checks) {
  if (re.test(content)) {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: reason,
      },
    }));
    process.exit(0);
  }
}
