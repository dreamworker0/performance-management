# 미완 소기능 묶음 (기관 탈퇴 + 관리자 직원 수 배지)

- 작성일: 2026-07-06
- 범위: 프론트 `src/` + 백엔드 `api/`. DB 스키마 변경 없음.
- 성격: TODO 마커로 남아 있던 자족적 소기능 2건 마무리.

## 대상 (조사로 확정)
| # | TODO | 현재 상태 |
|---|---|---|
| A | `AuthGuard.tsx:15` leave-org | 차단 화면 "다른 기관으로 가입" 버튼이 **콘솔 경고만 찍고 로그아웃** — 실제로 org를 안 떠나 재로그인 시 그대로 차단 상태(실질 버그) |
| B | `useAdminBadges.ts` / `AdminLayout.tsx:73` | `NavItem`의 `badge` UI는 있으나 `useAdminBadges()`가 `employeeCount: null` 고정 → 배지 안 뜸 |

## 제외 (이번 범위 밖)
- `useAuth.tsx:203` **orgDeleted**: Postgres `Organization`에 status/삭제 개념·삭제 라우트가 없고(일어나지 않는 시나리오), 기관 상태는 Firestore 레거시와 얽힘 → 데이터 경계 작업으로 분리.
- `App.tsx:11` Firestore→API 사용자설정: 큰 리팩토링.

---

## A. 기관 탈퇴 (leave-org)

### 핵심 제약
차단 화면 버튼은 `disabled`/`resigned` 사용자가 누른다. 그런데 `authenticate` 미들웨어는 이들을 **403**으로 막는다([auth.ts:71](../../api/src/middleware/auth.ts#L71)). 따라서 가입 라우트(`POST /users`, [routes/index.ts:30](../../api/src/routes/index.ts#L30))처럼 **`authenticate` 앞에 `verifyToken`으로** 등록해야 한다.

### 구현
- **백엔드** `api/src/routes/users.ts`: `leaveOrgHandler` export.
  - `req.uid`(verifyToken이 채움)로 사용자 조회, 없으면 404.
  - `organizationId: null, teamId: null`로 update (role은 유지 — 재가입 시 joinOrganization 흐름이 새 org·role 설정). 데이터(생성 실적 등)는 건드리지 않음.
  - 200 반환.
- **라우트 등록** `api/src/routes/index.ts`: `router.patch('/users/leave-org', verifyToken, leaveOrgHandler)`를 `router.use(authenticate)`(33행) **앞**에 추가.
- **프론트** `src/lib/api/users.ts`: `leaveOrg()` → `apiFetch('/users/leave-org', { method: 'PATCH' })`.
- **연동** `src/components/auth/AuthGuard.tsx` `handleTransferOrg`: `await leaveOrg()` 후 `window.location.href = '/invite'`(전체 리로드 → useAuth가 /me 재조회 → org=null → 초대 페이지, 재로그인 불필요).

### 테스트 (백엔드, supertest)
- org 있는 사용자 → PATCH → `user.update`가 `organizationId:null, teamId:null`로 호출됨, 200.
- 존재하지 않는 uid → 404.
- (핸들러는 verifyToken이 주입한 req.uid만 사용 — 라우트 단위 테스트에서 uid stub 주입)

## B. 관리자 직원 수 배지

### 구현
- **`src/hooks/useAdminBadges.ts`**: `getUsers()`(기존 `/users` 목록 API)로 직원 목록을 받아 `employeeCount = length`. 로딩/실패 시 `null`. (관리자 컨텍스트라 권한 OK)
- **`src/components/admin/AdminLayout.tsx`**: `const { employeeCount } = useAdminBadges();` → "직원 관리" 메뉴 항목에 `badge={employeeCount}` 전달.

### 테스트 (프론트, renderHook)
- `getUsers` mock이 N명 반환 → `employeeCount === N`.
- 실패 → `null`, 로딩 종료.

## 완료 기준
- [ ] 차단 사용자가 "다른 기관으로 가입" → org를 실제로 떠나 초대 페이지 진입(재로그인 없이).
- [ ] 관리자 사이드바 "직원 관리"에 직원 수 배지 노출.
- [ ] 신규 테스트 + 프론트 전체 + api 전체 + type-check + lint 통과.
- [ ] leave-org가 `authenticate` 앞에 등록돼 차단 사용자도 호출 가능.

## 범위 밖 (후속)
- orgDeleted 실구현(기관 상태 모델 정리 필요), 관리자 배지의 다른 카운트(대기 신청 등 — Firestore).
