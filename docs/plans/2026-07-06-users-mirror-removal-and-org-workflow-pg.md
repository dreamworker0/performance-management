# users 미러 완전 제거 + organizations 신청 워크플로 PG 이관

> 작성일: 2026-07-06 · Phase 57(쓰기 경로 단일화)의 후속 — [FIRESTORE_BOUNDARY.md](../FIRESTORE_BOUNDARY.md) §5 장기 후보 2건 실행
> 브랜치: Phase A = `refactor/remove-users-mirror`, Phase B = `refactor/org-workflow-to-pg` (단독 PR 원칙)

## 0. 배경과 목표

Phase 57에서 "사용자 정본 = PostgreSQL, Firestore users/{uid}는 서버 전용 미러"로 확정했다.
이번 작업은 그 미러 자체를 제거하고(A), 마지막 남은 Firestore 핵심 도메인인 기관 신청
워크플로를 PostgreSQL로 옮긴다(B). 끝나면:

- Firestore `users` 컬렉션 소멸 — 이중 저장 완전 해소
- Custom Claims는 트리거가 아닌 **API가 쓰기 시점에 직접 설정** (전파 지연·경합 제거)
- 가입(joinOrganization)이 Functions에서 Cloud Run으로 이동 — 가입 시 클라이언트가
  두 백엔드를 순차 호출하던 취약한 오케스트레이션 소멸
- 기관 신청·승인·초대코드가 PG 정본 — 슈퍼관리자 화면 전체가 REST 단일 경로

### 사전 조사로 확정된 사실 (2026-07-06)

- **firestore.rules의 모든 헬퍼는 클레임만 읽는다.** users 문서를 `get()`하는 규칙 0건
  → users 블록(L45-74)만 지우면 연쇄 영향 없음. storage.rules도 users 미의존.
- **users 문서의 유일한 실데이터는 `fcmToken`.** 소비처 3곳: `src/hooks/useNotification.ts`(쓰기),
  `api/src/lib/notification.ts:22`(읽기+만료삭제), `functions/src/sendNotification.ts:21`(읽기+만료삭제+org fan-out).
- **Functions 중 users를 읽고/쓰는 것**: joinOrganization, setCustomClaims, restoreUser(문서 재생성),
  disableUser(프론트 호출자 없음—레거시), onUserDelete(익명화), trackFirstEmployee(org 필드 스탬프),
  notifyRoleChange(superAdmin 승격 Discord), sendAdminNotice(역할 확인+푸시 fan-out),
  sendBulkReminder·sendInactiveOrgAlimtalkScheduled·scheduledDiscordBriefing(멤버 존재 확인 limit 1),
  dailyNightlyBatch(org purge 시 users 캐스케이드 삭제).
- **SuperAdminManager(프론트)가 FS users 쿼리·updateDoc으로 슈퍼관리자를 승격/강등** —
  `src/lib/firestore/superAdmin.ts`. 이것도 users 의존.
- **OrgApplicationList 승인 시퀀스가 `updateUser(uid, {organizationStatus:'approved'})`로
  users 문서에 씀** — 그러나 useAuth는 organizationStatus를 API에서 읽지 않아 사실상 죽은 경로.
- functions는 PG 접근이 전혀 없다 (prisma/DATABASE_URL 0건).
- Phase B 지뢰: **storage.rules L20·L25가 `firestore.get(/organizations/{orgId}).applicantUid`로
  신청자 서류 권한을 확인** — 신청 업로드가 이미 서버(submitOrgApplication) 경유라 대체 가능.
- Organization 실저장 필드 중 TS 타입·Zod 컨버터에 없는 것: `lat`/`lng`(OrgMapView, 현재 고아
  컴포넌트), `rejectReason` — PG 스키마에는 포함해야 함.

---

## Phase A — users 미러 완전 제거 (`refactor/remove-users-mirror`)

### A-0. 스키마 (마이그레이션 1건, 비파괴)

`User.fcmToken String? @db.VarChar(512)` 컬럼 추가. nullable — 코드 배포 전 마이그레이션만
먼저 적용해도 기존 쿼리 무영향.

### A-1. FCM 토큰 → PG

| 파일 | 변경 |
|---|---|
| `api/src/routes/users.ts` | `PATCH /users/me/fcm-token` 신설 (본인 토큰 저장/해제) |
| `src/hooks/useNotification.ts` | firestore `updateUser` → REST 호출 |
| `api/src/lib/notification.ts` | `sendPushToUser`: users 문서 대신 `prisma.user.fcmToken` 읽기, 만료 시 PG null 처리. `sendPushToOrgMembers(orgId)` 추가 (PG 멤버 fan-out) |
| `src/lib/firestore/users.ts` | `updateUser` 제거 (마지막 용도 소멸) |

### A-2. 가입을 Cloud Run으로 — `POST /users/join`

verifyToken(authenticate 앞) 등록. 동작 (기존 joinOrganization 로직 이식 + PG 정본화):
1. rate limit(기존 Functions rateLimit은 FS 기반 — API에는 IP+uid 단순 인메모리/설문 생략하고
   기존 express rate-limit 미들웨어가 있으면 재사용, 없으면 시간당 재시도 가드 정도로 시작)
2. 초대 코드로 FS `organizations` 조회 (approved만) — Phase B 전까지 워크플로 정본은 FS
3. PG에서 기존 멤버십 검사: 이미 같은 org면 idempotent 성공, 다른 org면 409
4. `ensureOrganizationExists`로 PG org 행 보장
5. preRegistered 매칭(이름·팀) 후 매칭 문서 삭제 (FS 서브컬렉션 — Phase B까지 유지)
6. admin 존재 여부는 **PG 기준** (`role in (admin, superAdmin) and organizationId=orgId`)
7. PG User create/update (Phase 57의 재가입·차단우회 방지 로직 재사용: userService로 추출)
8. **클레임 직접 설정** `setCustomUserClaims(uid, {role, orgId})`
9. 첫 멤버면 FS org 문서에 `firstEmployeeRegisteredAt`/`timeToFirstEmployeeDays` 스탬프
   (trackFirstEmployee 대체 — Phase B에서 PG로)
- `InviteCodePage`: httpsCallable+registerUser 2단 호출 → `POST /users/join` 1회
- `POST /users`(기존)는 구버전 클라이언트 하위호환으로 유지하되, FS 가입 문서가 더 이상
  생성되지 않으므로 "문서 없음 → 무소속 employee" 폴백이 신규 기본 경로가 되지 않게
  InviteCodePage에서 호출 제거

### A-3. 클레임 쓰기 지점 정리 (setCustomClaims 트리거 대체)

| 지점 | 처리 |
|---|---|
| join | A-2에서 설정 |
| 역할 변경 `PATCH /users/:id/role` | 이미 설정함 — FS 미러 update만 제거 |
| leave-org / remove-from-org | `setCustomUserClaims(uid, {})` 직접 호출 추가. FS 문서 delete는 잔존 문서 정리 겸 유지(문서 없으면 no-op) |
| 직원 정보 수정 `PATCH /users/:id` (role 포함 시) | 이미 설정함 |
| restore (A-4) | 설정 |
| superAdmin 승격/강등 (A-5) | 설정 |

### A-4. restoreUser·disableUser → API

- `POST /users/:id/restore` (requireSuperAdmin): Auth `updateUser(disabled:false)` + PG upsert
  (email·name·organizationId·role employee·status active) + 클레임. OrgManagement의
  httpsCallable 제거 → REST.
- Functions `restoreUser`·`disableUser`(호출자 없음) 삭제.

### A-5. 슈퍼관리자 관리 → API `/super-admins`

- `GET /super-admins` (목록+카운트), `POST /super-admins {email}` (PG 이메일 조회→role 승격+클레임),
  `DELETE /super-admins/:id` (최소 1명 가드, employee 강등+클레임). 모두 requireSuperAdmin.
- 승격/강등 시 구조화 콘솔 로그(`event: super_admin_change`) — notifyRoleChange의 Discord
  알림 대체(Cloud Logging 필터 가능). api에 Discord 웹훅 없음 — 필요 시 후속.
- `SuperAdminManager.tsx`·`SuperAdminLayout`(getSuperAdminsCount)·`useOperationsData` REST 전환.
- `src/lib/firestore/superAdmin.ts` 삭제.

### A-6. sendAdminNotice → API + functions FCM 경로 제거

- `POST /notifications/admin-notice` (requireAdmin): PG로 기관 멤버 조회 →
  `sendPushToUser`(PG 토큰) fan-out + `createInAppNotification`(FS notifications — 경계 유지).
- `AdminNotice.tsx` httpsCallable → REST.
- Functions `sendAdminNotice`·`sendNotification.ts` 삭제.

### A-7. 배치 3종의 users 존재 확인 제거

`sendBulkReminder`·`sendInactiveOrgAlimtalkScheduled`·`scheduledDiscordBriefing`의
"users where orgId limit 1" → **org 문서 `firstEmployeeRegisteredAt` 존재 여부**로 대체.
기존 org 중 이 필드가 없는데 멤버가 있는 기관은 정리 스크립트(A-9)에서 PG 카운트 기준 백필.

### A-8. 트리거·규칙 제거

- Functions 삭제: `setCustomClaims`, `joinOrganization`, `trackFirstEmployee`,
  `notifyRoleChange`, `onUserDelete`, `restoreUser`, `disableUser`, `sendAdminNotice`,
  `sendNotification.ts`(헬퍼). index.ts export 정리.
  - onUserDelete 제거로 "Auth 콘솔 직접 삭제 시 PG 잔존" 한계 발생 — 문서화 (DELETE
    /users/:id 경로가 표준).
- `firestore.rules` users 블록(L45-74) 삭제 + 규칙 테스트 갱신.
- dailyNightlyBatch: purgeOrgs의 users 캐스케이드 삭제 서브쿼리 제거.
- OrgApplicationList 승인 시퀀스의 `updateUser(uid,{organizationStatus})` 제거(죽은 경로).

### A-9. 데이터 정리 스크립트 (`scripts/`, 배포 후 수동 실행)

1. FS users 문서의 `fcmToken`을 PG `User.fcmToken`으로 백필
2. org별 PG 멤버 수>0인데 `firstEmployeeRegisteredAt` 없는 FS org 문서 백필
3. FS `users` 컬렉션 전체 삭제

### A-10. 배포 게이트 (순서 엄수)

①운영 PG에 `prisma migrate deploy`(fcmToken 컬럼) → ②master 머지·push(Hosting+**Functions
삭제 포함 배포**+Rules) → ③Cloud Run 배포 → ④A-9 스크립트 실행.
Functions 삭제는 `firebase deploy --only functions` 시 삭제 확인 프롬프트 — CI 자동배포가
어떻게 다루는지 확인 필요(`--force` 여부). 클라이언트 구버전(캐시)이 joinOrganization을
호출할 수 있는 과도기 → **joinOrganization은 1회 배포 주기 동안 유지 후 제거하는 2단계도
검토** (계획: 유지 없이 제거하되, 구버전은 POST /users 폴백으로 무소속 가입될 수 있음 —
PWA 캐시 무효화가 빠르므로 위험 낮음. 실패 시 새로고침 유도 에러 메시지).

### A-테스트

- api: join 라우트(정상/코드무효/이미소속 idempotent/타org 409/preReg 팀 매칭/첫멤버 스탬프/클레임 호출),
  fcm-token 라우트, restore 라우트, super-admins 라우트(가드 포함), admin-notice 라우트,
  notification lib PG 전환, leave/remove 클레임 초기화.
- 프론트: InviteCodePage(REST 1회 호출), useNotification(REST), SuperAdminManager(REST).
- functions: 삭제된 함수 테스트 제거, 배치 3종의 firstEmployeeRegisteredAt 분기 테스트.
- rules: users 블록 제거 반영.

---

## Phase B — organizations 신청 워크플로 PG 이관 (`refactor/org-workflow-to-pg`)

> **구현 결정 (2026-07-06, 착수 시)**: 정본 = PG, Firestore org 문서는 **서버 유지 미러**
> (users Phase 57과 동일 패턴). 모든 org 쓰기는 API 단일 창구가 PG 갱신 + FS 미러를
> 함께 처리한다. 이렇게 하면 notifyNewApplication(신규 신청·승인·거절 알림 트리거),
> sendManualApprovalAlimtalk, 배치 스케줄러(dailyNightlyBatch·알림톡·Discord)가
> **무수정으로 계속 동작**한다 — Cloud Scheduler 신설·EmailJS/Discord/알림톡 시크릿의
> Cloud Run 이전이 전부 불필요해진다. 예외: autoVerifyDocument(OCR 자동심사)는 결과를
> FS에만 쓰는 트리거라 PG를 어긋나게 하므로 폐기하고 신청 API에 인라인 이식한다
> (GEMINI_API_KEY를 Cloud Run 시크릿으로 추가). FS 미러의 완전 제거(스케줄러들의
> PG 이관)는 후속 단계로 미룬다.

### B-0. 스키마 (마이그레이션 1건)

Organization에 추가: `status`(enum pending/approved/rejected/deleted, default approved — 기존
행 호환), `inviteCode String? @unique`, `applicantUid/Email/Name/Phone`, `message`,
`representativeName`, `adminEmail`, `approvalLine Json?`, `hideApprovalLine`,
`requireReservationApproval`, `uniqueNumber`, `uniqueNumberImageUrl`, `aiVerified`,
`aiVerifyDetail Json?`, `rejectReason`, `approvedAt/rejectedAt/deletedAt`,
`firstEmployeeRegisteredAt`, `timeToFirstEmployeeDays`, `lat/lng Float?`.

### B-1. 라우트

- `POST /organizations/applications` (verifyToken): 신청 생성 — 중복 이메일 검사, 서류
  base64 → 서버가 Storage 업로드, **Gemini OCR 자동심사 인라인 호출**(autoVerifyDocument
  이식, GEMINI_API_KEY Cloud Run 시크릿 추가) → 자동승인/거절/보류, 신규신청 알림
  (이메일·Discord — notifyNewApplication 이식; Discord 웹훅 시크릿 필요 여부 확인)
- `GET /organizations/applications?status=` (superAdmin), `GET /organizations/applications/mine`
  (신청자 본인 — /pending 화면 실데이터화)
- `PATCH /organizations/:id/approve` (superAdmin): 초대코드 생성+approvedAt — 알림·이메일·
  알림톡 사이드이펙트 통합 (OrgApplicationList의 6단계 클라이언트 오케스트레이션 → 서버 1회)
- `PATCH /organizations/:id/reject`, `/restore-application`(pending 복귀), `/reanalyze`(OCR 재분석)
- `DELETE /organizations/:id` (soft) / `DELETE /organizations/:id/permanent` — **PG 사용자
  organizationId 해제 + 클레임 초기화까지** (기존 FS 반쪽 처리 해소)
- `POST /organizations/:id/invite-code` (재발급, admin/superAdmin)
- `PATCH /organizations/:id/coordinates` (지도)
- join(A-2)의 초대코드 조회를 FS → PG로 전환

### B-2. Functions 정리

- 삭제: `submitOrgApplication`, `autoVerifyDocument`, `notifyNewApplication`
- 수정: `sendManualApprovalAlimtalk`(org 데이터를 인자로 받도록 — FS 조회 제거),
  `dailyNightlyBatch`(purge/cleanup을 PG 기준으로 재작성하거나 API 내 스케줄로 이동 —
  functions는 PG 접근이 없으므로 **Cloud Scheduler → Cloud Run 엔드포인트**로 이관 권장),
  배치 3종의 org 조회를 PG 기반 API 호출 또는 서비스 계정 ID 토큰 fetch로 전환
- `sendApprovalEmail`/`sendRejectionEmail`(payload 기반, FS 미접근)은 유지 가능하나 승인
  라우트에서 호출해야 하므로 Cloud Run→Functions 호출(ID 토큰) 또는 EmailJS 직접 호출로 이관 검토

### B-3. 프론트

- `useOrgApplication`(신청) REST 전환, `/pending` 실상태 표시
- `OrgApplicationList` 승인/거절 → 서버 사이드이펙트 통합 라우트 호출로 대폭 축소
- `OrgManagement`·`OrgCard`·`DeletedOrgCard`·`useOperationsData`·`SuperAdminLayout` 카운트·
  목록 REST 전환, `useOrgBulkRegister`·`createOrganization`(수동 등록) REST 전환
- `useSettings`의 `getOrganization` 읽기 → REST(`GET /organizations/me` 확장: adminEmail·
  approvalLine 등 이관된 필드 반환) — Phase 57에서 쓰기만 REST였던 것을 읽기까지 완성
- `src/lib/firestore/organizations.ts` 축소·삭제 (customHolidays·preRegistered 서브컬렉션은
  잔존 — 규칙이 클레임 기반이라 부모 문서 없이도 동작하지만, 문서 삭제 시 서브컬렉션은
  원래 고아로 남는 Firestore 특성 그대로 유지)
- 기관 신청 관련 Firestore rules organizations 블록 축소, storage.rules의
  `firestore.get(applicantUid)` fallback 제거(업로드·조회 모두 서버/superAdmin 경유)

### B-4. 데이터 마이그레이션 스크립트

FS organizations 전 상태(pending/approved/rejected/deleted) → PG 백필. `code` unique 충돌
처리(Phase 57 ensureOrganizationExists 로직 재사용). 검증: 건수 대조 + 초대코드 유일성.

### B-5. 배포 게이트

①운영 PG migrate deploy → ②데이터 백필 스크립트(읽기 전용 검증 포함) → ③master 머지·push
→ ④Cloud Run 배포 → ⑤Functions 삭제 배포 → ⑥FS organizations 쓰기 경로 차단 확인.
B는 A보다 롤백이 어려움(데이터 이동) — FS 문서는 삭제하지 않고 동결(읽기 전용 잔존)로
시작, 안정화 후 별도 정리.

---

## 리스크·미해결 결정

| 항목 | 판단 |
|---|---|
| 과도기 구버전 클라이언트(joinOrganization 호출) | PWA 캐시 특성상 짧음. 함수 제거로 명시 에러 → 새로고침 안내. 2단계 제거 옵션 보류 |
| Auth 콘솔 직접 삭제 시 PG 잔존 (onUserDelete 제거) | 알려진 한계로 문서화. 표준 경로는 DELETE /users/:id |
| join의 rate limit | Functions FS 기반 rateLimit 미이식 — Cloud Run에 초대코드 브루트포스 가드(간단 인메모리 or 기존 미들웨어) 확인 후 결정 |
| CI functions 자동배포의 함수 삭제 확인 프롬프트 | push-deploy 워크플로에서 `--force` 여부 확인 필요 |
| B의 이메일(EmailJS)·알림톡 발송 주체 | Cloud Run 직접 vs Functions 유지+인자 전달 — B 착수 시 결정 |
| 운영 DB 마이그레이션 2회 (A: fcmToken, B: org 필드) | 각 Phase 배포 게이트에서 사용자 승인 후 실행 |
