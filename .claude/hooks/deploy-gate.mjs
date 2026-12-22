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
import { join } from 'node:path';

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

// 실행 파일 경로만 따옴표로 감싼 경우(& "C:\…\firebase.cmd" deploy)는 명령 머리이므로
// 아래 스트리핑에 지워지기 전에 이름만 남긴다.
const unquotedHeads = withoutHeredocs.replace(
  /(["'])(?:[^"'\n]*[\\/])?((?:firebase(?:-tools)?|gcloud)(?:\.\w+)?)\1/gi,
  '$2',
);

// 따옴표 안 문자열(커밋 메시지, echo 인자 등)은 명령이 아니므로 제거 후 검사.
// 실제 배포 명령의 머리는 따옴표 밖에 있으므로 탐지에 영향 없다.
const stripped = unquotedHeads
  .replace(/"(?:[^"\\]|\\.)*"/g, '""')
  .replace(/'(?:[^'\\]|\\.)*'/g, "''");

// 명령 러너(bash -c "…", powershell -Command '…', cmd /c "…")는 따옴표 안이 곧 실행될 명령이다.
// 위 스트리핑이 그 알맹이를 지워 버리므로, 러너 뒤 따옴표 안만 따로 꺼내 함께 검사한다.
// 2026-09-05 감사에서 `bash -c "firebase deploy"` 가 통과했다 —
// 오탐을 막으려고 넣은 스트리핑이 오히려 우회 경로가 된 경우다.
const RUNNER_PAYLOAD =
  /\b(?:(?:(?:ba|z|k|da)?sh|powershell|pwsh)(?:\.exe)?\s+(?:-\w+\s+(?:[^-\s"']\S*\s+)?)*?-c(?:ommand)?|cmd(?:\.exe)?\s+\/{1,2}c|eval)\s+(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')/gi;
const runnerPayloads = [...cmd.matchAll(RUNNER_PAYLOAD)]
  .map((m) => m[1] ?? m[2] ?? '')
  .join('\n');

// out="$(npx firebase-tools deploy)" — 큰따옴표 안의 명령 치환($(…)·백틱)도 실행된다.
// 홑따옴표 안은 실행되지 않으므로 먼저 지운다(커밋 메시지에 백틱으로 적은 명령 예시).
const substitutions = [
  ...withoutHeredocs.replace(/'[^'\n]*'/g, "''").matchAll(/\$\(([^)]*)\)|(?<!\\)`([^`]*)`/g),
]
  .map((m) => m[1] ?? m[2])
  .join('\n');

// 검증을 우회할 수 있는 직접 배포 명령만 게이트 대상.
// 명령이 시작되는 자리(&&, ;, |, &, 괄호, 줄바꿈 뒤)에서만 인식 → 'echo … deploy' 같은 인자는 제외.
//
// 시작 자리에서 흡수하는 접두(겹쳐 써도 된다):
//   - 환경변수      FOO=1 firebase deploy
//   - 셸 예약어·감싸는 명령  then / do / timeout 600 / cmd /c …
//   - 러너          npx [옵션] / npm exec -- / pnpm dlx / yarn dlx / bunx
// 실행 파일은 경로와 Windows 확장자(.cmd·.exe·.ps1)를 붙여도 같은 것으로 본다.
// 하위 명령 앞뒤의 전역 옵션(--project x)도 건너뛴다. 표기법만 바꿔 게이트를 빠져나가지 못하게 한다.
//
// 값이 붙는 옵션과 아닌 옵션을 표기만으로 가릴 수 없어 "옵션 + (선택) 값 하나"로 읽는다.
// 대시는 하나만 적는다 — `-{1,2}\S+` 는 같은 글자를 두 가지로 읽어 옵션이 많으면 끝나지 않는다.
// 훅은 5초를 넘기면 차단하지 못하므로 느린 정규식도 우회 경로가 된다.
const OPTS = String.raw`(?:\s+-\S+(?:\s+[^-\s]\S*)?)*`;
const EXT = String.raw`(?:\.(?:cmd|exe|ps1))?`;
const PATH = String.raw`(?:[^\s"'|;&()]*[\\/])?`;
const PREFIX =
  String.raw`(?:(?:\w+=\S*` +
  String.raw`|then|do|else|!|sudo|time|nohup|exec|command|env` +
  String.raw`|timeout(?:\s+-\S+)*\s+\d+\w?` +
  String.raw`|cmd(?:\.exe)?\s+\/{1,2}c` +
  String.raw`|(?:npx|bunx)${EXT}${OPTS}` +
  String.raw`|npm${EXT}\s+exec${OPTS}(?:\s+--)?` +
  String.raw`|(?:pnpm|yarn)${EXT}\s+dlx${OPTS})\s+)*`;
const FIREBASE = String.raw`firebase(?:-tools(?:@[^\s"']+)?)?${EXT}${OPTS}\s+deploy`;
const GCLOUD = String.raw`gcloud${EXT}${OPTS}(?:\s+(?:alpha|beta|preview))?${OPTS}\s+run${OPTS}\s+deploy`;
const DIRECT_DEPLOY = new RegExp(
  String.raw`(?:^|[;|&\n({` + '`' + String.raw`])\s*${PREFIX}${PATH}(?:${FIREBASE}|${GCLOUD})(?![\w:-])`,
  'i',
);

const payloads = `${runnerPayloads}\n${shellFedHeredocs}\n${substitutions}`;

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
// 셸이 하위 폴더에 있어도 찾도록 현재 폴더와 프로젝트 폴더를 모두 본다.
const MARKERS = ['.', process.env.CLAUDE_PROJECT_DIR]
  .filter(Boolean)
  .map((dir) => join(dir, '.claude/.deploy-verified'));
const MAX_AGE_MS = 30 * 60 * 1000;
const fresh = MARKERS.some((marker) => {
  try {
    const ageMs = Date.now() - statSync(marker).mtimeMs;
    return ageMs >= 0 && ageMs <= MAX_AGE_MS;
  } catch { return false; }
});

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
