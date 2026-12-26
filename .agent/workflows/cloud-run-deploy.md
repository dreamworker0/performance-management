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

## 1. GitHub Actions 배포 (기본 경로)

> **자동 배포가 켜져 있다(2026-09-04~).** `master`의 CI(`CI — 린트 · 테스트 · 빌드`)가 성공하면
> `deploy-api.yml`이 `workflow_run`으로 이어받아 `deploy_only`를 수행한다. push 직결이 아니라
> CI 성공 뒤라, 빨간 커밋은 배포되지 않는다.
>
> 자동 경로가 실제로 배포하는 조건은 둘 다 참일 때뿐이다.
>
> | 조건 | 판정 주체 | 아니면 |
> |---|---|---|
> | 운영 리비전 이후 `api/`가 바뀌었다 | `migration-guard`의 `api_changed` | 배포 skip(정상) |
> | 운영에 미적용 Prisma 마이그레이션이 없다 | `migration-guard` | 잡 실패 → 아래 수동 순서 |
>
> 기준점은 `github.event.before`가 아니라 **운영 리비전의 `SENTRY_RELEASE`**(= 배포된 커밋 SHA)다.
> 실제로 무엇이 돌고 있는지가 유일한 진실이고, 배포가 막혀 있는 동안 비교 범위가 누적된다.
> 그 SHA를 저장소에서 찾을 수 없으면 판정을 포기하지 않고 **잡을 실패시킨다**(fail-closed).

자동 배포가 막혔거나 마이그레이션 순서를 사람이 정해야 할 때는 수동 실행한다.
GitHub Actions → **Deploy API — Cloud Run** → **Run workflow**에서 `operation=deploy_only`를 선택한다. 이 job이 API 테스트·빌드·Cloud Run 배포 후 `/health/ready`와 최신 ready revision의 트래픽 100%를 검증한다.

### 비상 직접 소스 배포

> ⚠️ **먼저 로컬에서 `dist`를 빌드해야 한다.** `api/Dockerfile`은 `COPY dist ./dist`로 **로컬에 미리 빌드된 `dist/`만 복사**한다(컨테이너 안에서 tsc를 돌리지 않는다 — Buildpacks가 아니라 Dockerfile 빌드다). 선빌드를 건너뛰면 **이전 컴파일본이 그대로 배포되는 stale 배포 버그**가 난다.

```
# 1) dist 재빌드 (필수) — 루트에서
npm run api:build          # = api 디렉토리 tsc 빌드 (또는 `cd api && npm run build`)

# 2) 반영 확인 (선택) — 변경 키워드가 dist에 들어갔는지
grep -c "<변경키워드>" api/dist/index.js

# 3) 배포 — 루트에서 (dist를 담은 api/Dockerfile로 빌드)
#    --update-env-vars로 SENTRY_RELEASE를 반드시 함께 갱신한다. 빠뜨리면 리비전에
#    이전 배포의 커밋 SHA가 그대로 남아 배포본을 잘못 식별하게 된다.
gcloud run deploy performance-management-api --source ./api --region asia-northeast3 --project performance-management-e52ed --update-env-vars "SENTRY_RELEASE=$(git rev-parse HEAD)"
```

비상 직접 배포 후에도 §3 트래픽과 §4 readiness를 모두 수동 확인한다.

### 배포된 커밋 확인

리비전에 새겨진 커밋 SHA를 읽는다(GitHub Actions 배포는 자동으로 새긴다).

```
gcloud run revisions describe <리비전명> --region asia-northeast3 --project performance-management-e52ed --format="value(spec.containers[0].env)" | tr ';' '\n' | grep SENTRY_RELEASE
```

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
| `DATABASE_URL` | Cloud SQL `perfmgmt-prod` 연결 문자열 (서울). 시크릿 이름은 **`DATABASE_URL_CLOUDSQL`** — 시크릿 `DATABASE_URL`은 옛 Neon 주소다. GitHub 저장소 시크릿에도 같은 이름 `DATABASE_URL_CLOUDSQL`이 있는데 값의 형식이 다르다(`migrate_only`가 쓰는 Proxy 주소 `127.0.0.1:5432`). 비밀번호를 바꾸면 둘 다 고친다 | ✅ Secret Manager |
| `FIREBASE_PROJECT_ID` | 토큰 검증용 | ⭕ env-vars |
| `CORS_ORIGINS` | 허용 도메인(쉼표 구분) | ⭕ env-vars |
| `SENTRY_DSN_API` | Sentry 프로젝트 DSN | ✅ Secret Manager |
| `KAKAO_REST_API_KEY` | 카카오 행정동 조회 | ✅ Secret Manager |
| `PII_ENCRYPTION_KEY` | 이용자 연락처·주소 AES-256-GCM 키 — **분실 시 복구 불가** | ✅ Secret Manager |
| `SENTRY_RELEASE` | 배포본 커밋 SHA — 리비전 식별 + Sentry 릴리스 추적 | ⭕ env-vars, GitHub Actions 배포가 자동 갱신(수동 배포는 §1 명령대로 직접 갱신) |
| `SA_TEST_ORG_ID` | 슈퍼관리자 체험 모드가 임시 소속으로 쓰는 **데모 기관** id(승인 상태여야 함). 없으면 체험 모드는 503으로 닫힌다(2026-10-17 권한 감사 결정 #23 — 실제 고객 기관 데이터를 열지 않는다). 설정: `gcloud run services update performance-management-api --region asia-northeast3 --update-env-vars SA_TEST_ORG_ID=<데모기관id>` | ⭕ env-vars, 수동 설정(배포가 `--update-env-vars`라 유지된다) |

## 3. 새 revision 트래픽 확인

배포 직후 1~2분 안에 자동으로 100% 트래픽이 새 revision으로 넘어간다.

```
gcloud run services describe performance-management-api --region asia-northeast3 --format="value(status.traffic[].percent,status.traffic[].revisionName)"
```

콘솔: <https://console.cloud.google.com/run/detail/asia-northeast3/performance-management-api> → "버전" 탭

## 4. 동작 확인

배포 후 readiness check:

```
curl -fsS https://performance-management-api-909413375963.asia-northeast3.run.app/health/ready
```

기대 응답의 `status`: `ready`

`checks`는 `database`·`auth`·`firebaseProjectId`·`piiKey` 넷이며 모두 `ok`여야 한다.

`auth`는 **자격증명이 실제로 필요한 호출**(`listUsers(1)`)로 확인한다 — `verifyIdToken`은 구글 공개키만 필요해 ADC·서비스 계정이 깨져도 성공하므로 검증에 쓸 수 없다. 이 점검이 없던 동안 `/health/ready`는 `FIREBASE_PROJECT_ID` 환경변수 존재만 보고 인증이 죽어도 `ready`를 반환했다.

주의: `auth`가 `ok`여도 커스텀 클레임 쓰기·Firestore·Storage까지 정상이라는 보장은 아니다. 인증 초기화를 바꾸는 배포라면 프론트엔드에서 실제 로그인까지 확인한다.

운영 로그 (최근 30줄):
```
gcloud run services logs read performance-management-api --region asia-northeast3 --limit 30
```

Sentry 활성화 확인 — 다음 메시지가 **없으면** Sentry 활성:
```
[API] SENTRY_DSN_API 미설정 — Sentry 비활성
```

## 5. 롤백 (이전 revision으로)

> 파괴적 `DROP` migration 적용 후에는 삭제된 스키마를 참조하는 구 revision으로 rollback할 수 없다. 이 경우 Cloud SQL 백업을 복원하고 호환 가능한 새 revision을 배포한다.
>
> `00173-k4m`과 그 이전 revision은 옛 Neon(읽기 전용)을 보므로 rollback 대상이 아니다.

```
gcloud run services update-traffic performance-management-api --region asia-northeast3 --to-revisions=<리비전 이름>=100
```

`<리비전 이름>`에는 `00174-6wm` 이후의 리비전만 넣는다.

이전 revision 이름은 콘솔의 "버전" 탭 또는:
```
gcloud run revisions list --service performance-management-api --region asia-northeast3 --limit 5
```

## 6. Prisma 마이그레이션 (DB 스키마 변경 시)

> ⚠️ 운영 migration과 API 배포는 `.github/workflows/deploy-api.yml`에서 한 run에 하나의 operation만 실행한다. 직접 운영 DB 명령을 실행하지 않는다.

### ⚠️ 먼저 — 지금 어느 DB를 보고 있는가

`api/.env`의 `DATABASE_URL`은 **운영이 아니라 Neon 개발 브랜치**를 가리킨다. 운영은 Cloud SQL이다.

| | 접속 대상 |
|---|---|
| 개발 (`api/.env`) | Neon `ep-broad-sea-…` |
| **운영** (시크릿 `DATABASE_URL_CLOUDSQL`) | Cloud SQL `perfmgmt-prod`, DB `perfmgmt` |
| 옛 운영 (시크릿 `DATABASE_URL`) | Neon `ep-summer-sun-…` — 2026-12-26 전환 시점의 읽기 전용 사본. **운영으로 읽지 않는다** |

헷갈리면 `cd api && npx tsx scripts/check-db-identity.ts`로 접속 대상과 행 수를 본다.

그래서 `cd api && npx prisma migrate status`를 그냥 돌리면 **개발 브랜치 상태**가 나온다. 2026-09-05 2차 감사에서 실제로 이걸 운영 드리프트로 오인해, 개발 브랜치의 미적용 5건을 운영 사고로 진단했다. 운영은 27개가 전부 적용된 최신 상태였다.

운영을 보려면 그 세션에서만 덮어쓴다. Cloud SQL은 공개 접속을 받지 않으므로 Auth Proxy를 거친다. 한 번만 `gcloud components install cloud-sql-proxy`로 설치하고, 다른 터미널에서 켜 둔다:

```powershell
cloud-sql-proxy --port 5433 performance-management-e52ed:asia-northeast3:perfmgmt-prod
```

> Proxy가 켜진 동안 `127.0.0.1:5433`은 **운영 DB다.** 시드·`migrate dev`를 돌리지 말고, 다 보면 Proxy를 끈다.

시크릿의 주소는 Cloud Run 안에서 쓰는 형태라 호스트만 Proxy로 바꾼다. **시크릿을 화면에 띄우지 않는 형태**로 하고, 먼저 `npx tsx scripts/check-db-identity.ts`로 `host=127.0.0.1 db=perfmgmt`인지 확인한다:

```powershell
$env:DATABASE_URL = (gcloud secrets versions access latest --secret=DATABASE_URL_CLOUDSQL --project=performance-management-e52ed) -replace '@localhost/','@127.0.0.1:5433/' -replace '\?.*$',''
cd api; npx prisma migrate status
Remove-Item Env:\DATABASE_URL
```

`gcloud secrets versions access`를 그냥 실행하면 자격증명이 터미널 스크롤백에 평문으로 남는다 — 실제로 그렇게 노출돼 회전이 필요해진 적이 있다.

### 운영 스키마가 마이그레이션 이력과 일치하는지 대조

`migrate status`는 **이력 테이블만** 본다. "27개 전부 적용됨"이 나와도 운영 DB의 실제 DDL이 스키마와 같다는 보장은 아니다 — 과거 `db push`·수동 DDL로 들어간 객체가 있으면 이력은 깨끗한데 실물이 다르다(W12가 바로 그 상황이었다).

실물 대조는 손으로 하지 않는다. Prisma가 이미 한다:

```powershell
$env:DATABASE_URL = (gcloud secrets versions access latest --secret=DATABASE_URL_CLOUDSQL --project=performance-management-e52ed) -replace '@localhost/','@127.0.0.1:5433/' -replace '\?.*$',''
cd api
npx prisma migrate diff --from-schema-datamodel prisma/schema.prisma --to-url $env:DATABASE_URL --script
Remove-Item Env:\DATABASE_URL
```

**읽기 전용이다** — `--script`는 "이 DDL을 실행하면 맞춰진다"는 SQL을 출력할 뿐 아무것도 실행하지 않는다.

| 출력 | 뜻 |
|---|---|
| 비어 있음 (또는 `-- This is an empty migration.`) | 운영 DDL이 `schema.prisma`와 일치. 드리프트 없음 |
| SQL 이 나옴 | 그 SQL 이 **차이의 목록**이다. 무엇이 어긋났는지 그대로 읽힌다 |

SQL 이 나왔다고 바로 실행하지 않는다. 방향을 먼저 판단한다 — 운영에만 있는 객체(예전 수동 DDL 잔재)인지, 운영에 없는 객체(적용 누락)인지에 따라 처리가 다르다. `pg_dump --schema-only` 를 떠서 눈으로 보는 것보다 이쪽이 정확하고 빠르다.

개발 마이그레이션 생성:
```
cd api && npm run db:migrate:dev -- --name <변경설명>
```

운영 순서:

- additive 변경: `migrate_only` run 성공 확인 → 별도 `deploy_only` run → readiness·트래픽 확인
- 파괴적 변경: DB 백업(OPERATIONS §4.4) → `deploy_only` run → `/health/ready`·최신 revision 트래픽 100% 확인 → 별도 `migrate_only` run → 재확인

상세 복구 한계와 체크리스트는 [OPERATIONS.md §4.5](../../OPERATIONS.md)를 따른다.

## 7. 트러블슈팅

| 증상 | 점검 |
|---|---|
| 502 / 503 응답 | `gcloud run services logs read` → init 단계 에러(.env 누락, Prisma 연결 실패) |
| Sentry 미작동 | `SENTRY_DSN_API` 환경변수 존재 여부, init 로그 확인 |
| CORS 차단 | `CORS_ORIGINS`에 프론트 도메인(`https://performance-management-e52ed.web.app`) 포함 여부 |
| DB(Cloud SQL) 연결 실패 | `gcloud sql instances describe perfmgmt-prod --format="value(state)"`가 `RUNNABLE`인지, 리비전에 Cloud SQL 연결이 붙어 있는지, 런타임 SA에 `roles/cloudsql.client`가 있는지 확인. `too many connections`면 OPERATIONS §4.4 |
| 새 라우트 404 | `api/src/routes/index.ts`에 등록했는지 |

## 참고

- 서비스 콘솔: <https://console.cloud.google.com/run/detail/asia-northeast3/performance-management-api>
- Sentry 프로젝트(API): `performance-management-api` (Node.js/Express)
- 환경변수 갱신 표: [OPERATIONS.md §5.1](../../OPERATIONS.md)
- 백업·복구: [OPERATIONS.md §4.4](../../OPERATIONS.md)
