# 다음 기능 결정 — 갭 표 (2026-09-12)

3차 라운드 W3 산출물. **읽기 전용 조사다 — 코드를 한 줄도 바꾸지 않았다.**

목적은 "다음에 무엇을 만들까"를 표 두 개 보고 고를 수 있게 하는 것이다. 기준 커밋은 `38cbf7f`.

---

## 1. 로드맵 갭 — M5 · M6 · M7

설계 정본은 [2026-05-22-domain-expansion.md](2026-05-22-domain-expansion.md)이고 7차 인터뷰까지 들어 있다.
현재 스키마(`api/prisma/schema.prisma`)는 **모델 18개 · enum 12개**다.

### 한눈에

| 마일스톤 | 설계 모델 | 현존 | 설계 라우트 | 현존 | 설계 컴포넌트 | 현존 |
|---|---:|---:|---:|---:|---:|---:|
| **M5** 운영일지 + 결재 | 3 | **0** | 5 | **0** | 7 | **0** |
| **M6** 알림·공지·목표 | 7 | **0** | 10 | **1 부분** | 7 | **1 부분** |
| **M7** 감사로그 + 온보딩 | 1 (+필드 1) | **1 부분** | 2 | **0** | 2 | **0** |

모델 11개 중 존재하는 것은 `AuditLog` 하나뿐이고, 그것도 M7 설계와 범위가 다르다(아래).

### M5 — 운영일지(DailyOperationLog) + 결재 워크플로

| 항목 | 설계 | 현재 |
|---|---|---|
| 모델 | `DailyOperationLog`, `ApprovalStep`, `OperationLogTemplate` | **셋 다 없음** |
| Category 필드 | `requiresOperationLog`, `operationLogTemplateId`, `approvalChainOverride` | **셋 다 없음** (grep 0건) |
| Organization 필드 | `defaultApprovalChain Json` | **없음** |
| User 필드 | `position String?` (직급 — 결재 단계 매핑용) | **없음** |
| 라우트 | `/api/operation-logs` CRUD + submit·approve·reject, `POST /api/uploads/photo` | **없음** |
| 컴포넌트 | OperationLogTemplateManager, DailyOperationLogForm, DailyOperationLogReport, ApprovalQueue, ApprovalChainSettings, PhotoUploader, DynamicFormRenderer | **없음** |

**남은 것: 전부.** 설계는 마일스톤 배치까지 적혀 있다("M2에 모델만, M5에 UI+워크플로") — 그 M2 모델 단계조차 들어오지 않았다.

**낡았을 가능성이 있는 결정**

- 설계 도중 방향이 한 번 바뀌었다. 고정 필드(`menu`·`photoUrls`·`staffNote` …) 안을 **폐기**하고 `OperationLogTemplate.fieldsDef` + `customValues Json`으로 통일하기로 했다. 문서에 두 안이 같이 남아 있으니 착수 시 **후자만** 읽어야 한다.
- 급식 운영일지는 지금 **Firestore `mealServiceLogs`에 있다**(`src/lib/firestore/mealServiceLogs.ts`, 화면 `employee/NutritionistLogListPage.tsx`). M5는 사실상 그 도메인의 PG 이관 + 결재 추가다. **W6의 Firestore 종결 조사와 범위가 겹친다** — 따로 하면 같은 데이터를 두 번 옮긴다.
- 사진 업로드가 Cloud Storage 직접 업로드다. Storage 규칙·수명주기(`.agent/workflows/storage-lifecycle.md`)와 맞물린다.

### M6 — 알림 · 공지 · 목표

| 항목 | 설계 | 현재 |
|---|---|---|
| `Notification` 모델 | PG 테이블 (userId·type·title·body·link·isRead) | **없음.** 인앱 알림은 **Firestore `notifications` 컬렉션**에 있다 |
| `UserDeviceToken` 모델 | PG 테이블 | **없음.** FCM 토큰은 이미 **PG User로 이관**됐다(`POST /api/users/fcm-token`) |
| `Announcement`·`AnnouncementRead` | PG 테이블 2개 | **없음.** 대신 `POST /api/notifications/admin-notice`가 기관 전체 공지를 **인앱(Firestore)+푸시**로 보낸다 — 읽음 추적·대상 지정·기간 없음 |
| `Goal`·`TeamGoal`·`UserGoal` | PG 테이블 3개 | **셋 다 없음.** `Category.targetCount`·`targetUniquePeople`·`targetTotalPeople`가 **그대로 남아 있다**(설계는 drop 예정이라 했다) |
| 라우트 | 10개 | `admin-notice` 1개만. 나머지 9개 없음 |
| 컴포넌트 | 7개 | `common/NotificationBell.tsx` 1개(Firestore 직접 구독) |

**남은 것: 공지 체계 전부 + 목표 3종 전부 + 알림의 PG 이관.**

**낡았을 가능성이 있는 결정 — 이 마일스톤이 가장 많이 낡았다**

- 설계는 "알림 = 새 PG 모델"을 전제한다. 그 뒤 **FCM 토큰만 PG로 옮기고 인앱 이력은 Firestore에 남긴** 하이브리드가 됐다. M6를 설계대로 하면 **알림 저장소를 세 번째로 바꾸는** 셈이다. W6 조사 결과와 반드시 함께 읽어야 한다.
- `admin-notice`가 이미 "공지"의 최소 형태를 하고 있다. M6의 `Announcement`는 그 위에 **대상 지정·기간·읽음 추적**을 얹는 것이다 — 처음부터 만드는 게 아니다.
- 목표(Goal)는 `Category`의 세 필드를 **drop**하도록 설계됐다. 그 필드를 읽는 화면이 지금 있으므로 마이그레이션이 딸린다.

### M7 — 감사 로그 + 온보딩

| 항목 | 설계 (M7) | 현재 (2차 감사 W10 구현) |
|---|---|---|
| 모델 | `AuditLog` | **있다** |
| 행위자 | `userId User FK?` | `actorUid`·`actorName`·`actorEmail` **비정규화** — 사용자가 지워져도 기록이 남게 |
| action | enum 10종: CREATE/READ/UPDATE/DELETE/LOGIN/LOGOUT/EXPORT/APPROVE/REJECT/PII_VIEW | enum **6종**: PERFORMANCE_BULK_DELETE · CLIENT_PII_EXPORT · USER_ROLE_CHANGE · ORGANIZATION_DECISION · CLIENT_BULK_CREATE · CLIENT_MERGE |
| 대상 | `resourceType` + `resourceId` | `targetType` + `targetId` + **`targetCount`**(일괄 작업용) |
| 범위 | 쓰기 전수 → PII_VIEW → **일반 READ까지 전수** | **고위험 6종만** 명시 호출 |
| `ipAddress`·`userAgent` | 있음 | **없음** |
| 조회 화면 AuditLogViewer | 필터·CSV·페이지네이션 | **없음** |
| 온보딩 `GET /api/onboarding/status` | 8항목 derived | **없음** |
| `User.onboardingDismissed` | 필드 추가 | **없음** |

**설계와 구현이 의도적으로 다르다.** W10은 "무엇을 기록할 가치가 있나"를 좁게 잡았고(고위험 6종), 설계는 전수 기록 + 파티셔닝을 전제했다. **설계 쪽이 더 무겁고, 그 부하를 감당할 근거는 아직 없다.**

**남은 것**: 감사 로그 **조회 화면**(지금은 DB를 직접 봐야 읽을 수 있다), 온보딩 체크리스트 전부.

### 참고 — 7차 인터뷰(통계·BI)는 상당 부분 들어와 있다

M5~M7과 달리 BI는 진척이 있다. 라우트 `GET /api/statistics/{by-category, by-client/:id, by-age, performance-overview, members, activity-monitor}` 6개와 화면 `admin/statistics/{Category,Client,Age,Graph}StatsTab.tsx` 4개가 있다. 갭 표에서 제외한 이유다.

---

## 2. E2E 공백

`e2e/` 스펙 **15개**. 최신 야간 실행(run 34638613895): **70건 중 59 통과 · 10 skip.**

### 스펙별 실제 커버리지

| 스펙 | 테스트 | 무엇을 보는가 | 로그인 필요 |
|---|---:|---|---|
| `landing.spec.ts` | 9 | 랜딩 섹션 렌더·CTA 이동 | ✗ |
| `org-application.spec.ts` | 7 | 기관 신청 폼 검증·포맷·차단 | ✗ |
| `terms-privacy.spec.ts` | 7 | 약관·개인정보 페이지와 링크 | ✗ |
| `accessibility-advanced.spec.ts` | 5 | **axe-core 위반 0 (하드 게이트)** + aria·키보드·lang | ✗ |
| `accessibility.spec.ts` | 4 | h1·alt·버튼 텍스트·label | ✗ |
| `login.spec.ts` | 4 | 로그인 페이지 렌더 | ✗ |
| `navigation.spec.ts` | 3 | 루트 리다이렉트·404·manifest | ✗ |
| `performance.spec.ts` | 3 | 로드 5초·메타 태그·SW 등록 | ✗ |
| `responsive.spec.ts` | 3 | 모바일·태블릿 랜딩 | ✗ |
| **`authenticated-flows.spec.ts`** | **3** | **이용자 등록·검색 / 개별 실적 입력 / 역할 차단** | **✓** |
| `auth-guard.spec.ts` | 2 | 미인증 보호 라우트 리다이렉트 | ✗ |
| `core-workflows.spec.ts` | 2 | 진입 스모크 | ✗ |
| `error-recovery.spec.ts` | 2 | 403 토스트·404 폴백 | ✗ |
| `offline-pwa.spec.ts` | 2 | SW 등록·manifest 필드 | ✗ |
| `theme-toggle.spec.ts` | 2 | 다크 모드 토글·배경색 | ✗ |

### 가장 큰 공백은 "없는 테스트"가 아니라 **있는데 안 도는 테스트**다

핵심 업무를 지나는 유일한 스펙 `authenticated-flows.spec.ts`가 **CI·야간 어디서도 돌지 않는다.**

```
playwright.config.js
  const hasAuthEnv = !!process.env.E2E_API_BASE;
  { name: 'authenticated', dependencies: hasAuthEnv ? ['setup'] : [] }

authenticated-flows.spec.ts
  test.skip(!API_BASE, 'E2E_API_BASE 미설정 — 로컬 API·테스트 DB가 필요하다');

.github/workflows/nightly.yml:85
  run: npx playwright test        ← E2E_API_BASE 없음
```

야간 결과의 `10 skipped`가 이것이다. **로컬에서 손으로 환경을 세워야만 도는 상태**이고, 그 사실이 워크플로 어디에도 표시되지 않는다.

E2E 점수가 2차 감사 최저(4.5)였던 이유이기도 하다 — 새 테스트를 아무리 써도 이 배선이 없으면 CI에서 0건이다.

### 핵심 업무 흐름별 공백

| 흐름 | E2E | 비고 |
|---|---|---|
| INDIVIDUAL 실적 입력 | **△ 있으나 skip** | `authenticated-flows` |
| ATTENDANCE 출석부 일괄 | ✗ | 시드에 leaf 1 + 이용자 2 + 명단 2가 이미 있어 **바로 쓸 수 있다** |
| AGGREGATE 집계 | ✗ | |
| PARTNER 단체 협력 | ✗ | 시드에 단체 없음 — 추가 필요 |
| STAFF 직원 대상 | ✗ | 시드에 isInternal leaf 없음 — 추가 필요 |
| 이용자 등록 | **△ 있으나 skip** | |
| **이용자 중복 확인창** | ✗ | 현장 제보 4건 중 하나가 여기였다 |
| 통계 화면 | ✗ | 라우트 6개·탭 4개가 전부 미검증 |
| 내보내기(Excel) | ✗ | |
| 상담 기록 | ✗ | |

### 채우려면 무엇이 필요한가

**인증 픽스처는 이미 있다.** `e2e/auth.setup.ts`가 Firebase Auth 에뮬레이터에 계정을 만들고 ID 토큰을 파일로 남긴다. 역할은 커스텀 클레임이 아니라 **PG의 User 행**에서 오므로 시드 UID와 맞추는 것만으로 충분하다.

**시드도 이미 있다.** `api/src/lib/seed.ts`(131줄, 멱등)가 기관 1 · 사용자 3(admin·employee·nutritionist) · 관항목 root+leaf · 이용자 2 · 명단 2를 만든다.

**빠진 것은 배선 하나뿐이다** — 야간(또는 CI)에서 PostgreSQL + Auth 에뮬레이터 + API를 띄우고 `E2E_API_BASE`를 넘기는 것. CI의 api 잡이 이미 `postgres:16` 서비스 컨테이너를 띄우고 있으므로 **같은 방식을 야간에 옮기면 된다.**

주의: 현재 방식은 **API 레벨**이다(브라우저 UI가 아니라 토큰으로 API를 두드린다). 유일한 로그인 경로가 Google 팝업이라 세션을 안정적으로 만들 수 없어서다. 통계 화면·중복 확인창 같은 **DOM 검증은 이 방식으로 못 덮는다** — 그건 별개 과제다.

---

## 3. 추천

**E2E 배선부터 고친다. 그다음 M5를 W6 결과와 함께 본다.**

**왜 E2E 배선이 먼저인가.** 지금 상태는 "테스트를 안 썼다"가 아니라 **"쓴 테스트가 안 돈다"**이다. 이 배선 없이 M5~M7 중 무엇을 만들든 그 기능의 E2E도 똑같이 안 돈다 — 즉 다음 기능을 만들수록 미검증 면적이 함께 는다. 반대로 배선 하나를 고치면 이미 쓰인 3건이 즉시 살아나고, 5유형·중복 확인창 같은 공백을 **추가 인프라 없이** 채울 수 있다. 필요한 재료(인증 픽스처·시드·PostgreSQL 서비스 컨테이너)가 **전부 이미 저장소에 있다**는 점이 결정적이다. 기능 하나를 만드는 것보다 작고, 그 뒤 모든 기능의 값을 올린다.

**그다음이 M5인 이유.** 현장 요구가 가장 구체적이고(밑반찬·경로식당 운영일지는 이미 종이/시트로 돌아간다), 급식 운영일지가 지금 Firestore에 있어 **W6의 Firestore 종결 조사와 범위가 겹친다.** 둘을 따로 하면 같은 데이터를 두 번 옮긴다. **W6 산출물을 보고 M5와 묶을지 정하는 것이 맞다.**

**M6는 지금 착수하기에 가장 위험하다.** 설계가 전제한 "알림 = 새 PG 모델"이 이미 한 번 어긋났고(FCM 토큰만 PG로, 인앱 이력은 Firestore), 설계대로 하면 저장소를 세 번째로 바꾼다. W6 결론 없이 손대면 안 된다.

**M7은 절반이 이미 다른 형태로 있다.** 남은 것 중 값이 분명한 것은 **감사 로그 조회 화면** 하나다(지금은 DB를 직접 봐야 읽을 수 있다). 작고 독립적이라 다른 웨이브 사이에 끼워 넣기 좋다.

---

## 4. 이 문서에서 하지 않은 것

- 구현을 시작하지 않았다. 코드 diff 0.
- 인터뷰 결정을 뒤집지 않았다. **낡았을 가능성만 표시**했고, 판단은 착수 시점에 한다.
- 통계·BI(7차 인터뷰)는 상당 부분 구현돼 있어 갭 표에서 뺐다.
- E2E를 실제로 고치지 않았다 — 배선 수정은 nightly 워크플로 변경이라 별도 승인이 필요하다.
