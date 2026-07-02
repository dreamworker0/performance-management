
> ⚠️ **비상용 수동 경로** — 평시 배포는 master push 자동 배포가 1차 경로다 ([push-deploy.md](push-deploy.md)). 이 워크플로는 CI 불능 시에만 사용한다.
---
description: 프론트엔드(Hosting)만 Firebase에 배포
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

4. Deploy Hosting only:
```
fnm env --use-on-cd --shell powershell | Out-String | Invoke-Expression; fnm use 22; firebase deploy --only hosting
```
Working directory: `.`
⚠️ exit code 1로 실패하면 최대 2회 재시도한다.
