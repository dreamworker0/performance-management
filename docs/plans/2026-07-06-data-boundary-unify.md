# 데이터 경계 단일화 — users/organizations 이중 경로 정리

> 작성일: 2026-07-06 · 대상 브랜치: `refactor/data-boundary-unify`
> 근거 문서: [docs/FIRESTORE_BOUNDARY.md](../FIRESTORE_BOUNDARY.md) (§5 마이그레이션 후보)

## 1. 배경 — 무엇이 문제인가

사용자(User)와 기관(Organization)이 PostgreSQL과 Firestore에 **이중 저장**되어 있고,
쓰기 경로가 화면마다 달라 두 저장소가 어긋난다. 조사 결과 단순 표시 불일치를 넘어
**보안 결함 2건 + 기능 불능 2건**이 확인됐다.

### 현재 아키텍처의 신뢰 사슬

```
가입: InviteCodePage → joinOrganization(Functions)
        └ Firestore users/{uid} 생성(role·orgId 확정) + Custom Claims 설정
      InviteCodePage → POST /api/users (registerUser)
        └ ⚠ 클라이언트가 중계한 body의 role·organizationId를 그대로 신뢰
인증: authenticate 미들웨어 → PG User 행의 role·organizationId 사용 (Claims 아님)
```

- Firestore rules는 클라이언트가 `users/{uid}`의 `role`/`organizationId`를 쓰지 못하게 차단한다
  → **Firestore 가입 문서는 서버(Functions)만 쓸 수 있는 신뢰 가능한 정본**이다.
- 반면 REST `POST /users`는 verifyToken(uid 검증)만 거치고 body를 신뢰한다.

### 발견된 결함 목록

| # | 심각도 | 내용 |
|---|---|---|
| **S1** | 치명(보안) | `POST /api/users`가 body의 `role`·`organizationId`를 무검증 신뢰. 인증된 아무 구글 계정이나 `role: 'admin'` + 임의 기관 id로 자기등록 → **타 기관 관리자 권한 탈취** (authenticate는 PG role 기준이므로 API 전체에 유효) |
| **S2** | 치명(보안) | 슈퍼관리자 기관관리의 "직원 제거"(`OrgManagement`)가 Firestore 문서만 삭제. PG 행이 남아 **제거된 직원의 API 접근(이용자 PII 포함)이 계속 유효** |
| **B1** | 중대 | `createUserHandler`의 upsert가 기존 행에 `name`만 갱신 → 탈퇴 후 **다른 기관 재가입 시 PG organizationId가 안 바뀜** (가입 무한 루프 또는 구 기관 접근 유지) |
| **B2** | 경미 | preRegistered로 배정된 `teamId`가 Firestore 문서에만 기록되고 PG에 미반영 → 팀 필터에서 누락 |
| **B3** | 중대 | `MorePage` 기관 나가기가 Firestore `deleteDoc(users/{uid})` 호출 — rules상 delete는 superAdmin 전용이라 **일반 사용자는 항상 permission-denied. 기능 완전 불능** |
| **B4** | 중대 | REST `PATCH /users/leave-org`(2026-07-06 신설)가 PG만 비움 → Firestore 문서에 구 orgId 잔존 → `joinOrganization`이 "이미 기관에 소속" 에러 → **재가입 불가** |
| **B5** | 경미 | `useSettings` 기관 정보(이름·주소·전화) 수정이 Firestore만 갱신 → REST를 읽는 화면(EmployeeLayout 헤더 등)에 옛 값 표시 |
| **C1** | 정리 | 슈퍼관리자 멤버 목록(`OrgManagement`)이 Firestore 미러를 읽음 (정본은 PG) |
| **C2** | 정리 | 기관별 멤버 수(`SuperAdminLayout`·`useOperationsData`·`OrgManagement`)가 Firestore `getCountFromServer` — REST `GET /organizations`의 `_count.users`로 대체 가능 |
| **C3** | 정리 | `src/lib/firestore/users.ts`의 `getUser`·`createUser`는 호출자 0 (죽은 export) |

## 2. 정본(Canonical) 결정

| 데이터 | 정본 | 미러 | 쓰기 단일 창구 |
|---|---|---|---|
| User 소속·역할·상태·팀·프로필 | **PostgreSQL** | Firestore `users/{uid}` (Claims 트리거·승인 워크플로 읽기용) | Cloud Run API (+가입 순간만 Functions) |
| User `fcmToken` | Firestore | — | 프론트 firestore 모듈 (FCM 도메인 예외 유지) |
| Org 신청·승인 워크플로 / inviteCode | Firestore | — | firestore 모듈 + Functions (유지) |
| Org 도메인 설정 (fiscalYear·clientNumberPolicy 등) | PostgreSQL | — | REST (현행 유지) |
| Org 정보(name·address·phone + FS 전용 필드) | Firestore(신청서 원본) | PostgreSQL(사본) | **REST `PATCH /organizations/me` — PG 갱신 + FS 미러** |

**원칙**: 미러 쓰기는 서버(Admin SDK)만 한다. 클라이언트가 두 저장소를 각각 조작하는
오케스트레이션을 제거한다. (역할 변경 `PATCH /users/:id/role`이 이미 쓰는 패턴을 전면화)

## 3. 구현 계획

### 3-1. API — 가입 등록을 Firestore 가입 문서 정본으로 (S1·B1·B2)

`api/src/routes/users.ts` `createUserHandler` 재설계:

1. body에서 신뢰하는 것은 `id`(=verifyToken uid 대조)와 `email`·`name`(폴백 표시용)뿐.
2. 서버가 Firestore `users/{uid}` 문서를 직접 읽어 `role`·`organizationId`·`teamId`·`name` 확정.
   - 문서 없음/조직 없음 → `role: 'employee'`, `organizationId: null`로 안전 폴백 (권한 상승 불가).
   - role 화이트리스트(admin·teamLeader·employee·instructor·nutritionist) 밖이면 employee.
   - `teamId`는 PG `Team` 존재+기관 일치 확인 후 반영, 무효면 null (FK 위반 방지).
3. `ensureOrganizationExists`는 FS 문서의 organizationId 기준으로 호출 (현행 로직 유지).
4. upsert 대신 조회 후 분기:
   - 기존 행 없음 → create (FS 값으로).
   - 기존 행 org == FS org → `name`만 갱신 (idempotent 재시도, **status 유지 → 차단 우회 차단**).
   - 기존 행 org != FS org(재가입) → `organizationId`·`teamId`·`role`·`status:'active'` 갱신.
     단 기존 role이 `superAdmin`이면 role은 건드리지 않음 (강등 방지).

프론트 `InviteCodePage`는 변경 불필요 (body role/orgId는 무시될 뿐 하위호환).

### 3-2. API — 탈퇴·제거를 PG+FS 동시 처리로 통합 (S2·B4)

`api/src/services/userService.ts` 신설 — `removeUserFromOrg(uid)`:
PG `organizationId/teamId → null, status → 'active'` + Firestore `users/{uid}` **삭제**
(삭제 → `setCustomClaims` 트리거가 Claims 초기화 → joinOrganization 재가입 허용).
FS 삭제 실패 시 에러 반환(재가입 불가 상태를 성공으로 위장하지 않음). 문서 없음은 성공.

- `leaveOrgHandler` → 서비스 사용 (B4 해소)
- 신설 `PATCH /api/users/:id/remove-from-org` (**requireSuperAdmin**) → 동일 서비스 (S2 해소)

### 3-3. API — 기관 정보 수정의 쓰기 단일 창구 (B5)

`PATCH /api/organizations/me` 확장:
- 입력 스키마에 FS 전용 필드 추가: `adminEmail`·`approvalLine`·`hideApprovalLine`·`requireReservationApproval`
- PG에는 해당 컬럼(name·address·phone + 기존 도메인 설정)만 반영
- Firestore `organizations/{id}`에 변경 필드 미러 (name·address·phone·adminEmail·approvalLine 등)

### 3-4. 프론트 — 정본 경로로 전환 (B3·C1·C2)

| 파일 | 변경 |
|---|---|
| `src/components/employee/MorePage.tsx` | 기관 나가기 → REST `leaveOrg()` + `window.location.assign('/')` (하드 리로드 → AuthGuard가 /invite로) |
| `src/components/superAdmin/OrgManagement.tsx` | 멤버 목록 → REST `getUsers(orgId)`, 직원 제거 → 신설 `removeUserFromOrg(userId)`, 멤버 수 → REST |
| `src/components/superAdmin/SuperAdminLayout.tsx`, `operations/useOperationsData.ts` | 멤버 수 → REST `getOrgMemberCountMap()` (신설, `GET /organizations`의 `_count.users` 집계) |
| `src/hooks/useSettings.ts` | 저장(handleSave) → REST `updateMyOrganization` (읽기는 FS 유지 — FS 전용 필드 포함 문서라서) |
| `src/lib/api/users.ts` | `removeUserFromOrg()` 추가 |
| `src/lib/api/organizations.ts` | `getOrgMemberCountMap()` 추가, update 입력 타입 확장 |

주의: REST 멤버 수는 PG 기준 — PG에 아직 동기화 안 된(가입자 0) 기관은 0으로 집계.
이는 "실제 가입 멤버 수"라는 의미에 오히려 부합.

### 3-5. 정리 (C3) + 문서 갱신

- `src/lib/firestore/users.ts`: `getUser`·`createUser`·`leaveOrganization`·`getOrganizationMembers`·`getOrgMemberCounts` 제거 → 남는 것은 `updateUser`(fcmToken)·`getOrgAdminUserIds`(승인 워크플로)
- `src/lib/firestore/index.ts` re-export 정리
- `docs/FIRESTORE_BOUNDARY.md`: §2 표에 "users = PG 정본, FS는 서버 전용 미러" 명시, §5 갱신

## 4. 테스트 계획 (테스트 우선)

| 테스트 | 검증 |
|---|---|
| `api/src/__tests__/users.routes.test.ts` (확장) | S1: body role=admin이어도 FS 문서 없으면 employee/org null로 생성. FS 문서가 정본으로 반영(role·orgId·teamId). B1: 재가입 시 org/team/role/status 갱신. 같은 org 재시도는 status 유지(차단 우회 방지). superAdmin 강등 방지 |
| `api/src/__tests__/users.leaveOrg.routes.test.ts` (확장) | B4: PG 초기화 + FS 문서 삭제 호출. FS 삭제 실패 시 5xx |
| `api/src/__tests__/users.removeFromOrg.routes.test.ts` (신설) | S2: superAdmin만 호출 가능(admin 403), PG+FS 동시 처리 |
| `api/src/__tests__/organizations.routes.test.ts` (확장/신설) | B5: PATCH /me가 FS 미러 호출, FS 전용 필드는 PG에 안 감 |
| `src/__tests__/components/MorePage...` 또는 훅 테스트 | B3: 나가기 클릭 → REST leaveOrg 호출 |
| `src/__tests__/lib/organizations.test.ts` (신설) | getOrgMemberCountMap 집계 |

## 5. 이번에 하지 않는 것 (후속 백로그)

- 기관 신청·승인 워크플로(FS 정본) 자체의 PG 이관 — Functions 트리거 강결합, 별도 PR
- `getOrgAdminUserIds`(승인 워크플로 내부) FS 유지
- Firestore users 미러의 완전 제거(setCustomClaims 트리거 재설계 필요) — 장기
- 기관 soft-delete/복구(FS 정본) 이관

## 6. 배포 메모

- API 변경이 핵심 → **Cloud Run 재배포 필요** (`npm run api:build` 선행)
- 프론트 변경 → Hosting 배포
- Firestore rules 변경 없음, 마이그레이션 없음 (스키마 무변경)
- S1은 배포 전까지 운영에 열려 있는 취약점 — 배포 우선순위 높음
