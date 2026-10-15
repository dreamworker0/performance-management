# 운영 모니터링 가이드

## 1. Cloud Monitoring 대시보드

### Google Cloud Console에서 설정
1. [Cloud Monitoring](https://console.cloud.google.com/monitoring) 접속
2. **대시보드** → **대시보드 만들기** 클릭
3. 아래 차트를 추가:

| 차트 | 메트릭 | 필터 |
|------|--------|------|
| 실행 횟수 | `cloudfunctions.googleapis.com/function/execution_count` | `status = "error"` |
| 실행 시간 | `cloudfunctions.googleapis.com/function/execution_times` | (없음) |
| 활성 인스턴스 | `cloudfunctions.googleapis.com/function/active_instances` | (없음) |

### 추천 위젯 구성
```
── 1행 ──
[ 총 실행 횟수 (라인) ] [ 에러 횟수 (라인, 빨강) ]

── 2행 ──
[ 평균 실행 시간 (라인) ] [ 활성 인스턴스 (라인) ]
```

### Cloud Functions 모니터링
1. [GCP Console](https://console.cloud.google.com/functions) → Cloud Functions
2. 각 함수 클릭 → **로그** / **메트릭** 탭 확인
3. 주요 지표:
   - **호출 횟수**: 비정상적 급증 감지
   - **에러율**: 5xx 에러 비율
   - **실행 시간**: 평균/P95 지연 시간
   - **메모리 사용량**: 한도 초과 여부

### Cloud Logging 필터 — Cloud Functions
```
resource.type="cloud_function"
resource.labels.function_name=("backupFirestore" OR "dailyNightlyBatch" OR "sendInactiveOrgAlimtalkScheduled")
severity>=WARNING
```

### Cloud Logging 필터 — Cloud Run API

API는 구조화 JSON 한 줄로 로그를 남긴다([api/src/lib/logger.ts](../api/src/lib/logger.ts)).
`severity`·`message`는 Cloud Logging이 직접 읽고, 나머지는 `jsonPayload.*`로 들어간다.

```
# 5xx·경고만
resource.type="cloud_run_revision"
resource.labels.service_name="performance-management-api"
severity>=WARNING

# 한 요청에서 벌어진 일 전부 — 사용자가 제보한 requestId로 좁힌다
# (500 응답 본문에 requestId가 함께 나간다)
jsonPayload.requestId="<제보받은 값>"

# 느린 요청 — 액세스 로그의 durationMs
jsonPayload.durationMs>3000

# 교차 기관 접근 차단·슈퍼관리자 테스트 모드·공지 발송 같은 감사 이벤트
jsonPayload.event=("cross_org_blocked" OR "sa_test_mode" OR "super_admin_change" OR "admin_notice")

# 특정 기관에서 난 일만
jsonPayload.organizationId="<기관 id>"
```

요청마다 `x-request-id` 응답 헤더가 나간다. 클라이언트가 같은 헤더를 보내면 그 값을
그대로 잇는다 — 브라우저 로그와 서버 로그를 한 키로 묶을 수 있다.
Cloud Run이 넣는 `X-Cloud-Trace-Context`가 있으면 trace 필드도 함께 실어, 콘솔에서
요청 단위로 묶여 보인다.

`LOG_LEVEL` 환경변수로 레벨을 조절한다(기본 `info`). 조사 중에만 `debug`로 올린다.

---

## 2. Sentry 에러 추적

프로젝트는 셋이고 설정 파일도 셋이다. 셋 다 `release`·`environment`·샘플링을 환경변수로 받는다.

| 대상 | 설정 파일 | DSN 환경변수 | environment 기본값 |
|---|---|---|---|
| 프론트엔드 (브라우저) | [src/lib/sentry.ts](../src/lib/sentry.ts) | `VITE_SENTRY_DSN` | Vite `MODE` (`production`) |
| Cloud Functions | [functions/src/sentry.ts](../functions/src/sentry.ts) | `SENTRY_DSN_FUNCTIONS` | `cloud-functions` |
| Cloud Run API | [api/src/lib/sentry.ts](../api/src/lib/sentry.ts) | `SENTRY_DSN_API` | `NODE_ENV` |

DSN이 없으면 셋 다 조용히 no-op이다 — 로컬·CI에 영향이 없다.

### 릴리스(release) — 어느 배포본에서 난 에러인가

셋 다 배포 커밋 SHA를 릴리스 이름으로 쓴다. 세 곳이 같은 이름을 쓰므로 한 배포본의 에러를
프론트·Functions·API에 걸쳐 한 묶음으로 볼 수 있다.

| 대상 | 주입 지점 | 변수 |
|---|---|---|
| 프론트엔드 | [deploy.yml](../.github/workflows/deploy.yml) `Build` 스텝 env | `VITE_SENTRY_RELEASE` |
| Cloud Functions | [deploy.yml](../.github/workflows/deploy.yml) `Create .env files` 스텝이 `functions/.env`에 추가 | `SENTRY_RELEASE` |
| Cloud Run API | [deploy-api.yml](../.github/workflows/deploy-api.yml) `--update-env-vars` | `SENTRY_RELEASE` |

`workflow_run`으로 이어지는 배포는 `github.sha`가 CI가 검증한 커밋과 다를 수 있다. 그래서
프론트·Functions는 checkout과 같은 식(`github.event.workflow_run.head_sha || github.sha`)을 쓴다.
이 계약은 `src/__tests__/lib/operationsContracts.test.ts`가 지킨다.

확인 방법:

```bash
# 프론트 번들에 릴리스가 박혔는지 (빌드 후) — 커밋 SHA가 그대로 보인다
grep -rc "<커밋 SHA>" dist/assets/*.js | grep -v ":0$"

# Cloud Run 리비전에 새겨진 릴리스
gcloud run revisions describe <리비전> --region asia-northeast3 --format="value(spec.containers[0].env)"
```

Sentry UI에서는 이슈 상세의 **Last seen in release**로 배포본을 특정한다. 릴리스가 비어 있으면
주입이 끊긴 것이니 위 표의 주입 지점부터 본다.

### 샘플링

| 대상 | tracesSampleRate | 조정 변수 |
|---|---|---|
| 프론트엔드 | 운영 0.3 / 개발 0 | (코드 상수) |
| Cloud Functions | 0.1 | `SENTRY_TRACES_SAMPLE_RATE` |
| Cloud Run API | 0.3 | `SENTRY_TRACES_SAMPLE_RATE` |

비용이 문제가 되면 `SENTRY_TRACES_SAMPLE_RATE=0`으로 트레이싱만 끈다 — 에러 수집은 유지된다.

### 노이즈 필터

브라우저 확장·인앱 브라우저·네트워크 환경 탓에 올라오는 앱 버그가 아닌 에러는
[src/lib/sentry.ts](../src/lib/sentry.ts)의 `ignoreErrors` 배열과 `beforeSend` 훅에서만 거른다.
다른 곳에 흩어 놓지 않는다. 새 노이즈를 추가할 때는 `sentry-noise-filter` 스킬을 쓴다.

API는 5xx만 캡처하고(`errorHandler`), 검증 에러(`ZodError`)는 `beforeSend`에서 이중으로 막는다.

---

## 3. 알림 정책 (Alerting Policy)

### 필수 알림 3개

#### (1) 높은 에러율
- **조건**: `execution_count(status=error)` / `execution_count(total)` > **5%** (5분 윈도우)
- **심각도**: Critical
- **알림 채널**: 이메일 + Slack (선택)

#### (2) 높은 지연 시간
- **조건**: p95 `execution_times` > **10초** (5분 윈도우)
- **심각도**: Warning
- **대상 함수**: `backupFirestore`, `dailyNightlyBatch`, `sendInactiveOrgAlimtalkScheduled`

#### (3) 함수 크래시
- **조건**: `execution_count(status=crash)` > **0** (1분 윈도우)
- **심각도**: Critical

### 설정 방법
1. **모니터링** → **알림** → **정책 만들기**
2. 조건 추가 → 위 메트릭/임계값 입력
3. 알림 채널 설정 (이메일 필수, Slack Webhook 선택)
4. 문서 추가: 담당자 연락처, 대응 절차 링크

---

## 4. 로그 기반 모니터링

### 에러 로그 알림
```
resource.type="cloud_function"
severity>=ERROR
```

### Cloud Logging → 알림 만들기
1. [Logs Explorer](https://console.cloud.google.com/logs) 접속
2. 위 필터 입력 → **알림 만들기** 클릭
3. 빈도: **5분 내 1건 이상** → 알림 발송

---

## 5. Firestore 사용량 모니터링
1. [GCP Console](https://console.cloud.google.com/firestore) → Firestore → **사용량** 탭
2. 주요 지표:
   - 일간 읽기/쓰기/삭제 수
   - 저장 용량 추이
   - 인덱스별 저장 크기

---

## 6. 비용 모니터링

1. **결제** → **예산 및 알림** → **예산 만들기**
2. 월 예산 설정 (예: ₩50,000)
3. 임계값: 50%, 80%, 100%에서 이메일 알림

---

## 7. 비용 최적화 체크리스트

| 주기 | 확인 항목 |
|---|---|
| 주간 | Cloud Functions 에러율 확인 |
| 월간 | Firestore 읽기/쓰기 추이 확인 |
| 월간 | GCS 아카이브 용량 확인 |
| 분기 | 미사용 인덱스 검토 (인덱스 탭 → 쿼리 히트 수) |

---

## 8. CLI로 빠른 확인

```bash
# 최근 에러 로그 확인
gcloud functions logs read --min-log-level=ERROR --limit=20

# 현재 배치 함수 로그
gcloud functions logs read dailyNightlyBatch --limit=50

# 함수 상태 확인
gcloud functions list --format="table(name,status,runtime)"
```

> **참고**: 프로젝트 내 `/logs` 슬래시 커맨드로도 Cloud Functions 로그를 빠르게 확인할 수 있다.
