#!/usr/bin/env node
// PreToolUse hook: 실제 배포 명령 직전에만 pre-deploy-check 권유.
// settings.json의 `if` 필터와 별개로 스크립트가 직접 패턴을 검사한다 —
// 과거 `if`만 믿었을 때 gh run list, node heredoc 같은 비배포 명령에도
// 오발동했기 때문 (이중 방어).

import { stdin } from 'node:process';

let raw = '';
for await (const chunk of stdin) raw += chunk;
let input;
try { input = JSON.parse(raw); } catch { process.exit(0); }

const cmd = input?.tool_input?.command ?? '';

// 따옴표 안 문자열(커밋 메시지, echo 인자 등)은 명령이 아니므로 제거 후 검사.
// 실제 배포 명령의 머리는 따옴표 밖에 있으므로 탐지에 영향 없다.
const stripped = cmd
  .replace(/"(?:[^"\\]|\\.)*"/g, '""')
  .replace(/'(?:[^'\\]|\\.)*'/g, "''");

// 명령 세그먼트(&&, ;, |, 줄바꿈 구분)의 시작에서만 배포 명령을 인식한다.
// - firebase deploy / npx firebase(-tools) deploy
// - gcloud run deploy
// - gh run rerun (배포 워크플로 재실행 가능성)
// gh run list/watch, gcloud iam/secrets, 따옴표 안에 'deploy'가 들어간 경우는 제외.
const DEPLOY_PATTERN = /(^|&&|\|\||;|\||\n)\s*(npx\s+(-y\s+)?)?(firebase(-tools(@\S+)?)?\s+deploy|gcloud\s+run\s+deploy|gh\s+run\s+rerun)\b/;

if (!DEPLOY_PATTERN.test(stripped)) process.exit(0);

const msg = `⚠️ 배포 명령 감지: \`${cmd.slice(0, 120)}\`. 실행 전 \`pre-deploy-check\` 스킬을 먼저 돌려 type-check / lint / test / 인덱스 동기화를 검증하는 것을 권장합니다.`;

process.stdout.write(JSON.stringify({
  systemMessage: msg,
  hookSpecificOutput: {
    hookEventName: 'PreToolUse',
    additionalContext: msg,
  },
}));
