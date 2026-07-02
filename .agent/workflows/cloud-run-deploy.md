---
description: Cloud Run API(performance-management-api) 배포, 환경변수 등록, 새 revision 확인 절차
---

// turbo-all

> ⚠️ Cloud Run은 Firebase Hosting과 별도다. `firebase deploy --only hosting`은 Cloud Run에 영향을 주지 않는다.
> 프로젝트 ID는 `performance-management-e52ed`, 서비스 이름은 `performance-management-api`, 리전은 `asia-northeast3`.

## 사용 시점

- `api/` 디렉토리 코드가 바뀌었을 때
- 환경변수(`DATABASE_URL`, `SENTRY_DSN_API`, `CORS_ORIGINS`, `KAKAO_REST_API_KEY` 등) 추가·변경할 때
- 새 revision 트래픽 라우팅을 확인하거나 롤백할 때

---

## 1. 소스 배포 (가장 자주 쓰는 경로)

> ⚠️ **먼저 로컬에서 `dist`를 빌드해야 한다.** `api/Dockerfile`은 `COPY dist ./dist`로 **로컬에 미리 빌드된 `dist/`만 복사**한다(컨테이너 안에서 tsc를 돌리지 않는다 — Buildpacks가 아니라 Dockerfile 빌드다). 선빌드를 건너뛰면 **이전 컴파일본이 그대로 배포되는 stale 배포 버그**가 난다.

```
# 1) dist 재빌드 (필수) — 루트에서
npm run api:build          # = api 디렉토리 tsc 빌드 (또는 `cd api && npm run build`)

# 2) 반영 확인 (선택) — 변경 키워드가 dist에 들어갔는지
grep -c "<변경키워드>" api/dist/index.js

# 3) 배포 — 루트에서 (dist를 담은 api/Dockerfile로 빌드)
gcloud run deploy performance-management-api --source ./api --region asia-northeast3 --project performance-management-e52ed
```

배포 완료 시 새 revision(예: `-00004-abc`)이 생성되고 자동으로 100% 트래픽을 받는다.

## 2. 환경변수 추가·변경

### 단순 변수 (DSN, KEY 등)

```
gcloud run services update performance-management-api --region asia-northeast3 --update-env-vars KEY1=value1,KEY2=value2
```

### 비밀(Secret Manager — 2026-06-12부터 민감값 전부 적용 완료)

```
echo -n "<값>" | gcloud secrets create <이름> --data-file=- --replication-policy=automatic
gcloud secrets add-iam-policy-binding <이름> --member="serviceAccount:<SA>" --role=roles/secretmanager.secretAccessor
gcloud run services update performance-management-api --region asia-northeast3 --update-secrets KEY=<이름>:latest
```

서비스 계정 조회:
```
gcloud run services describe performance-management-api --region asia-northeast3 --format="value(spec.template.spec.serviceAccountName)"
```

비어있으면 기본 Compute SA: `<프로젝트번호>-compute@developer.gserviceaccount.com`

### 환경변수 목록 (2026-06 기준 — 민감값은 전부 Secret Manager 시크릿 참조 적용됨)

| 키 | 용도 | 비밀? |
|---|---|---|
| `DATABASE_URL` | Neon PostgreSQL 연결 문자열 (ap-southeast-1) | ✅ Secret Manager |
| `FIREBASE_PROJECT_ID` | 토큰 검증용 | ⭕ env-vars |
| `CORS_ORIGINS` | 허용 도메인(쉼표 구분) | ⭕ env-vars |
| `SENTRY_DSN_API` | Sentry 프로젝트 DSN | ✅ Secret Manager |
| `KAKAO_REST_API_KEY` | 카카오 행정동 조회 | ✅ Secret Manager |
| `PII_ENCRYPTION_KEY` | 이용자 연락처·주소 AES-256-GCM 키 — **분실 시 복구 불가** | ✅ Secret Manager |
| `SENTRY_RELEASE` | (선택) 릴리스 추적 | ⭕ env-vars, 매 배포 시 갱신 |

## 3. 새 revision 트래픽 확인

배포 직후 1~2분 안에 자동으로 100% 트래픽이 새 revision으로 넘어간다.

```
gcloud run services describe performance-management-api --region asia-northeast3 --format="value(status.traffic[].percent,status.traffic[].revisionName)"
```

콘솔: <https://console.cloud.google.com/run/detail/asia-northeast3/performance-management-api> → "버전" 탭

## 4. 동작 확인

배포 후 health check:

```
curl -s https://performance-management-api-909413375963.asia-northeast3.run.app/health
```

기대 응답: `{"status":"ok"}`

운영 로그 (최근 30줄):
```
gcloud run services logs read performance-management-api --region asia-northeast3 --limit 30
```

Sentry 활성화 확인 — 다음 메시지가 **없으면** Sentry 활성:
```
[API] SENTRY_DSN_API 미설정 — Sentry 비활성
```

## 5. 롤백 (이전 revision으로)

```
gcloud run services update-traffic performance-management-api --region asia-northeast3 --to-revisions=performance-management-api-00002-blz=100
```

이전 revision 이름은 콘솔의 "버전" 탭 또는:
```
gcloud run revisions list --service performance-management-api --region asia-northeast3 --limit 5
```

## 6. Prisma 마이그레이션 (DB 스키마 변경 시)

> ⚠️ 코드 배포보다 **먼저** 마이그레이션을 적용해야 한다. 미적용 상태로 코드 배포 시 운영 쿼리가 실패한다.
> ⚠️ **마이그레이션은 GitHub Actions CI에 포함되지 않는다** — 항상 수동 적용.

개발 마이그레이션 생성:
```
cd api && npm run db:migrate:dev -- --name <변경설명>
```

운영(Neon) 적용 — `api/.env`의 DATABASE_URL이 운영 DB를 가리키므로 그대로 실행:
```
cd api && npx prisma migrate deploy
```
💡 Neon은 콜드스타트로 간헐적 P1001(연결 불가)이 난다 — 잠시 후 재시도하면 붙는다.
💡 큰 변경 전에는 [OPERATIONS.md §4.4](../../OPERATIONS.md)대로 pg_dump를 먼저 떠둔다.

## 7. 트러블슈팅

| 증상 | 점검 |
|---|---|
| 502 / 503 응답 | `gcloud run services logs read` → init 단계 에러(.env 누락, Prisma 연결 실패) |
| Sentry 미작동 | `SENTRY_DSN_API` 환경변수 존재 여부, init 로그 확인 |
| CORS 차단 | `CORS_ORIGINS`에 프론트 도메인(`https://performance-management-e52ed.web.app`) 포함 여부 |
| DB(Neon) 연결 실패 | P1001이면 콜드스타트 — 재시도. 지속되면 Neon 콘솔에서 compute 상태·연결 문자열 확인 |
| 새 라우트 404 | `api/src/routes/index.ts`에 등록했는지 |

## 참고

- 서비스 콘솔: <https://console.cloud.google.com/run/detail/asia-northeast3/performance-management-api>
- Sentry 프로젝트(API): `performance-management-api` (Node.js/Express)
- 환경변수 갱신 표: [OPERATIONS.md §5.1](../../OPERATIONS.md)
- 백업·복구: [OPERATIONS.md §4.4](../../OPERATIONS.md)
