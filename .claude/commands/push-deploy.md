---
description: master push 자동 배포 모니터링·실패 진단·롤백 (1차 배포 경로)
---

[.agent/workflows/push-deploy.md](../../.agent/workflows/push-deploy.md) 워크플로를 그대로 따라 실행한다. push 전 변경분 검증이 안 됐다면 `pre-deploy-check` 스킬을 먼저 발동시킨다.
