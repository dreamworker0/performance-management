---
description: 배포된 백엔드(Cloud Run API·Cloud Functions)의 생존 여부 헬스 체크
---

// turbo-all

> 💡 배포 후 백엔드 3표면 중 **Cloud Run API**와 **Cloud Functions**의 생존 여부를 확인한다.
> (Firestore는 규칙·에뮬레이터로 검증하므로 여기 대상이 아니다.)

## 1. Cloud Run API 헬스 체크

```
curl -s https://performance-management-api-909413375963.asia-northeast3.run.app/health
```

기대 응답: `{"status":"ok"}`. 502/503이면 [cloud-run-deploy.md](cloud-run-deploy.md) §7 트러블슈팅 참고.

## 2. Cloud Functions 상태·로그

```
gcloud functions list --project performance-management-e52ed --regions asia-northeast3
firebase functions:log --only apiHealthCheck
```

- 스케줄/배치 함수(`dailyNightlyBatch`, `backupFirestore`, `sendInactiveOrgAlimtalkScheduled` 등)는 최근 실행 로그로 성공 여부 확인.
- Functions 로그 상세는 [logs.md](logs.md) 워크플로 참고.
