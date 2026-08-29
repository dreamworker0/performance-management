#!/bin/bash
# SessionStart hook: Claude Code 웹(원격) 세션에서 루트 의존성을 설치해
# lint / type-check / vitest가 바로 돌 수 있게 한다. 로컬 세션에서는 no-op.
set -euo pipefail

if [ "${CLAUDE_CODE_REMOTE:-}" != "true" ]; then
  exit 0
fi

cd "$CLAUDE_PROJECT_DIR"

# 성공 스탬프 기준으로 멱등 — 부분 실패(네트워크 정책 차단 등) 시 다음 세션에서 재시도한다.
# 설치 실패가 세션 시작 자체를 막지 않도록 exit 0으로 마무리한다.
STAMP="node_modules/.claude-install-ok"
if [ ! -f "$STAMP" ]; then
  if npm install --no-audit --no-fund; then
    touch "$STAMP"
  else
    echo "⚠️ npm install 부분 실패 — 환경 네트워크 정책이 일부 패키지 소스(cdn.sheetjs.com 등)를 막았을 수 있다. 설치된 범위로 계속한다." >&2
  fi
fi

exit 0
