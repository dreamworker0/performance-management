# CLAUDE.md

사회복지관 실적관리 프로그램(`performance-management`) — 사회복지관·비영리단체용 실적 관리 PWA. 작업할 때 알아야 할 핵심만 정리한다.

> **에이전트 행동 헌법(Don'ts D7~D21·자동 교정 루프·충돌 해소 원칙)은 아래 import로 함께 로드된다.** Claude Code는 `CLAUDE.md`만 자동으로 읽으므로, 이 줄이 없으면 헌법이 한 번도 읽히지 않는다. 도메인 규칙이 양쪽에 겹치면 헌법이 우선한다.

@.agent/agents.md

## 스택 & 환경

**프론트엔드**
- React 19 + Vite 8 + TypeScript / TailwindCSS v4 / Zustand / PWA
- Firebase Auth(로그인) / Sentry

**백엔드 — 의도적 하이브리드**
1. **신규 도메인 API** (`api/` 디렉토리) — Cloud Run + Express + Prisma + Cloud SQL(PostgreSQL 16)
   - 이용자(Client), 사업(Category 트리), 단체(Partner), 실적(PerformanceRecord 5유형), 출석부(Enrollment), 상담(Counseling)
2. **레거시 / 사이드이펙트** (`functions/` 디렉토리) — Cloud Functions (Node.js 22, asia-northeast3)
   - 신청·승인 알림(이메일·알림톡·디스코드), OCR, 공휴일 동기화, Firestore 백업·야간 배치, AI 질의·외부 API 헬스체크
   - **가입·승인 워크플로와 Custom Claims 설정은 Cloud Run에 있다**(2026-07-06 이관). **FCM 발송도 Cloud Run**이다(`api/src/lib/notification.ts`) — `functions/`에는 messaging 코드가 한 줄도 없다. 실제 목록은 항상 `functions/src/index.ts`가 정본이다
3. **저장소**
   - PostgreSQL (Cloud SQL `perfmgmt-prod`, asia-northeast3 서울): 신규 도메인(실적·이용자·사업·단체). 2026-12-26 Neon(싱가포르)에서 옮겼다 — 저장소 변수 `CLOUDSQL_INSTANCE`가 스위치이고 **지우면 다음 배포가 옛 Neon을 본다**
   - Firestore: 기관 신청서·승인 워크플로(서버 미러) — 화면은 Firestore를 읽지 않는다
     — 피드백·슈퍼관리자 대시보드 집계·FCM 토큰(`users.fcmToken`)·직원 사전 등록(2026-10-14)·급식 운영일지(2026-10-15)·공휴일 캐시·인앱 알림(2026-10-16)은 PG로 이관 완료([docs/FIRESTORE_BOUNDARY.md](docs/FIRESTORE_BOUNDARY.md))
     — 프론트의 Firestore SDK는 걷어냈다(2026-10-16 A5 — `firebase-db` 청크 gzip 약 153KB → 8KB, Storage만 남음). 서버 미러를 끊는 데 무엇이 드는지는 [docs/plans/2026-09-12-firestore-exit-plan.md](docs/plans/2026-09-12-firestore-exit-plan.md)

**배포**
- Firebase Hosting → `/api/*` 요청은 Cloud Run `performance-management-api` 서비스로 rewrite
- Cloud Run은 asia-northeast3 (서울)
- Cloud Functions / Firestore Rules / Storage Rules 는 `firebase deploy` 로 별도 배포

**환경 제약**
- **Node 22 LTS 권장** (Functions·Cloud Run 런타임과 일치). `fnm use 22` 후 작업. 과거 Node 24에서 발생하던 Rollup 빌드 실패는 Vite 8 전환으로 해소됨(Node 24 빌드 가능).
- API 환경변수: 민감값(`DATABASE_URL` — 시크릿 이름은 `DATABASE_URL_CLOUDSQL`, `KAKAO_REST_API_KEY`, `SENTRY_DSN_API`, `PII_ENCRYPTION_KEY`, `HOLIDAY_API_KEY`)은 Secret Manager 시크릿 참조, 비민감값(`FIREBASE_PROJECT_ID`, `CORS_ORIGINS`, `SA_TEST_ORG_ID`)은 평문 env-vars
  - `SA_TEST_ORG_ID`: 슈퍼관리자 체험 모드가 쓰는 **데모 기관** id. 없으면 체험 모드는 503으로 닫힌다(실제 기관 데이터를 열지 않는다). 체험 모드는 조회만 한다. 설정 방법은 [.agent/workflows/cloud-run-deploy.md](.agent/workflows/cloud-run-deploy.md) 환경변수 표
  - `HOLIDAY_API_KEY`는 `/api/holiday` (옛 중계)와 `/api/holidays`(PG 공휴일 캐시)가 사용. Functions·Cloud Run 양쪽에 모두 필요(알림톡 공휴일 판단은 Functions, 공휴일 캐시는 Cloud Run).
- `PII_ENCRYPTION_KEY`: 이용자 연락처·주소 AES-256-GCM 암호화 키 (`api/src/lib/pii.ts`). **분실 시 암호문 복구 불가** — Secret Manager가 원본.
- Functions 환경변수: `GEMINI_API_KEY`, `EMAILJS_*`, `HOLIDAY_API_KEY`, `ALIMTALK_PROXY_*`

## 명령어

| 명령 | 용도 |
|---|---|
| `npm run dev` | 프론트엔드 개발 서버 (localhost:5173) |
| `npm run api:dev` | API 개발 서버 (api/ 폴더, localhost:8080) |
| `npx firebase emulators:start` | Firebase 로컬 에뮬레이터 서버 구동 (Auth: 9099) |
| `npm run build` | 프론트엔드 프로덕션 빌드 |
| `npm run api:db:migrate` | Prisma 마이그레이션 (개발) |
| `npm run api:db:studio` | Prisma Studio (DB 시각화) |
| `npm run type-check` | `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm test` | Vitest 단위 |
| `npm run test:e2e` | Playwright |
| `npm run audit` | 보안 감사 |
| `gh pr merge <번호> --squash --delete-branch` | **프로덕션 배포 (1차 경로)** — `master`는 보호돼 있어 PR로만 바꾼다(직접 push 불가, CI 통과 필수). 머지하면 CI 검증 후 Hosting+Functions+Rules 자동 배포. **Cloud Run API도 CI 성공 시 자동 배포된다**(2026-09-04~) — 단 `api/`가 실제로 바뀐 경우에만, 그리고 운영에 미적용 Prisma 마이그레이션이 섞이면 `migration-guard`가 자동 경로를 끊고 수동 순서를 요구한다. 수동·비상 경로는 [.agent/workflows/cloud-run-deploy.md](.agent/workflows/cloud-run-deploy.md), 모니터링·롤백은 [.agent/workflows/push-deploy.md](.agent/workflows/push-deploy.md) |
| `firebase deploy --only hosting` | 프론트엔드 수동 배포 (비상용) |

> **새 세션·새 워크트리라면 먼저** [.agent/workflows/setup.md §5](.agent/workflows/setup.md)를 본다. `node_modules`가 **루트·api·functions 세 곳** 다 필요하고, `npm run build`는 `.env`, E2E는 Playwright 브라우저, 규칙 테스트는 Java가 있어야 한다. 루트만 설치하면 `cd api && npx vitest run`부터 막힌다.

### 로그인 환경 스위치
* `.env.local`의 `VITE_USE_EMULATOR=false` (기본값): 실제 구글 로그인으로 테스트
* `.env.local`의 `VITE_USE_EMULATOR=true`: 로컬 가상 에뮬레이터(`npx firebase emulators:start`)로 테스트

## 디렉토리 컨벤션

**프론트엔드**
- `src/components/` — 역할별 분리: `auth/`, `superAdmin/`, `admin/`, `employee/`, `common/`
- `src/lib/api/` — Cloud Run API 클라이언트. `index.ts`를 통해 export. 신규 도메인(실적·이용자·사업)은 **반드시 여기**를 통한다.
- `src/types/` — 도메인별 타입. 신규 5유형 실적은 `types/performance.ts`, 상담은 `types/records.ts`. (Program/Meal/Visit 타입과 그 API 클라이언트는 M3에서 모델이 삭제되며 함께 제거됐다.)
- `src/hooks/` — 비즈니스 로직을 컴포넌트에서 분리
  - 조회 훅의 `loading`·`error`·`refresh` 뼈대는 [src/hooks/useAsyncData.ts](src/hooks/useAsyncData.ts)를 쓴다. 언마운트 뒤 setState 없음 · 경쟁 응답은 마지막 요청만 반영 · `refresh()`가 옛 값을 되살리지 않음 세 가지를 보장한다. **캐시가 아니다** — 캐시와 무효화는 `apiFetch`의 `invalidateApiPath()` 한 곳이 정본이다.
- `src/store/` — Zustand 글로벌 UI 상태 (테마, Toast, 모달). 도메인 데이터는 Zustand에 넣지 않는다.
- `scripts/` — 일회성/운영 스크립트 (`tsx`로 실행)

**백엔드 — Cloud Run (`api/`)**
- `api/prisma/schema.prisma` — DB 스키마 정의. 테이블 변경은 반드시 여기서 시작.
- `api/src/routes/` — 도메인별 라우터. 새 라우트는 `routes/index.ts`에 등록 필수. **라우터는 게이트·파싱·호출·응답만 한다** — Prisma를 직접 부르지 않는다.
- `api/src/services/` — 도메인 로직. Prisma 접근은 전부 여기. 관례: `organizationId`를 **첫 인자**로 받고, 4xx·5xx는 `{ status, message }`로 throw한다(라우터가 같은 형태로 되돌린다). 슈퍼관리자 전용 서비스는 `api/src/__tests__/orgIsolation.test.ts`의 예외 목록에 등록해야 정적 검사를 통과한다.
- `api/src/middleware/auth.ts` — Firebase Auth 토큰 검증 + `organizationId` 주입 + 역할 게이트
- `api/src/lib/prisma.ts` — Prisma 클라이언트 싱글톤

**백엔드 — Cloud Functions (`functions/`)**
- `functions/src/index.ts` — 모든 함수 export 진입점. 신규 함수는 여기 등록 필수.
- 사이드이펙트성 작업 전용: OCR(`ocrDocument`), 신청 알림(`notifyNewApplication`), 알림(`sendApprovalEmail`, `sendRejectionEmail`, `sendManualApprovalAlimtalk`, `sendBulkReminder`, `sendInactiveOrgAlimtalkScheduled`), 배치(`backupFirestore`, `dailyNightlyBatch`, `scheduledDiscordBriefing`), 기타(`askAI`, `apiHealthCheck`). 총 12개. (`syncHolidaysScheduled`·`holidayProxy`는 2026-10-16 폐기 — 공휴일은 Cloud Run `/api/holidays`)
- 가입 흐름은 Cloud Run으로 이관됐다 — `joinOrganization`·`setCustomClaims`·`autoVerifyDocument` 함수는 존재하지 않는다(클레임은 API가 쓰기 시점에 직접 설정). 실제 목록은 항상 `functions/src/index.ts`가 정본.
- 비즈니스 CRUD는 Cloud Run으로 보낸다. 새 도메인 데이터를 Functions에서 직접 다루지 않는다.

## 절대 규칙

1. **`organizationId` 격리 필수** — 모든 DB 쿼리는 `organizationId` 조건 포함. 누락 시 타 기관 데이터 노출. 예외는 `superAdmin` 전용 엔드포인트뿐.
2. **Prisma 운영 migration·API 배포 분리** — `.github/workflows/deploy-api.yml`에서 한 run에 하나의 operation만 실행한다. additive 변경은 `migrate_only` → `deploy_only`, 파괴적 변경은 `deploy_only` → `/health/ready`·트래픽 확인 → 별도 `migrate_only` 순서를 따른다.
3. **새 API 라우트는 `api/src/routes/index.ts`에 등록** — 등록하지 않으면 Cloud Run에 노출되지 않는다.
4. **커밋 메시지는 한국어 + Conventional Commits** — `feat:`, `fix:`, `chore:`, `refactor:`. commitlint로 강제됨.
5. **민감 정보 금지** — `.env`/`.env.local`, `DATABASE_URL`은 절대 커밋·노출 금지.
6. **API 클라이언트는 `src/lib/api/`만 사용** — 컴포넌트에서 `fetch` 직접 호출 금지. `apiFetch` 래퍼 사용.
7. **프론트는 Firestore를 쓰지 않는다** — 2026-10-16(A5)로 `firebase/firestore`·`src/lib/firestore/`를 걷어냈다. 데이터는 전부 `src/lib/api/`의 Cloud Run API로 읽고 쓴다. 다시 들이면 로그인 사용자가 매 세션 받던 청크(gzip 약 146KB)가 되살아나므로 ESLint GUARD-4가 `src/` 전체에서 막는다. Firestore에 남은 서버 미러(`organizations` 등)는 API·Functions가 admin SDK로 다룬다. 경계는 [docs/FIRESTORE_BOUNDARY.md](docs/FIRESTORE_BOUNDARY.md).
8. **새 Prisma 마이그레이션은 멱등하게 쓴다** — `ADD/DROP COLUMN`, `CREATE/DROP TABLE`, `CREATE/DROP INDEX`는 `IF NOT EXISTS`/`IF EXISTS`로, 문법이 없는 `CREATE TYPE`·`ADD CONSTRAINT`는 `DO $$` 블록으로 감싼다. `scripts/check-migration-ddl.ts`가 CI에서 강제한다(기존 27개는 동결). **`prisma migrate dev` 생성물은 가드를 붙이지 않으므로 손으로 고쳐야 한다.** 이유: 운영 `_prisma_migrations`에 롤백 처리된 실패가 5건 있고 그중 하나가 42701(duplicate_column)이다 — 실패한 마이그레이션은 이후 전부를 막는다.
9. **고위험 행위는 감사 로그를 남긴다** — 실적 일괄 삭제·이용자 PII 내보내기·권한 변경·기관 승인/거절·이용자 일괄 등록 5종. `api/src/services/auditLogService.ts`의 `recordAudit`을 본 작업 성공 뒤에 부른다(throw하지 않는다). **`metadata`에 PII 원문 금지** — `api/src/__tests__/auditLog.test.ts`가 호출부를 정적으로 검사한다.
10. **모달 오버레이는 `useDialog`를 붙인다** — `fixed inset-0`로 대화상자를 직접 그릴 때 [src/hooks/useDialog.ts](src/hooks/useDialog.ts)가 `role="dialog"`·`aria-modal`·Escape·포커스 트랩·포커스 복원·배경 스크롤 잠금을 준다. 새 모달은 공용 [Modal](src/components/common/Modal.tsx) 프리미티브를 우선 쓰고, 배경·애니메이션이 달라 못 쓸 때만 훅을 직접 붙인다. `src/__tests__/hooks/useDialog.test.tsx`가 모든 `fixed inset-0` 오버레이를 정적으로 검사한다(모달이 아닌 것은 그 파일의 예외 목록에 이유와 함께 적는다).

## 실적 모델 (5유형 통합)

신규 도메인의 모든 실적은 단일 `PerformanceRecord` 테이블에 5유형으로 저장한다 (`api/prisma/schema.prisma:RecordType`).

| 유형 | 의미 | 식별 필드 |
|---|---|---|
| `INDIVIDUAL` | 개별 실적 (1줄씩) | `clientId` |
| `ATTENDANCE` | 출석부 일괄 (사업별 등록 명단 기반 체크) | `clientId` + `ProgramEnrollment` |
| `AGGREGATE` | 집계 (캠페인·후원) | freeMale/freeFemale/paidMale/paidFemale 카운트 |
| `PARTNER` | 단체 협력 | `partnerId` + `headCount` |
| `STAFF` | 직원 대상 (isInternal leaf 한정) | `participantUserId` |

| 도메인 | API 엔드포인트 |
|---|---|
| 사업(관항목) 트리 | `GET/POST/PUT /api/categories` |
| 이용자 | `GET/POST/PUT /api/clients` |
| 단체 | `GET/POST /api/partners` |
| 사업별 등록 명단 | `GET/POST /api/enrollments` |
| 실적 5유형 통합 | `GET/POST/PATCH/DELETE /api/performance-records` |
| 상담 (별도 도메인) | `GET/POST /api/counseling` |
| 마스터(행정동·장애·소득 등) | `/api/master/*` |
| 임포트/내보내기 | `/api/import`, `/api/exports` |

## 자주 하는 작업

| 작업 | 참고 |
|---|---|
| 새 실적 필드 추가 | `api/prisma/schema.prisma` 수정 → 마이그레이션 → `src/types/performance.ts` 타입 업데이트 → API 라우트 수정 |
| 새 API 엔드포인트 추가 | [.agent/skills/add-api-route/SKILL.md](.agent/skills/add-api-route/SKILL.md) |
| 커스텀 훅 추가 | [.agent/skills/add-hook/SKILL.md](.agent/skills/add-hook/SKILL.md) |
| 컴포넌트 추가 | [.agent/skills/add-component/SKILL.md](.agent/skills/add-component/SKILL.md) |
| Excel 내보내기 | [.agent/skills/add-excel-export/SKILL.md](.agent/skills/add-excel-export/SKILL.md) |
| 이메일 알림 | [.agent/skills/add-email-notification/SKILL.md](.agent/skills/add-email-notification/SKILL.md) |
| PWA / 모바일 가이드 | [.agent/rules/pwa-mobile-first.md](.agent/rules/pwa-mobile-first.md) |
| 다크모드 점검 | [.agent/skills/dark-mode-audit/SKILL.md](.agent/skills/dark-mode-audit/SKILL.md) |
| 좌측 목록 + 우측 상세 패널 디자인 | [.agent/skills/detail-panel-pattern/SKILL.md](.agent/skills/detail-panel-pattern/SKILL.md) (Claude Code는 `.claude/skills/` 포인터로 자동 발동) |
| 한국어 문구 다듬기 | [.agent/skills/humanize-korean/SKILL.md](.agent/skills/humanize-korean/SKILL.md) |
| 테스트 작성 | [.agent/skills/write-test/SKILL.md](.agent/skills/write-test/SKILL.md) |
| 개인정보(연락처·주소) 필드 작업 | [.agent/rules/pii-encryption.md](.agent/rules/pii-encryption.md) — raw 쿼리·DB 검색 제약 필독 |
| 배포 문제 진단 | [.agent/workflows/push-deploy.md](.agent/workflows/push-deploy.md) (자동배포), [.agent/skills/troubleshoot-deployment/SKILL.md](.agent/skills/troubleshoot-deployment/SKILL.md) |
| 보안 감사 | [.claude/skills/cso/SKILL.md](.claude/skills/cso/SKILL.md) — `/cso`. organizationId 격리·PII 암호화·시크릿·Auth·Firestore 규칙·OWASP. 읽기 전용 (Claude Code 전용) |
| 디자인 계획 리뷰 | [.claude/skills/plan-design-review/SKILL.md](.claude/skills/plan-design-review/SKILL.md) — `/plan-design-review`. 구현 전 UI/UX 설계 7차원 0-10 평가 (Claude Code 전용) |

자동 발동되는 스킬:
- **`pre-deploy-check`** — 배포 전 점검 루틴 (Claude Code 전용, `.claude/skills/`)
- **`sentry-noise-filter`** — Sentry 노이즈 에러 필터 추가 (Claude Code 전용, `.claude/skills/`)
- **`detail-panel-pattern`**·**`write-test`**·**`add-api-route`** — 원본은 `.agent/skills/`, Claude Code에는 `.claude/skills/`의 포인터로 노출. **`.agent/skills/`에만 두면 Claude Code는 발동하지 않는다** — 자동 발동이 필요한 스킬은 포인터를 추가한다

## 테스트 정책

- 단위 테스트(Vitest)는 PR 머지 조건. lint-staged가 변경 파일 관련 테스트 자동 실행.
- 프론트엔드: `src/__tests__/` (Vitest + RTL).
- Cloud Functions: `functions/src/__tests__/` (일부 에뮬레이터 기반).
- Cloud Run API: `api/src/__tests__/` (Vitest + Supertest, 라우트·미들웨어·서비스 커버). 실행은 `cd api && npx vitest run` — 루트 vitest와 별개.
- E2E: `e2e/` (Playwright).
- **CI는 바뀐 영역의 잡만 돈다**(2026-09-12~). `.github/workflows/ci.yml`의 `변경 범위 판별` 잡이 `src/`·`api/`·`functions/`·rules 중 무엇이 바뀌었는지 보고 나머지 잡을 skip한다. 영역을 특정할 수 없는 파일(공용 설정·`package.json`·`.github/` 등)이 하나라도 섞이면 **전부 돈다**(fail-open). 정적 검사·보안 감사는 게이트 밖이라 항상 돈다. 계약은 `src/__tests__/lib/operationsContracts.test.ts`가 지킨다 — 이 워크플로를 고칠 때 그 테스트를 먼저 본다.

## 에러/로깅

- 프론트엔드 Sentry: [src/lib/sentry.ts](src/lib/sentry.ts) — `ignoreErrors` 리스트 + `beforeSend` 훅. 노이즈 에러는 여기에만 추가.
- Cloud Functions Sentry: [functions/src/sentry.ts](functions/src/sentry.ts) — `@sentry/node` 사용.
- Cloud Run API Sentry: [api/src/lib/sentry.ts](api/src/lib/sentry.ts) — `SENTRY_DSN_API` 환경변수로 활성화(운영 설정 완료), 미설정 시 no-op. 5xx만 capture.
- 사용자 메시지 출력은 `react-hot-toast`. `alert()` 금지.
  - 렌더러는 [src/components/common/AppToaster.tsx](src/components/common/AppToaster.tsx)이고 `appEntry.tsx`·`lightEntry.tsx` **양쪽에** 마운트돼야 한다. 하나라도 빠지면 그 경로의 `toast.*` 호출이 화면에 아무것도 띄우지 않고 조용히 사라진다 — 실제로 오랫동안 그 상태였다. 마운트는 계약 테스트가 지킨다.
  - **토스트는 하나뿐이다** (2026-09-05 단일화). 자체 Zustand 토스트(`useToast`·`useToastStore`·`ToastProvider`)는 16개 파일 92곳을 옮기고 삭제했다. 되살아나지 않도록 `src/__tests__/components/AppToaster.test.tsx`의 "토스트 단일화 계약"이 지킨다.
  - 종류별 형태: 성공 `toast.success(msg)` · 실패 `toast.error(msg)` · 경고 `toast(msg, { icon: '⚠️' })` · 안내 `toast(msg, { icon: 'ℹ️' })`.
  - **액션 버튼이 필요하면** `toast((t) => <JSX/>, opts)`로 렌더 함수를 넘긴다. 저장소에 한 곳뿐이다 — [src/hooks/useRetry.tsx](src/hooks/useRetry.tsx)의 "재시도 (N)". 그 파일이 `.ts`가 아니라 `.tsx`이고 제네릭이 `<T,>`로 적힌 이유가 이것이다.
  - 알려진 한계: live region이 토스트마다 생긴다(미리 존재하지 않는다). 고치려다 접은 이유는 [AppToaster.tsx](src/components/common/AppToaster.tsx) 주석에 있다.

## 작업 스타일

- 응답은 한국어. 코드 주석도 한국어.
- 자잘한 정리·리팩토링을 작업에 끼워 넣지 않는다 (사용자가 명시한 변경만).
- 새 파일·문서 생성 전에 기존 파일 편집으로 끝나는지 먼저 확인.
- 배포 후 환경 변경은 `chore:` 커밋으로 별도 분리.
- **버그 수정·검증 가능한 작업은 테스트 먼저** — "버그 고쳐줘"는 "버그를 재현하는 테스트를 먼저 쓰고, 그 테스트를 통과시켜라"로 바꿔서 처리. 명확한 성공 기준이 있을 때만 자율적으로 루프를 돌릴 수 있다.
- **대규모 작업은 배포 파이프라인 점검을 먼저** — 여러 PR짜리 작업을 시작하기 전에 작은 커밋 하나를 실제로 머지해 CI → Deploy → Deploy API 사슬이 **끝까지 초록인지 관측**한다. "될 것이다"가 아니라 본 사실로 확인한다. 막힌 곳이 있으면 그것부터 별도 PR로 고치고 내용 작업을 시작한다.
  - 2026-09-03 전수 감사에서 순서가 반대였다. 감사 본체(PR #94, 파일 130개)를 먼저 머지했는데 Functions 배포가 세 겹으로 막혀 있어(빌드 SA의 `logging.logWriter`·`artifactregistry.writer` 누락, firebase-tools 해시 라벨 함정) **완성된 보안 수정이 전부 배포 뒤에 갇혔다.** 감사 본체는 하루, 배포를 푸는 데 이튿날 다섯 시간이 갔다.
  - 배포 실패를 진단할 때 **실패에 걸린 시간이 첫 분류 신호**다. 초 단위로 죽으면 빌드 내용(컴파일·설치)이 아니라 빌드 실행 환경(IAM·빌더 이미지)이다. "로그가 없다"는 우회할 장애물이 아니라 설명해야 할 상태다 — 로그가 기록되지 않은 것 자체가 증상일 수 있다.
