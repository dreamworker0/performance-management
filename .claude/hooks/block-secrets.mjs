#!/usr/bin/env node
// PreToolUse hook: 실제 시크릿 값이 평문으로 박히는 것을 차단.
// - Write/Edit/NotebookEdit: 파일 내용(content/new_string/new_source)을 검사
// - Bash: 명령 문자열(command)을 검사 — echo/cat/tee로 .env에 시크릿을 쓰는 우회 차단

import { stdin } from 'node:process';

let raw = '';
for await (const chunk of stdin) raw += chunk;
let input;
try { input = JSON.parse(raw); } catch { process.exit(0); }

const file = input?.tool_input?.file_path ?? input?.tool_input?.notebook_path ?? '';
const command = input?.tool_input?.command ?? '';
const content =
  (input?.tool_input?.content ?? '') + '\n' +
  (input?.tool_input?.new_string ?? '') + '\n' +
  (input?.tool_input?.new_source ?? '');

// 문서·예시 파일은 "이름 언급"만 허용 (Write/Edit 한정) — 이름 기반 검사(NAME_CHECKS)를 건너뛴다.
// 값 자체가 시크릿인 패턴(VALUE_CHECKS)은 문서 파일에도 계속 적용한다.
// command(Bash)에는 file 화이트리스트를 적용하지 않는다.
const isDocFile =
  !!file && (/\.(md|example|sample)$/i.test(file) || /[\\/](docs|memory)[\\/]/.test(file));

// 검사 대상: 파일 내용 + Bash 명령 문자열을 합쳐 한 번에 본다.
const haystack = `${content}\n${command}`;

// process.env 참조·셸 변수 전개·placeholder는 시크릿이 아니므로 제외한다.
const NOT_A_SECRET = `(?!process\\.env|import\\.meta\\.env|\\$\\{?|<|your[-_]|example|changeme|xxx|\\.\\.\\.)`;
// 프로젝트 고유 시크릿 이름 (CLAUDE.md 환경 제약 참고)
const PROJECT_SECRET_NAMES =
  'KAKAO_REST_API_KEY|PII_ENCRYPTION_KEY|HOLIDAY_API_KEY|ALIMTALK_PROXY_\\w+|EMAILJS_\\w+';

// 값 자체로 시크릿임이 드러나는 패턴 — 문서 파일 포함 모든 대상에 적용.
// (user:password@, XXXX… 반복 등 문서용 플레이스홀더는 제외)
const VALUE_CHECKS = [
  [/-{5}BEGIN (?:RSA |EC )?PRIVATE KEY-{5}/, 'PEM Private Key 평문 감지.'],
  [/AIza(?![A-Za-z0-9_-]*XXXX)[A-Za-z0-9_-]{30,}/, 'Google API 키(AIza…) 평문 감지. 환경변수로 처리하세요.'],
  [/AKIA[0-9A-Z]{16}/, 'AWS Access Key ID 평문 감지.'],
  [/sk[-_]live[-_][A-Za-z0-9]{16,}/, 'Stripe live secret key 평문 감지.'],
  [/xox[baprs]-[A-Za-z0-9-]{10,}/, 'Slack 토큰 평문 감지.'],
  [/postgres(?:ql)?:\/\/(?!user:pass|postgres:postgres@)[^\s"'@/]+:[^\s"'@]+@/i,
    '자격증명이 포함된 Postgres 연결 문자열 평문 감지. Secret Manager/process.env로 처리하세요.'],
  [/https:\/\/[0-9a-f]{16,}@[a-z0-9.-]*sentry\.io/i, 'Sentry DSN 평문 감지. 시크릿 매니저/환경변수로 처리하세요.'],
];

// 시크릿 이름(환경변수 키)에 값이 대입되는 패턴 — 문서·예시 파일은 이름 언급이 정상이므로 제외.
const NAME_CHECKS = [
  [/DATABASE_URL\s*=\s*["']?postgres(?:ql)?:\/\/[^$\s"']/, 'DATABASE_URL에 실제 Postgres 연결 문자열이 평문으로 작성됨. process.env.DATABASE_URL을 사용하세요.'],
  [/GEMINI_API_KEY\s*=\s*["']?AIza[A-Za-z0-9_-]{20,}/, 'GEMINI_API_KEY에 실제 API 키 평문 감지. 환경변수로 처리하세요.'],
  [/FIREBASE_PRIVATE_KEY\s*=\s*["']?-----BEGIN/, 'FIREBASE_PRIVATE_KEY 평문 감지.'],
  [/SENTRY_DSN_API\s*=\s*["']?https:\/\/[a-z0-9]+@/i, 'SENTRY_DSN_API에 실제 DSN 평문 감지. 시크릿 매니저/환경변수로 처리하세요.'],
  [new RegExp(`(?:${PROJECT_SECRET_NAMES})\\s*=\\s*["']?${NOT_A_SECRET}[A-Za-z0-9_\\-+/.]{12,}`, 'i'),
    '프로젝트 시크릿이 평문으로 작성됨. Secret Manager 참조 또는 process.env로 처리하세요.'],
];

const checks = isDocFile ? VALUE_CHECKS : [...VALUE_CHECKS, ...NAME_CHECKS];

for (const [re, reason] of checks) {
  if (re.test(haystack)) {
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
