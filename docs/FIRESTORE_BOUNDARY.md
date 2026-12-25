# Firestore 경계 결정표

> 신규 도메인은 PostgreSQL (Cloud Run + Prisma)로 이관되었지만, 일부 영역은 의도적으로 Firestore에 남는다.
> 이 문서는 "어떤 데이터를 어디에 둘 것인가"의 단일 출처(SoT)다.
>
> **갱신일**: 2026-07-06 (users/organizations 쓰기 경로 단일화 반영)

---

## 1. 경계 원칙

| 저장소 | 적합한 데이터 |
|---|---|
| **PostgreSQL** (Prisma) | 트랜잭션·관계형 무결성·집계 쿼리가 필요한 신규 도메인 — 실적·이용자·사업·단체·상담 |
| **Firestore** | 외부 시스템(Firebase Auth/FCM/Hosting Functions)과의 결합도가 높거나, 문서형·이벤트성·캐시성인 데이터 |

**판단 기준 (의문이 들 때)**:
1. SQL JOIN이 필요한가? → PostgreSQL
2. Firestore 트리거(Cloud Functions)가 이미 붙어 있는가? → Firestore 유지
3. Firebase Auth/FCM과 1:1로 묶이는가? → Firestore
4. 단순 캐시·로그성인가? → Firestore (다만 비용 모니터링 필요)

---

## 2. 현재 Firestore에 남아 있는 도메인 (Canonical)

| 도메인 | Firestore 컬렉션 | 캡슐화 모듈 | 결정 이유 |
|---|---|---|---|
| ~~기관 신청·승인 워크플로~~ | `organizations/*` | (모듈 삭제됨) | **PG 이관 완료 (2026-07-06)** — 정본은 PostgreSQL `Organization`(status·초대코드·신청 메타 포함). Firestore 문서는 **API가 유지하는 서버 미러**로 잔존 — `notifyNewApplication`·알림톡·배치 스케줄러가 읽는 호환층. 클라이언트 접근은 rules로 전면 차단. §7-2 참고. |
| ~~사용자 ↔ Auth 매핑~~ | ~~`users/*`~~ | (모듈 삭제됨) | **컬렉션 제거 완료 (2026-07-06)** — 정본은 PostgreSQL `User` 단독. 가입=`POST /api/users/join`, 클레임은 API가 쓰기 시점에 직접 설정(`setCustomClaims` 트리거 폐기), fcmToken도 PG로 이관. rules는 users 경로 전면 deny. §7 참고. |
| ~~피드백~~ | ~~`feedbacks/*`~~ | (모듈 삭제됨) | **PG 이관 완료** — 정본은 PostgreSQL `Feedback`. 조회·작성은 `/api/feedbacks`([src/lib/api/feedback.ts](../src/lib/api/feedback.ts)). 이관 후에도 rules에 `allow create: if isSignedIn()`이 남아 있어 아무도 읽지 않는 문서를 계속 쓸 수 있었다 — 2026-08-22 전면 차단. |
| ~~급식 운영일지~~ | `mealServiceLogs/*` | (모듈 삭제됨) | **PG 이관 완료 (2026-10-15, Firestore 종결 A1)** — 정본은 PostgreSQL `MealServiceLog`. 조회·작성·수정·삭제는 `/api/meal-service-logs`([src/lib/api/mealServiceLogs.ts](../src/lib/api/mealServiceLogs.ts)). 작성자·사업명은 서버가 정하고, 목록은 본인 일지만 준다. 사진은 Storage `mealServicePhotos/{기관}/` 그대로. rules는 전면 차단. 기존 문서는 [api/scripts/archive/migrate-meal-service-logs.ts](../api/scripts/archive/migrate-meal-service-logs.ts)로 옮긴다. |
| ~~인앱 알림~~ | `notifications/*` | (모듈 삭제됨) | **PG 이관 완료 (2026-10-16, Firestore 종결 A4)** — 정본은 PostgreSQL `InAppNotification`(`in_app_notifications`). 만드는 쪽은 서버뿐(관리자 공지·피드백 답변, [api/src/lib/notification.ts](../api/src/lib/notification.ts)), 본인 조회·읽음·삭제는 `/api/notifications`([src/lib/api/notifications.ts](../src/lib/api/notifications.ts)). 실시간 구독(onSnapshot)은 화면이 보일 때 5분 폴링으로 바꿨다. rules는 전면 차단. 운영 문서 0건이라 백필 없음. FCM 토큰은 2026-07-06에 이미 PG `users.fcmToken`. |
| ~~공휴일 캐시~~ | `system/holidays`, `organizations/{id}/customHolidays/*` | (모듈 삭제됨) | **PG 이관 완료 (2026-10-16, Firestore 종결 A3)** — 전국 공휴일은 PG `holidays`(전역 캐시)를 `/api/holidays`가 요청 때 7일마다 공공데이터에서 새로 받는다(스케줄러 `syncHolidaysScheduled` 폐기). 기관 휴일은 PG `custom_holidays`, `/api/holidays/custom`([src/lib/api/holidays.ts](../src/lib/api/holidays.ts)). rules는 전면 차단. 기관 휴일은 [api/scripts/archive/migrate-custom-holidays.ts](../api/scripts/archive/migrate-custom-holidays.ts)로 옮긴다. |
| ~~슈퍼관리자 대시보드 캐시~~ | ~~`system/dashboardStats*` 등~~ | (모듈 삭제됨) | **PG 이관 완료** — 크로스-기관 집계는 `/api/platform-stats`([src/lib/api/platformStats.ts](../src/lib/api/platformStats.ts), 서버 [api/src/routes/platformStats.ts](../api/src/routes/platformStats.ts))가 실시간으로 계산한다. Firestore 캐시 문서·집계 스케줄 함수 모두 폐기. |
| ~~기관 좌표 (지도)~~ | ~~`organizations/{id}.{lat,lng}`~~ | (모듈 삭제됨) | **PG 이관 완료** — 좌표는 PG `Organization.lat/lng`이 정본이고 갱신은 [src/lib/api/organizations.ts](../src/lib/api/organizations.ts)의 `updateOrgCoordinates()`가 한다. `src/lib/firestore/organizations.ts`는 삭제됐다. (2026-09-12 W6 확인) |
| ~~사전 등록 직원 명단~~ | `organizations/{orgId}/preRegistered/*` | (모듈 삭제됨) | **PG 이관 완료 (2026-10-14, Firestore 종결 A2)** — 정본은 PostgreSQL `PreRegisteredEmployee`. 조회·추가·삭제는 `/api/users/pre-registered`([src/lib/api/users.ts](../src/lib/api/users.ts)), 직원 CSV 일괄 등록과 가입 승계도 PG만 본다([api/src/services/preRegisteredService.ts](../api/src/services/preRegisteredService.ts)). rules는 전면 차단. 기존 문서는 [api/scripts/archive/migrate-pre-registered.ts](../api/scripts/archive/migrate-pre-registered.ts)로 옮겼고, 남은 문서는 정리 대상이다. |

---

## 3. 컴포넌트·훅의 Firestore 직접 호출 (해소 완료 — 2026-06-12)

과거 위반 6건은 모두 `src/lib/firestore/` 모듈로 캡슐화됐다. 현재 `src/components/`·`src/hooks/`에서 `firebase/firestore` 런타임 import는 0건.

| 과거 위반 파일 | 캡슐화 종착지 |
|---|---|
| useEmployeeManager.ts (preRegistered CRUD) | ~~`src/lib/firestore/preRegistered.ts`~~ → 그 모듈도 이후 삭제(PG 이관, 2026-10-14). 지금은 `src/lib/api/users.ts` |
| loadNotificationStats.ts, useServiceDashboard.ts | ~~`src/lib/firestore/notifications.ts`, `superAdmin.ts`~~ → 둘 다 이후 삭제. 인앱 알림은 `src/lib/api/notifications.ts`(PG 이관, 2026-10-16) |
| OrgApplicationList.tsx (users 쿼리) | ~~`src/lib/firestore/users.ts`~~ → 그 모듈도 이후 삭제(users 컬렉션 제거, §7-1) |
| OrgMapView.tsx, DashboardOrgTable.tsx (좌표 updateDoc) | ~~`src/lib/firestore/organizations.ts`~~ → 그 모듈도 이후 삭제. 지금은 `src/lib/api/organizations.ts`의 `updateOrgCoordinates()` |

2026-09-12 재확인: `src/lib/firestore/`에 남은 모듈은 **4개**다 — `holidays.ts`·`mealServiceLogs.ts`·`notifications.ts`·`preRegistered.ts`(+ `cache.ts`·`index.ts`). (2026-10-14 `preRegistered.ts`, 2026-10-15 `mealServiceLogs.ts`, 2026-10-16 `holidays.ts`·`notifications.ts` 삭제로 **0개**) 프론트 전체에서 하나뿐이던 `onSnapshot`(인앱 알림)도 폴링으로 바뀌었다. **2026-10-16 A5로 디렉토리째 지웠다** — `src/lib/firestore/`(빈 `index.ts`·안 쓰던 `cache.ts`)와 `lib/firebase.ts`의 Firestore 초기화까지 걷어냈다.

새 코드가 이 규칙을 어기지 않는지는 ESLint GUARD-4가 `src/` 전체(테스트 제외)에서 막는다. 손으로 볼 때: `grep -rln "firebase/firestore" src/ --include=*.ts --include=*.tsx`

---

## 4. 도메인 모듈 밖의 Firestore Import — 모두 걷어냄 (2026-10-16 A5)

아래 셋과 `lib/firebase.ts`의 초기화가 프론트에 남은 마지막 Firestore import였다. **2026-10-16 A5로 전부 지웠다** — `schemas/index.ts`(컨버터)·`schemas/timestamp.ts`는 쓰는 곳이 없어 `schemas/user.ts`·`organization.ts`와 함께 삭제, `types/common.ts`는 같은 이름의 구조 타입으로 바꿨다. 남은 프론트 `firebase/*`는 Auth·Storage·Messaging·Functions·App Check·Analytics다.

| 파일 | 무엇을 |
|---|---|
| ~~`src/schemas/index.ts`~~ (삭제) | `import type` — `QueryDocumentSnapshot`·`DocumentData`·`FirestoreDataConverter`. 런타임 0 |
| [src/types/common.ts](../src/types/common.ts) | `Timestamp`·`FieldValue`를 타입으로만 쓰지만 `import type`이 아니다 |
| ~~`src/schemas/timestamp.ts`~~ (삭제) | **값이다** — `val instanceof Timestamp`. `z.custom`이 Timestamp 프로토타입을 보존하도록 쓰는 검사다 |

[src/lib/firebase.ts](../src/lib/firebase.ts)의 Firestore 초기화(영속 캐시·에뮬레이터 연결·IndexedDB 에러 억제·캐시 꼬임 자동 복구 약 180줄)도 지웠다. 대신 예전 SDK가 기기에 남긴 영속 캐시(IndexedDB `firestore/[DEFAULT]/<프로젝트>/main`, 최대 25MB)를 유휴 시점에 지운다.

---

## 5. 마이그레이션 후보 (장기)

다음 도메인은 **현재 Firestore에 있지만 PostgreSQL로 이관 검토 대상**이다. 즉시 옮기지 않는다. 결정 시점은 운영 트래픽·트리거 의존도를 보고 판단.

| 도메인 | 옮길 때 따라오는 작업 |
|---|---|
| ~~`users` 미러의 완전 제거~~ | **완료 (2026-07-06)** — 가입·복원·공지·슈퍼관리자 관리를 Cloud Run으로 이관, `setCustomClaims` 등 트리거 8종 폐기, 클레임은 API가 직접 설정. rules의 `token.role`/`token.orgId` 의존은 유지(클레임 자체는 계속 사용). 상세: [plans/2026-07-06-users-mirror-removal-and-org-workflow-pg.md](plans/2026-07-06-users-mirror-removal-and-org-workflow-pg.md) |
| ~~`organizations` 신청 워크플로 PG 이관~~ | **완료 (2026-07-06)** — 신청·승인·거절·삭제·초대코드가 PG 정본 + REST 단일 창구. FS 문서는 서버 미러로 잔존(§7-2). 남은 후속: 배치 스케줄러의 PG 이관 후 미러 완전 제거 |
| ~~`notifications` 발송 이력 → PostgreSQL~~ | **완료 (2026-10-16, A4)** — FCM 토큰은 2026-07-06 PG `users.fcmToken`, 인앱 알림은 PG `in_app_notifications`. |
| organizations FS 미러 완전 제거 | 배치 3종(dailyNightlyBatch·알림톡·Discord)과 `sendManualApprovalAlimtalk`·`notifyNewApplication`을 Cloud Run 스케줄/사이드이펙트로 이관해야 미러를 끊을 수 있다 (Cloud Scheduler + 알림톡/EmailJS/Discord 시크릿 이전 수반) |

이 마이그레이션들은 단독 PR로 진행하고, 진행 전 이 문서를 반드시 갱신한다.

### 종결 계획 (2026-09-12)

남은 4개 도메인을 실제로 끊는 데 무엇이 드는지 전수 조사했다 —
**[plans/2026-09-12-firestore-exit-plan.md](plans/2026-09-12-firestore-exit-plan.md)**.
도메인별 읽는 곳·쓰는 곳·PG 모델 초안·따라오는 작업, 10 웨이브 실행 순서, 배포 종류 표가 거기 있다.

**결과 (2026-10-16 A5 실측)**: `firebase-db` 청크는 Storage만 남아 raw 21.8 KB / gzip 7.9 KB가 됐고(전 gzip 약 153 KB), JS 총량은 3080 → 2595 KB(−16%). 계획서가 걱정했던 **초기 페이로드 악화는 일어나지 않았다** — 144.6 → 144.5 KB / 180 KB, `firebase-db`는 여전히 `modulepreload`에 없다. 예산은 바꾸지 않았다.

---

## 7. users/organizations 쓰기 경로 단일화 (2026-07-06)

이중 저장 자체는 유지하되(트리거·워크플로 의존), **쓰기 창구를 서버로 일원화**했다.
클라이언트가 두 저장소를 각각 조작하는 경로는 모두 제거됐다.
상세: [docs/plans/2026-07-06-data-boundary-unify.md](plans/2026-07-06-data-boundary-unify.md)

| 흐름 | 단일 창구 | 서버가 하는 일 |
|---|---|---|
| 가입 등록 | `POST /api/users` | body의 role·orgId를 신뢰하지 않고 **Firestore 가입 문서(rules상 서버만 기록 가능)를 정본으로 읽어** PG에 반영. 재가입 시 소속·팀·역할 갱신 + 이전 차단 해제(같은 기관 재시도는 status 유지) |
| 기관 탈퇴 (본인) | `PATCH /api/users/leave-org` | PG 소속 초기화 + Firestore 미러 문서 삭제(→ Claims 초기화 트리거, 재가입 허용) |
| 직원 제거 (슈퍼관리자) | `PATCH /api/users/:id/remove-from-org` | 위와 동일 (과거 Firestore만 지워 API 접근이 살아 있던 문제 해결) |
| 역할 변경 | `PATCH /api/users/:id/role` | PG 갱신 + Claims + Firestore 미러 (기존 패턴) |
| 기관 정보 수정 (관리자) | `PATCH /api/organizations/me` | PG 사본 갱신 + Firestore 원본 미러 (name·address·phone + FS 전용 필드) |
| 기관 정보 수정 (슈퍼관리자) | `PATCH /api/organizations/:id` | 위와 동일. PG에 사본 없는 기관(가입자 0)은 Firestore만 갱신 |

**읽기 정본**: 사용자·멤버 목록·멤버 수 = PostgreSQL(API). 기관 신청·승인 목록·초대 코드 = Firestore.

### §7-1. users 미러 완전 제거 (2026-07-06, 2차)

이중 저장 자체를 종료했다. Firestore `users` 컬렉션은 더 이상 읽고 쓰지 않으며 rules로 전면 차단.

| 이관된 흐름 | 새 창구 |
|---|---|
| 초대 코드 가입 (Functions `joinOrganization`) | `POST /api/users/join` — 기관 검증(FS)·역할 결정(PG)·PG 등록·클레임 설정·사전 등록 승계(2026-10-14부터 PG)·첫직원 스탬프를 서버 1회 처리 |
| 클레임 동기화 (`setCustomClaims` 트리거) | 폐기 — join·역할변경·탈퇴·제거·복원·슈퍼관리자 승격/강등 시 API가 직접 설정 |
| 계정 복원 (Functions `restoreUser`) | `POST /api/users/restore` |
| 기관 공지 (Functions `sendAdminNotice`) | `POST /api/notifications/admin-notice` (PG 멤버 fan-out, 원본·읽음 기록은 `org_notices`·`org_notice_recipients`) |
| 슈퍼관리자 관리 (프론트 FS 쿼리) | `/api/super-admins` (GET/POST/DELETE) |
| FCM 토큰 (`users/{uid}.fcmToken`) | PG `users.fcmToken` + `PATCH /api/users/me/fcm-token` |
| 배치 3종의 "직원 존재" users 쿼리 | 기관 문서 `firstEmployeeRegisteredAt` 필드로 판별 |
| 폐기된 Functions | setCustomClaims, joinOrganization, trackFirstEmployee, notifyRoleChange, onUserDelete, restoreUser, disableUser, sendAdminNotice (+sendNotification 헬퍼) |

알려진 한계: Firebase 콘솔에서 Auth 계정을 직접 삭제하면 PG 행이 잔존한다(onUserDelete 폐기).
표준 삭제 경로는 `DELETE /api/users/:id`. 데이터 정리는 `scripts/archive/migrateUsersMirrorRemoval.ts`.

### §7-2. organizations 신청 워크플로 PG 이관 (2026-07-06, 3차)

정본 = PG `Organization`(status·inviteCode·신청 메타·좌표 등 전체 워크플로 필드).
**Firestore 문서는 API가 유지하는 서버 미러** — `notifyNewApplication`(신청·승인·거절 알림
트리거), `sendManualApprovalAlimtalk`, 배치 스케줄러가 읽는 호환층이며 클라이언트
접근은 rules로 전면 차단(서브컬렉션 customHolidays·preRegistered도 2026-10-14·16 PG 이관으로 전면 차단).

| 이관된 흐름 | 새 창구 |
|---|---|
| 기관 신청 (Functions `submitOrgApplication`) | `POST /api/organizations/applications` — 중복 검사·서류 Storage 업로드(서버)·PG 생성·미러 생성(→관리자 알림 트리거 발화) |
| 신청 목록/내 신청 상태 | `GET /api/organizations/applications?status=` · `/applications/mine` |
| 승인/거절/대기 복귀 | `PATCH /:id/approve`(초대코드 유일 발급)·`/reject`·`/restore-application` |
| AI 자동심사 (Functions `autoVerifyDocument`) | **폐기 — 전건 수동 심사로 전환.** 심사 보조는 슈퍼관리자 화면의 AI 재분석(`ocrDocument` onCall 유지) + `PATCH /:id/ai-verify` 결과 저장 |
| 기관 삭제/복구/영구삭제 | `DELETE /:id`(soft) · `POST /:id/restore` · `DELETE /:id/permanent`(멤버 소속 해제+클레임 초기화 포함, PG 행은 `purgedAt`으로 목록 제외) |
| 초대 코드 재발급·좌표 | `POST /:id/invite-code` · `PATCH /:id/coordinates` |
| 초대 코드 가입 검증 (join) | PG `inviteCode` unique 컬럼 조회 |
| 삭제 기관 멤버 접근 차단 | authenticate가 기관 status=deleted면 무소속 취급 (구 FS의 users 문서 삭제 대응) |

데이터 백필: `scripts/archive/migrateOrgWorkflowToPg.ts` (FS 전 상태 → PG, 배포 게이트에서 실행).
storage.rules: 신청자 fallback(`firestore.get(applicantUid)`) 제거 — 서류 쓰기는 서버 전용.

---

## 6. 새 기능 추가 시 결정 흐름

```
┌─────────────────────────────────┐
│ 새 도메인이 필요해졌다           │
└─────────────────────────────────┘
              │
              ▼
   SQL JOIN/집계가 필요한가?
              │
       ┌──────┴──────┐
       │             │
      YES           NO
       │             │
       ▼             ▼
  PostgreSQL    Firebase Auth/
  (Prisma)      FCM/Functions
                트리거와 강결합?
                      │
                ┌─────┴─────┐
               YES         NO
                │           │
                ▼           ▼
            Firestore   PostgreSQL
                        (기본값)
```

규칙으로 강제할 항목:
- 프론트(`src/`)에서 `firebase/firestore` import 금지 — ESLint GUARD-4 (2026-10-16 A5).
- 신규 도메인 라우트는 `api/src/routes/`에 추가하고 `routes/index.ts`에 등록.
