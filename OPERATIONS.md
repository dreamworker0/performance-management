# 🛠️ 운영 가이드 (OPERATIONS)

> 슈퍼관리자 및 운영 담당자를 위한 서비스 운영 매뉴얼

---

## 1. 일상 운영 체크리스트

### 매일 확인

| 항목 | 확인 방법 | 정상 기준 |
|------|----------|----------|
| Functions 에러 | `npm run health` 또는 Firebase Console → Functions → 로그 | ERROR 0건 |
| Firestore 백업 | Cloud Storage → `backups/firestore/YYYY-MM-DD/HH-MM-SS/` (날짜 폴더 아래 실행 시각별) | 오늘 날짜 폴더 존재 |
| Sentry 에러 | [Sentry 대시보드](https://sentry.io) | 새 이슈 없음 |

### 주간 확인

| 항목 | 확인 방법 |
|------|----------|
| Dependabot 알림 | GitHub → Security → Dependabot alerts |
| npm 보안 감사 | `npm run audit` |
| Functions 사용량 | Firebase Console → Functions → 사용량 탭 |
| Firestore 읽기/쓰기 | Firebase Console → Firestore → Usage 탭 |
| PostgreSQL 덤프 | §4.4 — `pg_dump` 후 GCS `backups/pg/` 업로드, 최근 덤프 존재 확인 |

---

## 2. 기관 관리 절차

### 2.1 기관 신청 승인

```
1. 슈퍼관리자 로그인 → 기관 신청 관리
2. "대기 중" 탭에서 신청 확인
3. AI 검증 결과 확인:
   - ✅ aiVerified: true → 이미 자동 승인됨
   - ⚠️ aiVerified: false → 수동 검토 필요
     → 고유번호증 사본 이미지 확인
     → 기관명 일치 여부, 문서 유형 확인
4. "승인" 클릭 → 초대 코드 자동 생성 + 이메일 발송
5. 이메일 발송 실패 시 → 수동으로 초대 코드 전달
```

### 2.2 기관 삭제

```
1. 기관 관리 → 대상 기관 → "삭제" 클릭
2. soft delete 적용 (status: 'deleted')
3. 소속 직원은 즉시 로그인 불가 (실시간 감지)
4. 30일 이내: "삭제된 기관" 탭에서 복구 가능
5. 30일 경과: `dailyNightlyBatch`의 `purgeOrgs` 작업이 자동 영구 삭제
```

### 2.3 기관 복구

```
1. 기관 관리 → "삭제된 기관" 탭
2. 대상 기관 → "복구" 클릭
3. status가 'approved'로 복원
4. 소속 직원이 다시 로그인 가능
```

---

## 3. 장애 대응

### 3.1 Cloud Functions 에러 발생 시

```bash
# 최근 에러 로그 조회
npm run health

# 또는 Firebase CLI로 직접 확인
firebase functions:log --only ocrDocument,autoVerifyDocument
```

**자주 발생하는 에러:**

| 에러 | 원인 | 조치 |
|------|------|------|
| `Gemini API quota exceeded` | AI API 일일 한도 초과 | Google Cloud Console → API 할당량 확인/증가 |
| `messaging/registration-token-not-registered` | FCM 토큰 만료 | 자동 삭제됨 (조치 불필요) |
| Gmail SMTP 인증 실패(535/534) | `GMAIL_APP_PASSWORD`(앱 비밀번호) 만료·변경 | Google 계정 → 앱 비밀번호 재발급 → `functions/.env`의 `GMAIL_USER`/`GMAIL_APP_PASSWORD` 갱신 후 `firebase deploy --only functions` |

### 3.2 외부 API 장애 시

> 자세한 내용: [API_FALLBACK.md](docs/API_FALLBACK.md)

| API | 영향 | 대응 |
|-----|------|------|
| 공휴일 API | 신규 공휴일 미반영 (기존 캐시는 유지) | Firestore `system/holidays` 수동 입력 |
| Gemini API | 문서 AI 분석·FAQ 답변 중단 | Google Cloud Console에서 할당량 확인 후 수동 검토 |
| 알림톡 API | 기관 승인·리마인드 알림톡 발송 중단 | 알리고 상태 확인 후 이메일로 대체 |

### 3.3 서비스 전체 장애 시

1. [Firebase Status](https://status.firebase.google.com/) 확인
2. Firebase Console → Hosting → 최근 배포 롤백 검토
3. Sentry 대시보드에서 에러 패턴 확인
4. 필요 시 이전 버전 재배포: `firebase hosting:clone <version> live`

---

## 4. 데이터 관리

### 4.1 백업 확인

- **자동 백업**: `backupFirestore` 함수가 매일 03:00 KST 실행
- **저장 위치**: Cloud Storage → `backups/firestore/YYYY-MM-DD/HH-MM-SS/` (날짜 폴더 아래 실행 시각별)
- **포함 컬렉션**: organizations, users, categories, clients, performance_records, notifications

```bash
# Firebase Console에서 확인
# Cloud Storage → 버킷 → backups/firestore/ 폴더
```

### 4.2 야간 정리 배치

- `dailyNightlyBatch` 함수가 매일 04:30 KST 실행 — **cleanupCertificateImages** 하나만 한다: 승인 후 30일 지난 기관의 고유번호증 사본을 Storage에서 지우고 Firestore 미러의 URL을 비운다.
- 이어서 04:40 KST에 Cloud Scheduler `data-retention-daily`가 Cloud Run 보관 기한 정리(`api/src/services/retentionService.ts`)를 부른다. 삭제 30일·반려 90일 지난 기관 파기, 파기 기관의 감사 로그(2년)·결제(5년) 정리, 그리고 정본 PG의 고유번호증 사본 URL 정리를 같은 30일 기준으로 한다.
- 예전 배치의 `purgeOrgs`(Firestore 문서만 지움)는 2026-10-05에 보관 기한 정리로 옮겨 없어졌다.

### 4.3 데이터 복구 (수동)

Firestore 백업에서 복구가 필요한 경우:

1. Cloud Storage에서 해당 날짜의 백업 JSON 다운로드
2. Firebase Console → Firestore → 수동으로 문서 생성
3. 또는 Firebase Admin SDK 스크립트로 일괄 복원

### 4.4 PostgreSQL (Neon) 백업·복구

신규 도메인(이용자·사업·실적·단체)은 **Neon**(서버리스 PostgreSQL, ap-southeast-1)에 있으며, Firestore와는 별도의 백업 체계를 따른다.

> ⚠️ 과거 문서는 Cloud SQL 기준이었으나 실제 운영 DB는 Neon이다. `gcloud sql ...` 명령은 이 프로젝트에 해당 없음.

**내장 보호 — Restore History (PITR)**
- Neon은 WAL 기반 복원 이력을 자동 보관한다. 보관 기간은 **플랜에 따라 다름**:
  - Free: 최근 **6시간** 또는 데이터 변경 1GB 중 먼저 도달하는 쪽
  - Launch: 7일 / Scale 이상: 30일
- 현재 플랜·보관 기간 확인: [console.neon.tech](https://console.neon.tech) → 프로젝트 → Settings → **History retention**
- **Free 플랜이라면 실수 삭제를 6시간 안에 발견해야만 복원 가능** — 아래 주기적 덤프가 필수 보완책.

**복구 절차 (Restore from history)**
1. Neon Console → Branches → **Restore** → 복원 시점(타임스탬프) 선택
2. 복원은 새 브랜치로 생성됨 — 운영 브랜치를 직접 덮어쓰지 않는다
3. 복원 브랜치의 연결 문자열로 `pg_dump` → 필요한 테이블/행만 추출해 운영에 선택 반영
4. 검증 후 복원 브랜치 삭제

**스키마·데이터 수동 덤프 (마이그레이션·대규모 import 직전 필수)**
```bash
# Neon은 직접 연결 가능 (프록시 불필요). api/.env의 DATABASE_URL 사용
pg_dump "$DATABASE_URL" --no-owner --no-acl --format=custom --file=backup_$(date +%Y%m%d).dump
# Cloud Storage로 업로드 (Firestore 백업과 같은 버킷)
gcloud storage cp backup_*.dump gs://performance-management-e52ed.firebasestorage.app/backups/pg/
```

**주기 백업 (자동화 — `.github/workflows/pg-backup.yml`)**
- 매일 03:00 KST에 GitHub Actions가 자동으로 덤프를 떠 GCS `backups/pg/`에 올린다 (체크섬 포함, 최근 90개 ≈ 3개월 보존). 2026-09-25 주 1회에서 매일로 바꿨다.
- 필요 시크릿: `DATABASE_URL`(GitHub 저장소 시크릿), `FIREBASE_SERVICE_ACCOUNT`(배포와 공유). 실패 시 `DISCORD_WEBHOOK_URL` 설정돼 있으면 Discord 알림.
- 수동 실행: Actions → "PG Backup" → Run workflow.
- 점검: `gcloud storage ls gs://performance-management-e52ed.firebasestorage.app/backups/pg/ | tail -5` 로 최근 덤프 존재 확인
- 월 1회 복원 리허설: 최신 덤프를 로컬 PG에 `pg_restore` 후 주요 테이블 카운트 확인.

**복구 시 주의**
- `PerformanceRecord`는 부분 UNIQUE / CHECK 제약이 raw SQL로 정의되어 있어 (`api/prisma/migrations/`), `pg_restore --data-only` 시 제약 위반 가능. 전체 복원은 스키마+데이터 모두 복원이 안전.
- 복원 후 반드시 `npm run api:db:migrate`로 최신 스키마 정렬 상태 확인.
- 이용자 연락처·주소는 암호문(enc:v1:)으로 저장됨 — 덤프 파일만으로는 평문 복원 불가, **`PII_ENCRYPTION_KEY`(Secret Manager)가 함께 있어야** 의미 있는 복구가 된다. 키 백업 상태를 분기 1회 확인.

### 4.5 Cloud Run API 배포·마이그레이션

`.github/workflows/deploy-api.yml`은 한 번의 수동 실행에서 `deploy_only` 또는 `migrate_only` 하나만 수행한다. 두 작업을 같은 run에서 연속 실행하지 말고, 변경의 호환성에 맞춰 운영자가 아래 순서로 각각 실행한다.

#### 파괴적 마이그레이션 (`DROP`, 컬럼·테이블 삭제)

1. **Neon 백업** — Restore History 보관 기간을 확인하고 수동 덤프를 생성한다.
2. Actions에서 `deploy_only`를 실행해 삭제 대상 스키마를 더 이상 읽지 않는 새 revision을 배포한다.
3. 새 서비스의 `/health/ready` 응답이 `ready`인지 확인한다.
4. 최신 ready revision에 트래픽 100%가 연결됐는지 workflow 로그와 Cloud Run Console에서 확인한다.
5. 별도 workflow run에서 `migrate_only`를 실행한다.
6. migration 완료 후 `/health/ready`, API 오류율, 최신 revision 트래픽을 재확인한다.

> `DROP` 적용 후에는 삭제된 스키마를 참조하는 구 revision으로 **rollback 불가**하다. 문제가 생기면 구 revision 롤백이 아니라 Neon 백업 복원과 호환 가능한 새 revision 배포로 복구한다.

#### additive 마이그레이션 (새 컬럼·테이블 추가)

1. 기존 revision과 호환되는 추가 변경인지 migration SQL을 검토한다.
2. 별도 workflow run에서 `migrate_only`를 먼저 실행한다.
3. migration 성공을 확인한 뒤 새 workflow run에서 `deploy_only`를 실행한다.
4. `/health/ready`와 최신 revision 트래픽을 확인한다.

additive 변경도 자동으로 두 작업을 묶지 않는다. 운영자가 각 run의 operation과 실행 순서를 명시적으로 선택해야 한다.

---

## 5. 보안 관리

### 5.1 환경변수 갱신

| 키 | 갱신 주기 | 갱신 방법 |
|----|----------|----------|
| `GEMINI_API_KEY` | API 키 변경 시 | `functions/.env` 수정 → `firebase deploy --only functions` |
| `GMAIL_USER` / `GMAIL_APP_PASSWORD` | 앱 비밀번호 만료·변경 시 | Google 계정 → 앱 비밀번호 재발급 → `functions/.env` 수정 → `firebase deploy --only functions` |
| `VITE_SENTRY_DSN` | 프로젝트 변경 시 | Sentry 대시보드 → `.env` 수정 → 빌드+배포 |
| `SENTRY_DSN_API` | Cloud Run API용 — 프로젝트 변경 시 | Sentry → `performance-management-api` 프로젝트 → Cloud Run 콘솔 → 서비스 → 새 버전 수정 및 배포 → 변수 및 보안 비밀 |

### 5.1-1 PII 암호화 키 회전

이용자 연락처·주소는 `PII_ENCRYPTION_KEY`로 AES-256-GCM 암호화된다
(`api/src/lib/pii.ts`). 키를 교체할 때 **서비스를 멈추지 않고** 진행하는 절차:

```bash
# 1) 새 키 생성
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"

# 2) Secret Manager에 두 값을 함께 올린다
#    PII_ENCRYPTION_KEY     = 새 키
#    PII_ENCRYPTION_KEY_OLD = 기존 키
#    → 이 상태에서 쓰기는 새 키, 읽기는 "새 키 실패 시 구키" 폴백으로 동작한다.
#      (구키 폴백이 없으면 회전 중 기존 데이터를 읽을 수 없어 선택지가 서비스 중단뿐이다)

# 3) 새 리비전 배포 후 /health/ready 확인

# 4) 기존 암호문을 새 키로 다시 저장 (먼저 dry-run으로 규모·실패 건수 확인)
cd api
DATABASE_URL=... PII_ENCRYPTION_KEY=<신키> PII_ENCRYPTION_KEY_OLD=<구키> \
  npx tsx scripts/reencrypt-pii.ts --dry-run
DATABASE_URL=... PII_ENCRYPTION_KEY=<신키> PII_ENCRYPTION_KEY_OLD=<구키> \
  npx tsx scripts/reencrypt-pii.ts

# 5) "건너뜀 0건"으로 완주했으면 PII_ENCRYPTION_KEY_OLD를 제거하고 재배포
```

**주의**
- 4단계에서 건너뛴 행이 있으면 구키를 제거하지 말 것 — 그 행은 이후 복호화 불가가 된다.
- 구키는 배치 완주 확인 후에만 폐기한다. 두 키 모두 분실하면 암호문 복구가 불가능하다.

### 5.1-2 GitHub Actions 인증 — JSON 키 → WIF(키 없음) 이중 모드

배포·미리보기·백업 워크플로(`deploy.yml`·`deploy-api.yml`·`preview.yml`·`pg-backup.yml`)는 **저장소 변수 `GCP_WIF_PROVIDER` 유무로 인증 방식을 고른다**(2026-09-25~).

| 상태 | 쓰는 자격증명 |
|---|---|
| `GCP_WIF_PROVIDER` 없음 (기본) | 기존 JSON 키 시크릿 — `GCP_SA_KEY`(api-deployer), `FIREBASE_SERVICE_ACCOUNT`(firebase-adminsdk) |
| `GCP_WIF_PROVIDER` 있음 | Workload Identity Federation — GitHub OIDC 토큰으로 서비스 계정을 가장. 오래 사는 키가 없다 |

**전환 절차** (IAM 을 바꾸는 작업이라 관리자가 직접 실행한다)

```bash
PROJECT_ID=performance-management-e52ed
PROJECT_NUMBER=909413375963
REPO=dreamworker0/performance-management

# 1) 풀과 GitHub OIDC 공급자 — 이 저장소의 토큰만 받는다
gcloud iam workload-identity-pools create github \
  --project="$PROJECT_ID" --location=global --display-name="GitHub Actions"
gcloud iam workload-identity-pools providers create-oidc github-actions \
  --project="$PROJECT_ID" --location=global --workload-identity-pool=github \
  --display-name="GitHub Actions OIDC" \
  --issuer-uri="https://token.actions.githubusercontent.com" \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref" \
  --attribute-condition="assertion.repository=='${REPO}'"

# 2) 두 서비스 계정을 이 저장소가 가장할 수 있게 한다
for SA in "api-deployer@${PROJECT_ID}.iam.gserviceaccount.com" \
          "firebase-adminsdk-fbsvc@${PROJECT_ID}.iam.gserviceaccount.com"; do
  gcloud iam service-accounts add-iam-policy-binding "$SA" --project="$PROJECT_ID" \
    --role=roles/iam.workloadIdentityUser \
    --member="principalSet://iam.googleapis.com/projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/github/attribute.repository/${REPO}"
done

# 3) 서비스 계정 변수 먼저, 전환 스위치(GCP_WIF_PROVIDER)는 마지막에
gh variable set GCP_DEPLOY_SA   --repo "$REPO" --body "api-deployer@${PROJECT_ID}.iam.gserviceaccount.com"
gh variable set GCP_FIREBASE_SA --repo "$REPO" --body "firebase-adminsdk-fbsvc@${PROJECT_ID}.iam.gserviceaccount.com"
gh variable set GCP_WIF_PROVIDER --repo "$REPO" \
  --body "projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/github/providers/github-actions"
```

**확인**: `gh workflow run pg-backup.yml` 한 번(가장 가벼운 GCS 업로드), 다음 master 배포에서 Deploy·Deploy API 가 초록인지, PR 하나에서 미리보기 채널이 뜨는지 본다.

**되돌리기**: `gh variable delete GCP_WIF_PROVIDER --repo "$REPO"` — 다음 런부터 JSON 키로 돌아간다(워크플로 수정 불필요).

**키 폐기** (WIF 로 1~2주 문제없이 돈 뒤): `GCP_SA_KEY`·`FIREBASE_SERVICE_ACCOUNT` 시크릿을 지우고, 두 서비스 계정의 사용자 관리 키를 `gcloud iam service-accounts keys delete` 로 폐기한다. 키를 지우기 전까지는 되돌리기가 가능하다.

### 5.2 Firebase 보안 규칙

```bash
# 현재 규칙 확인
cat firestore.rules
cat storage.rules

# 규칙만 배포
firebase deploy --only firestore:rules,storage
```

**핵심 원칙:**
- 슈퍼관리자: 모든 organizations 읽기/쓰기
- 기관관리자: 자기 기관 데이터만
- 직원: 자기 기관 읽기, 자기 기록만 쓰기
- 기관 간 데이터 완전 격리 (`organizationId` 기반)

---

## 6. 모니터링 도구

| 도구 | 대상 | URL |
|------|------|-----|
| Firebase Console | Firestore, Auth, Functions, Hosting | [console.firebase.google.com](https://console.firebase.google.com) |
| Sentry (프론트) | 프론트엔드 런타임 에러 | Sentry `performance-management` 프로젝트 |
| Sentry (API) | Cloud Run API 5xx 에러 | Sentry `performance-management-api` 프로젝트 |
| GitHub Actions | CI/CD 파이프라인 상태 | GitHub → Actions 탭 |
| Cloud Storage | 백업 데이터 | Firebase Console → Storage |

---

## 7. 유용한 명령어 모음

```bash
# 개발 서버 실행
npm run dev

# 전체 배포
fnm use 22 && npm run build && firebase deploy

# Functions만 배포
firebase deploy --only functions

# 보안 규칙만 배포
firebase deploy --only firestore:rules,storage

# Functions 로그 확인
firebase functions:log -n 50

# 보안 감사
npm run audit

# Functions 상태 점검
npm run health

# 단위 테스트
npm test

# E2E 테스트
npm run test:e2e
```
