# Firestore 종결 계획 — 남은 것, 드는 것, 순서

작성 2026-09-12 (3차 라운드 W6). **읽기 전용 조사다. 코드 변경 없음.**
실행은 별도 라운드에서 한다.

---

## 0. 먼저 알아야 할 것 — 번들은 기대만큼 줄지 않는다

이 조사의 출발점은 "`firebase-db` 청크 528KB가 번들 1위인데 신규 도메인은 그걸 전혀 안 쓴다"였다.
**측정해 보니 전제 두 개가 틀렸다.**

### 전제 ①이 틀렸다 — 그 청크는 Firestore만이 아니다

[vite.config.js:77](../../vite.config.js) 의 `manualChunks` 는 **firestore와 storage를 한 청크에 묶는다.**

```js
if (id.includes('/firebase/firestore') || id.includes('/firebase/storage') || ...) return 'firebase-db';
```

`firebase/storage` 는 Firestore 이관과 **무관하게 남는다** — 피드백 사진 업로드
([FeedbackForm.tsx:6](../../src/components/common/FeedbackForm.tsx)) 와 급식 일지 사진 업로드
([useNutritionistDailyLog.ts:3](../../src/components/employee/hooks/useNutritionistDailyLog.ts)) 가 쓴다.

실측 — 청크를 갈라 빌드했다:

| 갈라낸 청크 | raw | gzip |
|---|---|---|
| firestore 단독 | 518,140 B (506.0 KB) | 149,813 B (146.3 KB) |
| storage 단독 | 50,658 B (49.5 KB) | 16,713 B (16.3 KB) |
| (참고) 현재 합쳐진 `firebase-db` | 540,044 B (527.4 KB) | 157,098 B (153.4 KB) |

→ **Firestore 이관으로 없어지는 것은 raw 506 KB / gzip 146 KB**다. 528 KB가 통째로 사라지지 않는다.

### 전제 ②가 틀렸다 — 초기 페이로드는 오히려 나빠진다

`firebase-db` 는 **index.html의 `modulepreload` 목록에 없다.** 초기 페이로드 하드 게이트
(`scripts/check-bundle-size.ts`, gzip 180 KB)가 세는 5개 파일에 들어 있지 않다.
오늘 `firebase/storage` 가 임계 경로 밖에 있는 이유는 **Firestore 청크에 얹혀 있기 때문**이다.
Firestore를 들어내면 그 은신처가 사라진다.

청크 배치를 네 가지로 바꿔 가며 빌드한 실측 — **어느 배치도 168.6 KB로 돌아오지 않았다**:

| 빌드 | 초기 페이로드 gzip | 예산 여유 | firebase-auth | storage 청크 |
|---|---|---|---|---|
| **현재 기준선** (firestore+storage 한 청크) | **168.6 KB** | 11.4 KB | 37.8 KB | (preload 안 됨) |
| storage를 전용 청크로 분리 | 176.4 KB | 3.6 KB | 29.2 KB | 16.3 KB (**preload 됨**) |
| storage를 `firebase-auth` 청크에 합침 | 175.7 KB | 4.3 KB | 44.8 KB | — |
| 위 + `lib/firebase.ts` 의 정적 import 제거 | 175.4 KB | 4.6 KB | 44.6 KB | — |
| 위 + 호출부 2곳까지 `await import()` 로 변경 | 176.5 KB | 3.5 KB | 29.2 KB | 16.3 KB (**여전히 preload 됨**) |

원인: storage가 전용 청크를 갖는 순간 rolldown이 공유 `@firebase/*` 코어(util·component 등,
gzip 약 8.6 KB)를 그 청크로 옮긴다. 공유 코어는 Auth를 통해 엔트리에서 정적으로 닿으므로
그 청크 전체가 `modulepreload` 대상이 된다. **호출부를 전부 동적 import로 바꿔도 달라지지 않았다** —
import 위치 문제가 아니라 공유 코어가 어느 청크에 배정되느냐의 문제다.

### 그래서 진짜 이득은 무엇인가

| 지표 | 지금 | 이관 후 | 성격 |
|---|---|---|---|
| 총 JS | 2,965.8 KB | 약 2,460 KB (−17%) | 실측 기반 추정 |
| 로그인 사용자가 실제로 받는 양 | +153.4 KB gzip | 0 | **여기가 진짜 이득** |
| 초기 페이로드(하드 게이트) | 168.6 KB / 180 KB | **175~177 KB / 180 KB** | **악화** |

`firebase-db` 는 preload 목록엔 없지만 `App`·`AdminLayout`·`EmployeeLayout`·`SuperAdminLayout`
청크가 전부 import한다 — **로그인한 사용자는 사실상 매 세션 받는다.** 세션당 gzip 146 KB를
없애는 것이 이 작업의 값이고, 그 대신 초기 페이로드 여유가 11.4 KB → 3.5 KB로 줄어든다.

> **착수 전에 정할 것.** 초기 페이로드 예산 180 KB를 그대로 두면 이관 직후 여유가 2% 남짓이 된다.
> 예산을 올릴지(근거: 총량은 17% 줄었다), 아니면 `firebase/storage` 를 Firestore와 무관하게
> 먼저 임계 경로에서 빼는 방법을 따로 찾을지 정해야 한다. 후자는 이번 조사에서 **실패했다**
> (위 표 3~5행). 추천은 **예산 조정**이다 — 사용자가 받는 총량이 줄었는데 게이트가 막는다면
> 게이트가 재는 대상이 잘못된 것이다.

---

## 1. 프론트에 남은 Firestore 접점 — 전수

> **진행 (2026-10-16)**: A5 구현 — 아래 표의 파일을 전부 지우거나 바꿨다. `lib/firebase.ts`의 Firestore 초기화 삭제(옛 IndexedDB 캐시는 유휴 시점에 지운다), `src/lib/firestore/` 디렉토리 삭제(빈 `index.ts`·안 쓰던 `cache.ts`), `schemas/index·user·organization·timestamp.ts` 삭제(쓰는 곳 없음), `types/common.ts`는 구조 타입으로. ESLint GUARD-4를 `src/` 전체로 넓혔다. **실측: `firebase-db` gzip 약 153 → 7.9 KB, JS 총량 3080 → 2595 KB, 초기 페이로드 144.6 → 144.5 KB(악화 없음, 예산 그대로).** §0의 "175~177 KB로 나빠진다"는 일어나지 않았다 — 이후 청크 구성이 바뀐 것으로 보인다.

`grep -rn "from 'firebase/firestore'" src/` 기준. 테스트 제외.

| 파일 | 성격 | 이관 후 |
|---|---|---|
| [src/lib/firebase.ts:4](../../src/lib/firebase.ts) | SDK 초기화 · 영속 캐시 · 에뮬레이터 연결 · IndexedDB 에러 억제(약 90줄) | **전부 삭제** |
| [src/lib/firestore/holidays.ts](../../src/lib/firestore/holidays.ts) | export 4 | 삭제 |
| [src/lib/firestore/mealServiceLogs.ts](../../src/lib/firestore/mealServiceLogs.ts) | export 5 | 삭제 |
| [src/lib/firestore/notifications.ts](../../src/lib/firestore/notifications.ts) | export 4 | 삭제 |
| [src/lib/firestore/preRegistered.ts](../../src/lib/firestore/preRegistered.ts) | export 3 | 삭제 |
| [src/schemas/timestamp.ts:2](../../src/schemas/timestamp.ts) | **값 import** — `val instanceof Timestamp` | 삭제 |
| [src/types/common.ts:4](../../src/types/common.ts) | 타입 별칭용 (`import type` 이 아니다) | 삭제 |
| [src/schemas/index.ts:2](../../src/schemas/index.ts) | `import type` — 런타임 0 | 삭제 |

**소비처는 6개 파일뿐**이다:
`components/admin/EmployeeListItem.tsx`(타입만) · `components/common/NotificationBell.tsx` ·
`components/employee/NutritionistLogListPage.tsx` · `components/employee/hooks/useNutritionistDailyLog.ts` ·
`hooks/useEmployeeManager.ts` · `hooks/useSettings.ts`.

**실시간 구독은 딱 하나다** — [notifications.ts:54](../../src/lib/firestore/notifications.ts) 의
`onSnapshot`. 프론트 전체에서 이것 하나뿐이다. 이관의 가장 어려운 지점이 여기다(§2-2).

### 계획 문서(W6 표)가 틀린 곳 세 군데

이 조사로 확인한 것. [FIRESTORE_BOUNDARY.md](../FIRESTORE_BOUNDARY.md) §2·§3·§4도 같이 낡았다.

| 계획/문서의 서술 | 실제 |
|---|---|
| 사전 등록 직원 = "(훅 직접)" | `src/lib/firestore/preRegistered.ts` 로 이미 캡슐화됐다 |
| 기관 미러 = "(컴포넌트 직접)" · BOUNDARY §2 "기관 좌표 — 컴포넌트에서 직접 업데이트" | **프론트 접점 0**. 좌표 갱신은 [OrgMapView.tsx:8](../../src/components/superAdmin/OrgMapView.tsx) 이 `lib/api/organizations` 의 `updateOrgCoordinates` 를 쓴다. `lib/firestore/organizations.ts`·`users.ts`·`superAdmin.ts` 는 삭제되고 없다 |
| BOUNDARY §4 "이 두 파일은 타입만 참조한다. 런타임 부담 없음" | `src/schemas/timestamp.ts` 는 `instanceof Timestamp` 로 **값**을 쓴다. §4는 그 파일을 아예 적지 않았다 |

**따라서 도메인은 5개가 아니라 4개 + 1개다.** 기관 서버 미러는 프론트가 읽지 않으므로
**번들과 무관하다** — 별도 트랙으로 다뤄야 한다(§3 트랙 B).

---

## 2. 도메인별 — 읽는 곳 · 쓰는 곳 · PG 모델 초안 · 따라오는 것

### 2-1. 급식 운영일지 `mealServiceLogs/*`

> **진행 (2026-10-15)**: A1 구현 — PR 2개(API·마이그레이션 / 프론트 전환+rules 차단). 운영 문서는 1건이었다. 아래 초안과 다른 점: `menu`·`personnel`은 Json이 아니라 문자열, 스냅샷 칸(`categoryName`·`createdByName`) 추가, `categoryId`·`createdById`는 FK 없이 쓸 때 검증, 목록은 본인 일지만, 작성자·사업명은 서버가 정한다.

| 항목 | 내용 |
|---|---|
| **읽는 곳** | 프론트만. [NutritionistLogListPage.tsx:10](../../src/components/employee/NutritionistLogListPage.tsx) (`getMealServiceLogs`), [useNutritionistDailyLog.ts:9](../../src/components/employee/hooks/useNutritionistDailyLog.ts) (`findExistingLog`) |
| **쓰는 곳** | 프론트만. `createMealServiceLog`·`updateMealServiceLog`(같은 훅), `deleteMealServiceLog`(같은 페이지) |
| **서버 쪽 독자** | **없다.** API·Functions 어느 쪽도 이 컬렉션을 건드리지 않는다 |
| **rules** | [firestore.rules:91-102](../../firestore.rules) — 12줄 |
| **인덱스** | `firestore.indexes.json` 1개 (organizationId ASC + date DESC) |

**PG 모델 초안**

```prisma
model MealServiceLog {
  id               String       @id @default(cuid())
  organizationId   String
  organization     Organization @relation(fields: [organizationId], references: [id])
  categoryId       String       // 사업(Category) — 기존 Category 트리와 FK 연결 가능
  date             String       @db.VarChar(10)   // 'YYYY-MM-DD' (기존 문자열 형식 유지)
  createdById      String       // User.id
  menu             Json?
  photoUrls        String[]
  personnel        Json?
  issues           String?      @db.VarChar(1000)
  unreceivedReason String?      @db.VarChar(500)
  notes            String?      @db.VarChar(1000)
  createdAt        DateTime     @default(now())
  updatedAt        DateTime     @updatedAt

  @@unique([organizationId, categoryId, date, createdById])  // findExistingLog 의 중복 방지 키
  @@index([organizationId, date(sort: Desc)])                // 목록 조회
  @@map("meal_service_logs")
}
```

`@@unique` 를 넣으면 `findExistingLog` 의 4조건 쿼리가 인덱스 조회 한 번이 된다.
**단, 기존 Firestore 데이터에 이미 중복이 있으면 이관이 막힌다** — 이관 스크립트가 먼저 세야 한다.

**따라오는 것**

- API 라우트 신설 `/api/meal-service-logs` (GET/POST/PATCH/DELETE) + `routes/index.ts` 등록(절대 규칙 3)
- 서비스 `api/src/services/mealServiceLogService.ts` (W4 관례대로 `organizationId` 를 첫 인자로)
- 프론트 `src/lib/api/mealServiceLogs.ts` 신설, `lib/firestore/mealServiceLogs.ts` 삭제
- 마이그레이션 1건 — 멱등 DDL(절대 규칙 8). `CREATE TABLE IF NOT EXISTS` + `CREATE INDEX IF NOT EXISTS`
- **데이터 이관 스크립트 필요** (`scripts/`, `tsx` 실행). 운영 문서 수는 미확인 — 이관 전 실측
- rules 12줄 삭제, 인덱스 1개 삭제
- Functions 이관: **없음**

**난이도 최저.** 서버 독자가 없고 실시간 구독이 없다. **여기서 시작한다.**

---

### 2-2. 인앱 알림 `notifications/*`

> **진행 (2026-10-16)**: A4 구현 — PR 2개(API·마이그레이션+과도기 이중 쓰기 / 화면 전환+rules 차단+이중 쓰기 제거). 실시간 구독은 **폴링**으로 바꿨다 — 화면이 보일 때만, 처음·탭 복귀 때 한 번 그리고 5분마다(60초 안은 트래픽 우려로 버렸다). 아래 초안과 다른 점: `organizationId`를 NOT NULL로 두고 조회 조건에 본인과 함께 건다(기관 없는 알림은 넣지 않는다), 인덱스는 `(targetUid, organizationId, read, createdAt desc)`, 관리자 공지는 `createMany` 한 번. 운영 문서 0건이라 백필 없음. 인덱스 2개는 json에서 지웠다(CI는 인덱스를 배포하지 않으므로 운영 인덱스는 콘솔에서 지운다).

| 항목 | 내용 |
|---|---|
| **읽는 곳** | 프론트 [NotificationBell.tsx:3](../../src/components/common/NotificationBell.tsx) — `getNotifications`(목록 20건) + **`subscribeNotifications`(onSnapshot, 미읽음 10건 실시간)** |
| **쓰는 곳** | **서버만.** [api/src/lib/notification.ts:98](../../api/src/lib/notification.ts) `createInAppNotification`. 호출부 2곳: [routes/notifications.ts:6](../../api/src/routes/notifications.ts)(관리자 공지), [services/feedbackService.ts:5](../../api/src/services/feedbackService.ts)(피드백 답변). 프론트의 생성 함수는 2026-07-06에 이미 제거됐다 |
| **프론트 쓰기** | 읽음 처리(`markNotificationRead`)·삭제(`deleteNotification`) 두 가지뿐 |
| **rules** | [firestore.rules:78-88](../../firestore.rules) — 11줄. `allow create: if isSuperAdmin()` 경로가 남아 있으나 **프론트에 생성 호출이 없다**(잔여 권한) |
| **인덱스** | 2개 (targetUid+createdAt, targetUid+read+createdAt) |

**PG 모델 초안**

```prisma
model InAppNotification {
  id             String   @id @default(cuid())
  targetUid      String   // User.id
  target         User     @relation(fields: [targetUid], references: [id], onDelete: Cascade)
  organizationId String?  // 기존 문서가 "" 를 넣던 자리 — null 로 정규화
  type           String   @db.VarChar(40)
  title          String   @db.VarChar(200)
  message        String   @db.VarChar(1000)
  read           Boolean  @default(false)
  createdAt      DateTime @default(now())

  @@index([targetUid, read, createdAt(sort: Desc)])
  @@map("in_app_notifications")
}
```

**따라오는 것 — 그리고 이 도메인의 진짜 비용**

실시간 구독을 무엇으로 바꿀지가 이 계획 전체에서 가장 큰 설계 결정이다. 선택지 셋:

| 방식 | 비용 | 위험 |
|---|---|---|
| **폴링** (예: 60초 간격 `GET /api/notifications/unread-count`) | 라우트 1개 + `useAsyncData` 재사용. 가장 싸다 | 즉시성 상실. 접속자 수 × 주기의 상시 요청이 더해진다 — 운영 트래픽이 하루 1,185건 수준이라 **폴링이 기존 트래픽을 넘어설 수 있다**. 착수 전 산정 필요 |
| **SSE** (`GET /api/notifications/stream`) | Cloud Run이 연결을 유지해야 한다. 인스턴스 동시성·타임아웃 설정 변경 수반 | 인프라 변경. Cloud Run 요청 타임아웃과 충돌 |
| **FCM 푸시로 대체** | 이미 `sendPushToOrgMembers`·`sendPushToUser` 가 있다. 배지 갱신을 푸시 수신 시점에 건다 | 브라우저 권한을 거부한 사용자는 배지가 움직이지 않는다 |

**추천: 폴링. 단, 착수 전에 요청 수를 산정하고 예산을 확인한다.** 인앱 알림은 관리자 공지와
피드백 답변 두 가지뿐이라 초 단위 즉시성이 필요한 기능이 아니다.

- API 라우트 `/api/notifications` 확장 (지금은 `admin-notice` POST 하나뿐이다)
- `createInAppNotification` 을 Firestore add → `prisma.inAppNotification.create` 로 교체(호출부 2곳 무변경)
- 마이그레이션 1건 + 데이터 이관 스크립트(과거 이력 보존 여부는 결정 사항 — **버려도 된다면 스크립트 불필요**)
- rules 11줄 삭제, 인덱스 2개 삭제
- Functions 이관: **없음**

---

### 2-3. 공휴일 캐시 `system/holidays` · `organizations/{id}/customHolidays/*`

> **진행 (2026-10-16)**: A3 구현 — PR 2개(API·마이그레이션 / 화면 전환+rules 차단+Functions 정리). 아래 초안대로 lazy-write 캐시를 택했고 스케줄러를 폐기했다. 다른 점: 연도별 신선도 테이블(`holiday_years`)을 따로 둬 7일 주기로 다시 받는다(0건 연도는 1일). 알림톡 스케줄러는 Cloud Run 호출 대신 공공데이터에 직접 묻는다(서비스 간 인증을 새로 만들지 않으려고). 쓰이지 않던 `holidayProxy`(Hosting이 `/api/**`를 전부 Cloud Run으로 보냄)도 폐기. 기관 휴일 1건.

| 항목 | 내용 |
|---|---|
| **읽는 곳 (전국 공휴일)** | 프론트 [holidayApi.ts:14](../../src/lib/holidayApi.ts) → `getSystemHolidays`. 조회 순서는 메모리 캐시 → Firestore → 공공데이터 API |
| **읽는 곳 (기관 휴일)** | 프론트 [useSettings.ts:8](../../src/hooks/useSettings.ts) — `getCustomHolidays` |
| **쓰는 곳 (전국)** | Functions [syncHolidays.ts:24](../../functions/src/syncHolidays.ts) — `onSchedule("0 6 1 * *")`, 매월 1일 06:00 |
| **쓰는 곳 (기관)** | 프론트 `addCustomHoliday`·`deleteCustomHoliday` (useSettings) |
| **서버 쪽 다른 독자** | [sendInactiveOrgAlimtalkScheduled.ts:28](../../functions/src/sendInactiveOrgAlimtalkScheduled.ts) 이 `system/holidays` 를 읽어 공휴일이면 발송을 건너뛴다 |
| **rules** | [firestore.rules:59-62](../../firestore.rules) (customHolidays 4줄) + [129-132](../../firestore.rules) (system 4줄) |
| **인덱스** | 없음 |

**이 도메인은 절반이 이미 서버에 있다.** `/api/holiday` 라우트가 이미 존재하고
`HOLIDAY_API_KEY` 가 Cloud Run에도 들어가 있다 — **폴백 경로가 이미 서버에 있다.**

**PG 모델 초안**

```prisma
model Holiday {                      // 전국 공휴일 — system/holidays 대체
  date String @id @db.VarChar(10)    // 'YYYY-MM-DD'
  name String @db.VarChar(50)
  year Int
  @@index([year])
  @@map("holidays")
}

model CustomHoliday {                // 기관 휴일 — organizations/{id}/customHolidays 대체
  id             String       @id @default(cuid())
  organizationId String
  organization   Organization @relation(fields: [organizationId], references: [id])
  date           String       @db.VarChar(10)
  name           String       @db.VarChar(50)
  createdAt      DateTime     @default(now())
  @@unique([organizationId, date])
  @@map("custom_holidays")
}
```

**따라오는 것**

- `syncHolidaysScheduled` 를 **Functions에서 Cloud Run으로 옮긴다** — Cloud Scheduler → `POST /api/internal/sync-holidays`.
  이것이 이 도메인의 핵심 비용이다(스케줄러 작업 신설 + 인증 방식 결정)
- 혹은 더 싸게: `/api/holiday` 가 이미 외부 API를 부르므로 **캐시를 PG 테이블에 lazy-write** 하면
  스케줄러 자체가 필요 없다. **추천은 이쪽** — 스케줄 하나를 줄인다
- `sendInactiveOrgAlimtalkScheduled` 의 공휴일 조회를 `/api/holiday` 호출로 교체(Functions → Cloud Run HTTP)
- 마이그레이션 1건. 전국 공휴일은 외부 API로 다시 채울 수 있으므로 **이관 스크립트 불필요**.
  기관 커스텀 휴일은 **필요**
- rules 8줄 삭제

---

### 2-4. 사전 등록 직원 `organizations/{orgId}/preRegistered/*`

> **진행 (2026-10-14)**: A2 구현 — PR 3개(API·마이그레이션 / 프론트·CSV 일괄 등록 / rules 차단·과도기 제거). 아래 초안과 다른 점: 팀 FK는 `(organizationId, teamId)` 복합 FK, `role` 필드는 옮기지 않음(가입 때 아무도 읽지 않았다).

| 항목 | 내용 |
|---|---|
| **읽는 곳** | 프론트 [useEmployeeManager.ts:9](../../src/hooks/useEmployeeManager.ts) — `getPreRegisteredEmployees`. 서버 [userService.ts:275](../../api/src/services/userService.ts) — 가입 시 이름·팀 승계 매칭 |
| **쓰는 곳** | 프론트 `addPreRegisteredEmployee`·`deletePreRegisteredEmployee`. 서버 [imports.ts:292](../../api/src/routes/imports.ts) — 직원 일괄 등록이 Firestore에 직접 `add`. [userService.ts:325](../../api/src/services/userService.ts) — 승계 후 문서 삭제 |
| **rules** | [firestore.rules:65-68](../../firestore.rules) — 4줄 |
| **인덱스** | 없음 |

**프론트와 서버가 같은 컬렉션을 양쪽에서 직접 만지는 유일한 도메인**이다. 그래서 이관 이득이
번들 밖에도 있다 — 경계가 정리된다.

**PG 모델 초안**

```prisma
model PreRegisteredEmployee {
  id             String       @id @default(cuid())
  organizationId String
  organization   Organization @relation(fields: [organizationId], references: [id])
  name           String       @db.VarChar(50)
  email          String       @db.VarChar(255)
  teamId         String?
  team           Team?        @relation(fields: [teamId], references: [id])
  createdAt      DateTime     @default(now())

  @@unique([organizationId, email])   // 같은 이메일 중복 사전등록 방지 (지금은 막는 것이 없다)
  @@map("pre_registered_employees")
}
```

`@@unique` 는 **현재 없는 제약**이다. 지금은 같은 이메일을 두 번 사전등록할 수 있고,
`userService` 의 매칭이 어느 문서를 고를지 정해져 있지 않다. 이관이 이 구멍을 닫는다 —
**단, 기존 데이터에 중복이 있으면 이관이 막히므로 먼저 센다.**

**따라오는 것**

- `/api/users/pre-registered` GET/POST/DELETE 신설 + 서비스
- `userService.ts` 의 매칭·삭제를 Prisma 트랜잭션으로. 지금은 best-effort 삭제라 실패하면 문서가
  남는다 — 트랜잭션이면 그 구멍도 닫힌다
- `imports.ts:269-299` 의 Firestore 직접 쓰기를 Prisma로
- 마이그레이션 1건 + 데이터 이관 스크립트 **필요**
- rules 4줄 삭제

---

### 2-5. (별도 트랙) 기관 서버 미러 `organizations/*`

**프론트 접점 0. 번들과 무관하다.** 순수하게 Functions를 위해 API가 유지하는 호환층이다.

| 항목 | 내용 |
|---|---|
| **쓰는 곳** | API만. `mirrorOrgUpdate` 호출 11곳 ([organizationApplicationService.ts](../../api/src/services/organizationApplicationService.ts) 5곳, [organizationCrudService.ts](../../api/src/services/organizationCrudService.ts) 5곳, [userService.ts:345](../../api/src/services/userService.ts) 1곳) + `mirrorOrgDelete` |
| **읽는 곳** | Functions 6개 — `notifyNewApplication`(onDocumentWritten **트리거**), `sendManualApprovalAlimtalk`, `sendBulkReminder`, `sendInactiveOrgAlimtalkScheduled`, `dailyNightlyBatch`(purge·증빙 이미지 정리), `scheduledDiscordBriefing` |
| **읽는 필드** | `name`·`status`·`createdAt`·`approvedAt`·`deletedAt`·`applicantPhone`·`applicantName`·`phone`·`inviteCode`·`firstEmployeeRegisteredAt` — **전부 PG `Organization` 에 이미 있다** |
| **인덱스** | 6개 (전부 organizations) |

**미러를 끊으려면 Functions 6개를 옮겨야 한다.** 그중 `notifyNewApplication` 은 `onDocumentWritten`
**트리거**라 단순 이관이 아니라 **API 쓰기 시점 호출로 구조가 바뀐다**. 나머지는 `onSchedule` →
Cloud Scheduler + `/api/internal/*` 로 옮기면 된다(시크릿 이전 수반: `GMAIL_*`, 알림톡, Discord).

미러 제거의 이득은 번들이 아니라 **일관성**이다 — 지금 PG와 FS가 11군데에서 따로 갱신되고,
그중 하나라도 실패하면 스케줄러가 낡은 값을 본다. 작지 않은 이득이지만 **번들 목표와는 무관하므로
별도 트랙으로 분리한다.**

---

## 3. 실행 순서 — 웨이브 분할

### 트랙 A — 번들에서 Firestore를 들어낸다

| 웨이브 | 내용 | 배포 종류 | 마이그레이션 | 데이터 이관 |
|---|---|---|---|---|
| **A0** | 초기 페이로드 예산 결정(§0) · 각 컬렉션 운영 문서 수 실측 · 중복 데이터 점검 | 없음 (조사) | — | — |
| **A1** | 급식 운영일지 → PG | API + Hosting + Rules | 1건 | 필요 |
| **A2** | 사전 등록 직원 → PG | API + Hosting + Rules | 1건 | 필요 |
| **A3** | 공휴일 → PG (`/api/holiday` lazy-write 캐시) | API + Hosting + Rules + **Functions**(syncHolidays 폐기) | 1건 | 기관 휴일만 |
| **A4** | 인앱 알림 → PG (+ 폴링 전환) | API + Hosting + Rules | 1건 | 선택 |
| **A5** | `lib/firebase.ts` 의 Firestore 초기화 제거 · `schemas/timestamp.ts`·`types/common.ts` 정리 · manualChunks 조정 · 번들 실측 | Hosting | — | — |

**A5가 끝나야 청크가 빠진다.** A1~A4 중 하나라도 남으면 raw 506 KB는 그대로다.
A1~A4 각각은 그 자체로 번들 이득이 없다 — **중간 상태에서 번들이 줄었다고 보고하지 않는다.**

순서 근거는 "독자가 적은 것부터"다. A1(서버 독자 0) → A2(서버 독자 1, 구조 단순) →
A3(Functions 1개 폐기) → A4(실시간 구독 대체 — 가장 어렵다).

### 트랙 B — 서버 미러를 끊는다 (번들과 무관, 병렬 가능)

| 웨이브 | 내용 | 배포 종류 |
|---|---|---|
| **B1** | `dailyNightlyBatch`·`scheduledDiscordBriefing` → Cloud Scheduler + `/api/internal/*` | API + Functions |
| **B2** | 알림톡 3종(`sendBulkReminder`·`sendInactiveOrgAlimtalkScheduled`·`sendManualApprovalAlimtalk`) → Cloud Run (알림톡 시크릿 이전) | API + Functions |
| **B3** | `notifyNewApplication` 트리거 → API 쓰기 시점 직접 호출 (`GMAIL_*` 시크릿 이전) | API + Functions |
| **B4** | `mirrorOrgUpdate`·`mirrorOrgDelete` 삭제 · organizations 인덱스 6개 삭제 · rules 정리 | API + Rules |

**총 10 웨이브** (A 6 + B 4). 트랙 A만으로도 번들 목표는 달성된다.

### 남는 것 — 이관하지 않는다

`_health/*`(헬스체크·스케줄러 하트비트) · `_rateLimits/*`(Functions 레이트리밋) ·
`system/alimtalkLogs/*`(중복 발송 방지). 전부 **서버 전용이고 프론트 번들과 무관**하다.
`backupFirestore` 는 `collectionIds: []`(전체 백업)이라 컬렉션이 줄면 자동으로 따라온다.

---

## 4. 조사 중 발견한 것 — 이관과 별개로 손볼 것

계획이 지목한 범위 밖이라 **고치지 않았다.** 사용자 판단 사항이다.

| # | 내용 | 근거 |
|---|---|---|
| 1 | **디스코드 주간 브리핑의 '접수된 고객 의견'이 항상 0이다.** 피드백 정본은 PG로 옮겨졌고 rules도 2026-08-22에 전면 차단됐는데, 스케줄러는 여전히 Firestore `feedbacks` 를 센다 | [discordScheduler.ts:66](../../functions/src/discordScheduler.ts) vs [firestore.rules:109](../../firestore.rules) |
| 2 | **죽은 rules 블록 2개** — `orgApplications`(11줄)·`organizations/{id}/stats`(4줄). 코드 어디에서도 쓰지 않는다. 남은 규칙은 "이 컬렉션이 살아 있다"는 잘못된 신호를 준다 | `grep -rn "orgApplications" src api/src functions/src` → 0건 |
| 3 | **`FIRESTORE_BOUNDARY.md` §2·§3·§4가 낡았다**(§1 표). 특히 §4의 "런타임 부담 없음"은 `schemas/timestamp.ts` 에 대해 사실이 아니다 | §1 |
| 4 | **사전등록 이메일 중복을 막는 것이 없다.** 같은 이메일 두 문서가 있으면 가입 승계가 어느 쪽을 고를지 미정이다 | [userService.ts:269-280](../../api/src/services/userService.ts) |

1·2번은 각각 한 줄~열다섯 줄짜리 수정이고 배포 종류도 다르다(Functions / Rules).
**이관을 기다릴 이유가 없다** — 추천은 별도 PR 두 건.

---

## 5. 이 조사가 하지 않은 것

- 운영 Firestore의 **실제 문서 수**를 세지 않았다. 콘솔·Admin SDK 접근이 필요하고 이 라운드는
  운영 DB 조회를 금지한다. 데이터 이관 규모는 **A0에서 실측**한다
- **폴링 전환의 요청 수·비용을 산정하지 않았다**(§2-2). 산정 없이 A4를 시작하지 않는다
- 코드를 고치지 않았다. 번들 측정을 위해 임시로 패치한 `vite.config.js`·`src/lib/firebase.ts`·
  `FeedbackForm.tsx`·`useNutritionistDailyLog.ts` 는 **전부 되돌렸다**
