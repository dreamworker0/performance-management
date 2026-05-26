---
description: Cloud Run API(performance-management-api, asia-northeast3) 배포
---

[.agent/workflows/cloud-run-deploy.md](../../.agent/workflows/cloud-run-deploy.md) 절차를 따라 `api/` 디렉토리를 Cloud Run에 배포한다. Prisma 마이그레이션 적용 여부, 환경변수(`DATABASE_URL`/`FIREBASE_PROJECT_ID`/`CORS_ORIGINS`), 라우트 등록(`api/src/routes/index.ts`)을 사전 점검.
