#!/bin/bash
# SessionStart hook: Claude Code 웹(원격) 세션에서 루트·api·functions 의존성을 설치해
# lint / type-check / vitest(루트·api)가 바로 돌 수 있게 한다. 로컬 세션에서는 no-op.
set -euo pipefail

if [ "${CLAUDE_CODE_REMOTE:-}" != "true" ]; then
  exit 0
fi

cd "$CLAUDE_PROJECT_DIR"

# 성공 스탬프 기준으로 멱등 — 부분 실패(네트워크 정책 차단 등) 시 다음 세션에서 재시도한다.
# 설치 실패가 세션 시작 자체를 막지 않도록 exit 0으로 마무리한다.
# 루트·api·functions 세 곳이 다 필요하다(.agent/workflows/setup.md §5) — 루트만 깔면
# `cd api && npx vitest run`부터 막힌다. api는 prisma generate까지 해야 테스트가 돈다.
install_once() {
  local dir="$1" label="$2"
  local stamp="$dir/node_modules/.claude-install-ok"
  [ -f "$stamp" ] && return 0
  if npm --prefix "$dir" install --no-audit --no-fund; then
    mkdir -p "$dir/node_modules" && touch "$stamp"
  else
    echo "⚠️ $label npm install 부분 실패 — 환경 네트워크 정책이 일부 패키지 소스(cdn.sheetjs.com 등)를 막았을 수 있다. 설치된 범위로 계속한다." >&2
  fi
}

install_once "." "루트"
install_once "api" "api"
install_once "functions" "functions"

if [ -d api/node_modules/prisma ] && [ ! -d api/node_modules/.prisma/client ]; then
  npm --prefix api exec prisma generate >/dev/null 2>&1 ||
    echo "⚠️ api prisma generate 실패 — api 테스트 전에 'npm --prefix api exec prisma generate'를 다시 실행한다." >&2
fi

exit 0
