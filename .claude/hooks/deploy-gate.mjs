#!/usr/bin/env node
// PreToolUse(Bash) hook: 직접 배포 명령(firebase deploy / gcloud run deploy)을
// pre-deploy-check 통과 마커 없이 실행하는 것을 차단(deny)한다.
//
// 통과 조건 (둘 중 하나):
//   1) .claude/.deploy-verified 마커가 30분 이내에 갱신됨
//      (pre-deploy-check 스킬이 전 항목 통과 시 기록)
//   2) 명령에 SKIP_DEPLOY_GATE 포함 — 비상 배포 escape hatch
// 그 외에는 deny + pre-deploy-check 안내.
//
// gh run rerun / git push 등 CI 경유 배포는 CI 파이프라인이 검증하므로
// 게이트 대상이 아니다(직접 배포만 검증 우회 경로).

import { stdin } from 'node:process';
import { statSync } from 'node:fs';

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

// 검증을 우회할 수 있는 직접 배포 명령만 게이트 대상.
// 명령 세그먼트(&&, ;, |, 줄바꿈)의 시작에서만 인식 → 따옴표 안 'deploy' 제외.
// 환경변수 접두(FOO=1 firebase deploy)도 세그먼트 시작으로 취급 — 접두만으로 게이트가 우회되지 않게.
const DIRECT_DEPLOY =
  /(^|&&|\|\||;|\||\n)\s*(?:\w+=\S*\s+)*(npx\s+(-y\s+)?)?(firebase(-tools(@\S+)?)?\s+deploy|gcloud\s+run\s+deploy)\b/;

if (!DIRECT_DEPLOY.test(stripped)) process.exit(0);

const allow = (msg) => {
  process.stdout.write(JSON.stringify({
    systemMessage: msg,
    hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: msg },
  }));
  process.exit(0);
};

// escape hatch — 비상 배포
if (/SKIP_DEPLOY_GATE/.test(cmd)) {
  allow('⚠️ SKIP_DEPLOY_GATE 감지 — pre-deploy-check 게이트를 우회해 배포합니다. 비상 배포가 아니면 검증 후 배포를 권장합니다.');
}

// pre-deploy-check 통과 마커 확인 (30분 이내 갱신분만 유효)
const MARKER = '.claude/.deploy-verified';
const MAX_AGE_MS = 30 * 60 * 1000;
let fresh = false;
try {
  const ageMs = Date.now() - statSync(MARKER).mtimeMs;
  fresh = ageMs >= 0 && ageMs <= MAX_AGE_MS;
} catch { fresh = false; }

if (fresh) {
  allow('✓ pre-deploy-check 마커 확인됨(30분 이내) — 배포를 진행합니다.');
}

// 마커 없음/만료 → 차단
const reason =
  '배포 전 검증이 확인되지 않았습니다. `pre-deploy-check` 스킬을 먼저 실행해 ' +
  'type-check / lint / test / build를 통과시키세요(전 항목 통과 시 .claude/.deploy-verified 마커가 생성됩니다). ' +
  '검증을 의도적으로 건너뛰는 비상 배포라면 명령 앞에 SKIP_DEPLOY_GATE=1 을 붙이세요.';

process.stdout.write(JSON.stringify({
  hookSpecificOutput: {
    hookEventName: 'PreToolUse',
    permissionDecision: 'deny',
    permissionDecisionReason: reason,
  },
}));
