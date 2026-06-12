
> ⚠️ **비상용 수동 경로** — 평시 배포는 master push 자동 배포가 1차 경로다 ([push-deploy.md](push-deploy.md)). 이 워크플로는 CI 불능 시에만 사용한다.
---
description: Firestore Rules + Storage Rules만 Firebase에 배포
---

// turbo-all

1. Deploy security rules (Firestore + Storage):
```
fnm env --use-on-cd --shell powershell | Out-String | Invoke-Expression; fnm use 22; firebase deploy --only "firestore:rules,storage"
```
Working directory: `.`
⚠️ exit code 1로 실패하면 최대 2회 재시도한다.
