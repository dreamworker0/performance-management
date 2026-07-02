---
description: 프로덕션 빌드 검증 (배포 없이 빌드만 실행)
---

// turbo-all

> 💡 **Node 22 LTS 권장** (Functions·Cloud Run 런타임과 일치). Node 24도 빌드 가능하다 — 과거 Rollup 스택 오버플로우는 Vite 8 전환으로 해소됐다.

1. Activate fnm + Switch to Node 22 LTS:
```
fnm env --use-on-cd --shell powershell | Out-String | Invoke-Expression; fnm use 22
```
Working directory: `.`

2. Verify Node version (반드시 v22.x 확인):
```
node --version
```
Working directory: `.`

3. Build for production:
```
npm run build
```
Working directory: `.`
