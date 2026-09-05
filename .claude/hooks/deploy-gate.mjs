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

// heredoc 본문(<<'MSG' … MSG)은 stdin으로 넘어가는 데이터지 실행되는 명령이 아니다.
// 커밋 메시지·문서를 heredoc으로 넘기는 일이 잦고, 그 안에 배포 명령을 예시로 적는 일도
// 잦다 — 실제로 이 게이트를 강화한 커밋 자신이 여기 걸렸다.
// 다만 셸에 먹이는 heredoc(bash <<EOF)은 실행되므로 아래에서 payload로 따로 검사한다.
// 구분자 뒤에는 같은 줄에 파이프·리다이렉트가 더 붙을 수 있다(`<<'MSG' | tail -6`).
// [^\n]* 로 그 나머지를 흡수하지 않으면 heredoc 으로 인식되지 않는다.
const HEREDOC = /<<-?\s*(['"]?)(\w+)\1[^\n]*\r?\n([\s\S]*?)\r?\n[ \t]*\2\b/g;
const heredocs = [...cmd.matchAll(HEREDOC)];
const shellFedHeredocs = heredocs
  .filter((m) => {
    // heredoc 연산자 앞의 명령 머리가 셸이면 본문이 실행된다.
    const before = cmd.slice(0, m.index);
    return /(?:^|&&|\|\||;|\||\n)\s*(?:[\w./~-]*\b(?:ba|z|k|da)?sh)\s*(?:-\w+\s*)*$/.test(before);
  })
  .map((m) => m[3])
  .join('\n');
const withoutHeredocs = cmd.replace(HEREDOC, '<<HEREDOC');

// 따옴표 안 문자열(커밋 메시지, echo 인자 등)은 명령이 아니므로 제거 후 검사.
// 실제 배포 명령의 머리는 따옴표 밖에 있으므로 탐지에 영향 없다.
const stripped = withoutHeredocs
  .replace(/"(?:[^"\\]|\\.)*"/g, '""')
  .replace(/'(?:[^'\\]|\\.)*'/g, "''");

// 명령 러너(bash -c "…", sh -c '…')는 따옴표 안이 곧 실행될 명령이다.
// 위 스트리핑이 그 알맹이를 지워 버리므로, 러너 뒤 따옴표 안만 따로 꺼내 함께 검사한다.
// 2026-09-05 감사에서 `bash -c "firebase deploy"` 가 통과했다 —
// 오탐을 막으려고 넣은 스트리핑이 오히려 우회 경로가 된 경우다.
const RUNNER_PAYLOAD =
  /\b(?:ba|z|k|da)?sh\s+(?:-[a-zA-Z]+\s+)*-c\s+(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')/g;
const runnerPayloads = [...cmd.matchAll(RUNNER_PAYLOAD)]
  .map((m) => m[1] ?? m[2] ?? '')
  .join('\n');

// 검증을 우회할 수 있는 직접 배포 명령만 게이트 대상.
// 명령 세그먼트(&&, ;, |, 줄바꿈)의 시작에서만 인식 → 따옴표 안 'deploy' 제외.
//
// 세그먼트 시작에서 흡수하는 접두:
//   - 환경변수      FOO=1 firebase deploy
//   - 러너          npx / npx -y / npm exec -- / pnpm dlx / yarn dlx / bunx
//   - 실행 파일 경로  ./node_modules/.bin/firebase, /usr/bin/gcloud
// 접두 표기법만 바꿔 게이트를 빠져나가지 못하게 한다.
const PREFIX = String.raw`(?:\w+=\S*\s+)*(?:(?:npx|bunx)\s+(?:-y\s+)?|npm\s+exec\s+(?:--\s+)?|(?:pnpm|yarn)\s+dlx\s+)?[\w./~-]*`;
const DIRECT_DEPLOY = new RegExp(
  String.raw`(^|&&|\|\||;|\||\n)\s*${PREFIX}(firebase(?:-tools(?:@\S+)?)?\s+deploy|gcloud\s+run\s+deploy)\b`,
);

const payloads = `${runnerPayloads}\n${shellFedHeredocs}`;

if (!DIRECT_DEPLOY.test(stripped) && !DIRECT_DEPLOY.test(payloads)) process.exit(0);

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
