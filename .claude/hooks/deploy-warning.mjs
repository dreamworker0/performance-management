#!/usr/bin/env node
// PreToolUse hook: firebase deploy / gcloud run deploy 직전에 pre-deploy-check 권유.

import { stdin } from 'node:process';

let raw = '';
for await (const chunk of stdin) raw += chunk;
let input;
try { input = JSON.parse(raw); } catch { process.exit(0); }

const cmd = input?.tool_input?.command ?? '';
const msg = `⚠️ 배포 명령 감지: \`${cmd.slice(0, 120)}\`. 실행 전 \`pre-deploy-check\` 스킬을 먼저 돌려 type-check / lint / test / 인덱스 동기화를 검증하는 것을 권장합니다.`;

process.stdout.write(JSON.stringify({
  systemMessage: msg,
  hookSpecificOutput: {
    hookEventName: 'PreToolUse',
    additionalContext: msg,
  },
}));
