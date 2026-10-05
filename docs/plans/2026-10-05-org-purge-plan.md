# 기관 영구 삭제가 실제로 파기하게 만드는 계획

작성: 2026-10-05. 결정 사항(§3)은 같은 날 전부 추천대로 정해졌다.

| 단계 | 상태 |
|---|---|
| 1단계 — 수동 영구 삭제가 실제로 파기 | 2026-10-05 구현 (`organizationPurgeService.ts`) |
| 2단계 — 30일 뒤 자동 파기 | 2026-10-05 구현·가동 (`retentionService.ts`, 스케줄러 `data-retention-daily` 매일 04:40). 첫 실제 실행에서 삭제 기관 7곳 파기, 실패 0 |
| 추가 — 반려 신청서 반려 후 90일 자동 파기 | 2026-10-05 (`retentionService.ts`, 같은 스케줄러) |
| 3단계 — 백업 보관 기한·처리방침 | 2026-10-05 완료 — 버킷 수명주기(`backups/firestore/` 90일) 적용, 처리방침 제4조·제7조와 FAQ에 실제 동작 기재 |

---

## 0. 왜 하는가

기관을 영구 삭제해도 데이터가 파기되지 않는다.

- `DELETE /api/organizations/:id/permanent`([routes/organizations.ts:235](../../api/src/routes/organizations.ts))는 슈퍼관리자 전용이다. 이 라우트가 부르는 `purgeOrganization`([organizationCrudService.ts:72](../../api/src/services/organizationCrudService.ts))은 세 가지만 한다.
  1. 소속 직원을 무소속으로 돌린다.
  2. `purgedAt` 표시를 찍는다.
  3. Firestore 미러 문서 하나를 지운다.
- 이용자(이름·생년월일·암호화된 연락처·주소), 실적, 상담 기록은 PostgreSQL에 **기한 없이** 남는다.
- 야간 배치의 30일 정리([dailyNightlyBatch.ts:11](../../functions/src/dailyNightlyBatch.ts))는 Firestore 기관 문서만 지운다. PostgreSQL에는 손대지 않는다.

이 상태는 개인정보 보호법 제21조(목적을 달성하면 지체 없이 파기)와 맞지 않는다. 처리방침과 FAQ에 있던 "완전히 파기된다" 문구는 커밋 `8cf278c`에서 먼저 뺐다. 이 계획을 실행한 뒤에 실제 동작에 맞는 문구를 다시 넣는다.

---

## 1. 무엇이 남아 있나 — 기관 데이터 지도

### 1.1 PostgreSQL

조직 FK는 전부 `RESTRICT`다. 그래서 부모를 지우기 전에 자식부터 지워야 한다.

| 모델 | 개인정보 | 파기 |
|---|---|---|
| PerformanceRecord (soft delete 포함) | 메모·추가값 | 삭제분까지 전부 지운다 (`deleteMany`는 soft delete 필터 대상이 아니다) |
| CounselingRecord | 상담 내용 | 지운다 |
| ProgramEnrollment | 메모 | 지운다 (organizationId는 있지만 기관 FK는 없다) |
| Client → ClientProfile·ClientStatusChange | 이름·생년월일·연락처·주소(암호화)·사유 | Client를 지우면 둘 다 CASCADE로 함께 지워진다 |
| Category, CategoryYearPolicy | 담당자 uid 배열 | 지운다 |
| PartnerOrganization, PartnerType | 담당자 이름·연락처 | 지운다 |
| AdminDistrict, IncomeBracket, Team | — | 지운다 |
| PerformanceChangeLog | 행위자 uid·IP | 지운다 |
| **Payment** | uid | **결정 D1** |
| **AuditLog** | 행위자 이름·이메일·IP | **결정 D3** |
| Feedback | 작성자 이름·이메일·내용 | 남긴다. 직원이 운영자에게 보낸 플랫폼 문의라 기관 데이터가 아니다. 기관 FK는 SET NULL |
| **Organization** (행 자체) | 신청자·대표자 이름, 연락처, 주소, 고유번호 | **결정 D4** |
| User | 이름·이메일·연락처·FCM 토큰 | 계정은 기관에 묶이지 않는 전역 계정이라 지우지 않는다. 지금처럼 소속만 푼다 (**결정 D2**) |

지우는 순서는 이렇다.

1. PerformanceRecord
2. CounselingRecord
3. ProgramEnrollment
4. Client (ClientProfile·ClientStatusChange가 CASCADE로 함께 지워진다)
5. Category
6. CategoryYearPolicy, PartnerOrganization, PartnerType, AdminDistrict, IncomeBracket
7. Team
8. PerformanceChangeLog
9. (D1·D3·D4에 따라) Payment, AuditLog, Organization

직원(User)을 참조하는 RESTRICT FK(`createdById`·`registeredById`·`CounselingRecord.userId`)는 1~3단계에서 그 행들이 먼저 사라지므로 문제가 되지 않는다.

### 1.2 PostgreSQL 밖

| 위치 | 내용 | 지금 |
|---|---|---|
| Firestore `organizations/{id}/preRegistered` | 가입하지 않은 사람의 이름·이메일 | **안 지워진다.** 상위 문서만 지우면 하위 컬렉션은 남는다 |
| Firestore `organizations/{id}/customHolidays`, `stats` | — | 안 지워진다 |
| Firestore `mealServiceLogs` (organizationId 필드) | 급식 운영일지 | 안 지워진다 |
| Firestore `notifications` (organizationId 필드) | 인앱 알림 | 안 지워진다 |
| Storage `organizations/{orgId}/` | 고유번호증 사본 | 승인 30일 뒤 지워진다 |
| Storage `mealServicePhotos/{orgId}/` | 급식 사진 | 안 지워진다 |

### 1.3 백업 — 원본을 지워도 여기 남는다

| 백업 | 보관 |
|---|---|
| PG 일일 덤프 (`pg-backup.yml`) | 최근 90개, 약 3개월 |
| Firestore 일일 내보내기 (`backupFirestore`) | **보관 기한이 없다.** `storage-lifecycle.json`에 규칙이 없어서 영원히 쌓인다 |
| Neon PITR | 요금제에 따라 6시간~30일 |

백업은 개별 기관만 골라 지울 수 없다. 그래서 "백업은 최대 N일 뒤 함께 삭제된다"로 기한을 정하고 처리방침에 적는 것이 일반적이다. 그러려면 Firestore 백업에 보관 기한이 있어야 한다(**결정 D6**).

---

## 2. 단계별 실행

### 1단계 — 수동 영구 삭제가 실제로 파기하게 (핵심)

1. **`organizationPurgeService.ts`** (신규)
   - §1.1 순서대로 PostgreSQL을 지운다. 표마다 `organizationId` 조건을 건다. 그래야 `orgIsolation.test.ts` 정적 검사를 그대로 통과한다.
   - **안전장치**: `status === 'deleted'`인 기관만 받는다. 삭제(유예) 단계를 건너뛰고 바로 영구 삭제하는 길을 막는다.
   - 한 트랜잭션으로 처리한다. 큰 기관은 수만 행이라 `BULK_TX_OPTIONS`처럼 넉넉한 타임아웃을 준다.
2. **Firestore·Storage 정리**: PostgreSQL 트랜잭션이 끝난 뒤 §1.2를 지운다. 이 부분은 PostgreSQL과 한 트랜잭션으로 묶을 수 없다. 그래서 **같은 기관에 다시 실행해도 안전하게(멱등)** 만든다. 중간에 실패하면 다시 누르면 남은 것만 지운다.
3. **감사 로그**: `ORGANIZATION_PURGE`를 새로 추가하고, 지운 표별 건수를 metadata에 남긴다(값은 남기지 않는다).
   - ⚠️ `auditLog.test.ts`의 "AuditAction은 8개뿐" assertion을 9개로 바꿔야 한다. 기존 테스트의 기대값을 바꾸는 일이라 실행할 때 따로 확인받는다(헌법 §2.4).
4. **화면**: 슈퍼관리자 영구 삭제 확인창에서 **기관 이름을 직접 입력**해야 실행되게 한다. 되돌릴 수 없는 작업이라서다. 지울 건수 미리보기도 함께 보여준다.
5. **테스트**
   - 단위 테스트(목): 순서, 기관 격리, `deleted`가 아닌 기관 거부, 재실행 멱등성.
   - **통합 테스트(실제 DB, CI에서 돎)**: 기관 두 곳에 모든 표를 채운다. 한 곳을 영구 삭제한 뒤 그 기관의 행이 0개이고 **다른 기관은 1행도 줄지 않았는지** 확인한다. 이것이 가장 중요한 안전 테스트다. 기존 `dbConstraints.integration.test.ts`의 정리 순서를 참고한다.
6. **배포**: enum 추가 마이그레이션이 들어가므로 `migrate_only` → `deploy_only` 순서다.

### 2단계 — 30일 뒤 자동 파기

처리방침에 "삭제 30일 뒤 파기"라고 적으려면 사람이 누르지 않아도 지켜져야 한다.

- 지금 야간 배치는 Functions에 있고 PostgreSQL에 닿지 않는다. 방법은 두 가지다.
  - **(가) Cloud Scheduler가 Cloud Run 내부 엔드포인트를 부른다.** OIDC 인증, 엔드포인트는 `POST /internal/organizations/purge-expired`. 추천한다.
  - **(나) 야간 배치(Functions)가 같은 엔드포인트를 부른다.**
- 어느 쪽이든 GCP IAM 설정(스케줄러 서비스 계정, `run.invoker`)이 필요하다. 이 설정은 사용자가 직접 해야 한다.
- 1단계 서비스를 그대로 재사용한다. 야간 배치의 Firestore 문서 삭제(`purgeOrgs`)는 이쪽으로 흡수한다.

### 3단계 — 백업 보관 기한과 처리방침

- `storage-lifecycle.json`에 `backups/firestore/` 보관 규칙을 추가한다(D6 기간).
- 처리방침 제4조·제7조에 실제 동작을 적는다. 예: "기관 삭제 후 30일 유예 기간이 지나면 해당 기관의 모든 데이터를 파기하며, 백업에 남은 정보는 최대 90일 이내에 함께 삭제됩니다." FAQ도 같이 고친다.
- 처리방침을 바꾸는 일이라 시행일과 공지 절차를 확인한다.

---

## 3. 결정이 필요한 것

| # | 질문 | 추천 | 이유 |
|---|---|---|---|
| D1 | 결제 기록(Payment)은? | **5년 보관 후 파기** | 세법상 거래 증빙 보관 의무(국세기본법)가 있다. 개인정보는 uid뿐이다 |
| D2 | 직원 계정은? | **지금처럼 소속만 푼다** | 계정은 전역이고 다른 기관에 다시 가입할 수 있다. 계정 삭제는 회원 탈퇴 절차의 일이다 |
| D3 | 그 기관의 감사 로그는? | **2년 보관 후 파기** | 접속기록 법정 최소 보관(민감정보 처리 시 2년)을 지키면서, 기관이 없어진 뒤까지 무기한 두지 않는다. 처리방침 문구도 함께 고친다 |
| D4 | 기관 행 자체는? | **이름·id만 남기고 개인정보 칸은 비운다** | 감사 로그와 결제 기록이 어느 기관 것이었는지 이어지고, 신청자·대표자 정보는 사라진다 |
| D5 | 자동 파기(2단계)를 할까? | **한다. 1단계 검증 후 진행** | "30일 뒤 파기"를 약속하려면 사람에 기대면 안 된다 |
| D6 | Firestore 백업 보관 기간은? | **90일** | PG 덤프(90개)와 맞춘다. 지금은 기한이 없어서 원본을 지워도 영원히 남는다 |

---

## 4. 위험과 대비

| 위험 | 대비 |
|---|---|
| 엉뚱한 기관을 지움 | `deleted` 상태인 기관만 허용, 이름 직접 입력, 통합 테스트로 다른 기관이 무사한지 확인 |
| 되돌릴 수 없음 | 파기 직전 상태는 PG 덤프에 90일 남는다. 실수했을 때 복구할 길은 이것뿐이라는 점을 확인창에 적는다 |
| 큰 기관에서 트랜잭션이 길어짐 | 타임아웃을 넉넉히 주고, 운영 데이터 기준으로 행 수를 미리 측정한다 |
| PostgreSQL은 지웠는데 Firestore 정리가 실패함 | 멱등 재실행, 실패한 단계를 감사 로그 metadata에 남긴다 |
| 배포 사슬 막힘 | 착수 전에 작은 커밋으로 CI → Deploy → Deploy API가 끝까지 초록인지 본다(CLAUDE.md). 2026-10-05에 세 번 연속 초록으로 확인했다 |

---

## 5. 2단계 켜는 법 — GCP 설정 (사람이 직접)

서버 코드는 배포돼 있어도 **아래 설정 전까지 엔드포인트가 503으로 닫혀 있다**(fail-closed).
서비스 계정·스케줄러 생성은 보안 설정이라 사람이 직접 실행한다.

동작 요약: Cloud Scheduler가 매일 04:40(KST)에 `POST /api/internal/retention/run`을 부른다. 이 요청에는 전용 서비스 계정이 서명한 OIDC 토큰이 실린다. 서버는 토큰의 audience와 서명한 계정을 확인한다([schedulerAuth.ts](../../api/src/middleware/schedulerAuth.ts)). **본문에 `{"dryRun": false}`가 없으면 시험 실행**이라 아무것도 지우지 않는다.

```bash
# 1) 스케줄러 전용 서비스 계정
gcloud iam service-accounts create retention-scheduler --project performance-management-e52ed --display-name "보관 기한 정리 스케줄러"

# 2) Cloud Run에 검증 기준 등록 (비민감 값, 새 리비전이 생긴다 — 이후 자동 배포도 --update-env-vars라 유지된다)
gcloud run services update performance-management-api --region asia-northeast3 --project performance-management-e52ed --update-env-vars "RETENTION_JOB_SA_EMAIL=retention-scheduler@performance-management-e52ed.iam.gserviceaccount.com,RETENTION_JOB_AUDIENCE=https://performance-management-api-909413375963.asia-northeast3.run.app"

# 3) 스케줄러 잡 — 처음에는 시험 실행으로 만든다
gcloud scheduler jobs create http data-retention-daily --project performance-management-e52ed --location asia-northeast3 --schedule "40 4 * * *" --time-zone "Asia/Seoul" --uri "https://performance-management-api-909413375963.asia-northeast3.run.app/api/internal/retention/run" --http-method POST --headers "Content-Type=application/json" --message-body "{\"dryRun\":true}" --oidc-service-account-email retention-scheduler@performance-management-e52ed.iam.gserviceaccount.com --oidc-token-audience "https://performance-management-api-909413375963.asia-northeast3.run.app" --attempt-deadline 600s

# 4) 바로 한 번 돌려 보고, 무엇이 대상인지 로그로 확인한다
gcloud scheduler jobs run data-retention-daily --project performance-management-e52ed --location asia-northeast3
gcloud run services logs read performance-management-api --region asia-northeast3 --project performance-management-e52ed --limit 50 | grep retention

# 5) 대상이 맞으면 실제 실행으로 바꾼다
gcloud scheduler jobs update http data-retention-daily --project performance-management-e52ed --location asia-northeast3 --message-body "{\"dryRun\":false}"
```

- 4)의 로그에 `보관 기한 정리 완료`와 `dryRun: true`, 대상 기관 id(`organizationIds`)가 보이면 정상이다. 401/403이면 2)의 값과 3)의 서비스 계정·audience가 같은지 본다. 503이면 2)가 아직 반영되지 않은 것이다.
- 3)을 실행하는 계정에는 그 서비스 계정에 대한 `iam.serviceAccounts.actAs` 권한이 있어야 한다(프로젝트 소유자는 이미 있다).
- 파기는 기관마다 감사 로그 `ORGANIZATION_PURGE`(행위자 `system:retention`)로 남는다.
- 알려진 한계: 자동 파기 중 Firestore·Storage 정리가 일부 실패한 기관은 다음 날 다시 시도하지 않는다(이미 `purgedAt`이 찍힌다). 감사 로그 metadata의 `externalFailures`를 보고 슈퍼관리자 화면에서 영구 삭제를 다시 실행한다.
