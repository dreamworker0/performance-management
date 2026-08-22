# 📊 사회복지 실적관리 프로그램

사회복지기관·비영리단체를 위한 실적관리 웹 애플리케이션 (PWA)

> **서비스 URL**: https://performance-management-e52ed.web.app

---

## 주요 기능

| 기능 | 설명 |
|------|------|
| 📂 사업(관항목) 관리 | 회계연도별 1~5단계 트리(대/중/소/세목 등), 담당자(강사) 지정, 목표 진척률 |
| 👥 이용자 관리 | 다중 장애 유형, 소득 구분, 행정동 인구통계, PII 분리(`ClientProfile`) |
| 📝 5유형 실적 입력 | 개별 / 출석부 / 집계(캠페인·후원) / 단체 협력 / 직원 대상 — 단일 모델로 통합 |
| 📈 진척률 대시보드 | 사업별 연간·월간 목표 진척률, 유형별 통계 |
| 🤖 AI 기관 인증 | Gemini OCR 기반 고유번호증·사업자등록증 분석 → 자동 승인 워크플로 |
| 📊 통계 & 출력 | 월간·사업별 통계, PDF·Excel 내보내기 |
| 🌙 다크 모드 | 시스템/사용자 설정 기반, 네이티브 입력 폼(`color-scheme`) 대응 |
| 📱 PWA | 홈 화면 설치, 오프라인 캐시(workbox) |

---

## 아키텍처 (하이브리드)

```
┌─────────────────────────────────────────────────────────────┐
│  Frontend (Firebase Hosting)                                │
│  React 19 + Vite 8 + TS + Tailwind + Zustand + workbox PWA  │
└──────┬──────────────────────────────────────────┬───────────┘
       │                                          │
       │ /api/*                                   │ Firestore SDK · onCall
       ▼                                          ▼
┌─────────────────────────┐         ┌──────────────────────────┐
│ Cloud Run               │         │ Cloud Functions          │
│ performance-management- │         │ (asia-northeast3, Node22)│
│ api (Express + Prisma)  │         │                          │
│                         │         │ • OCR (Gemini)           │
│ • Clients               │         │ • 기관 가입·승인 흐름     │
│ • Categories (트리)      │         │ • setCustomClaims        │
│ • Partners              │         │ • 이메일/알림톡/FCM       │
│ • Enrollments           │         │ • Firestore 백업·아카이브 │
│ • PerformanceRecord     │         │ • 공휴일 동기화           │
│ • Counseling            │         └────────┬─────────────────┘
└──────────┬──────────────┘                  │
           │                                 │
           ▼                                 ▼
   ┌───────────────┐                ┌──────────────────┐
   │ Neon          │                │ Firestore        │
   │ PostgreSQL    │                │                  │
   │ (Prisma)      │                │ • 기관 신청/승인 │
   │               │                │ • 공휴일 캐시    │
   │ 신규 도메인:   │                │ • 알림 토큰      │
   │ 실적·이용자·  │                │ • 슈퍼관리자 캐시│
   │ 사업·단체·피드백│                └──────────────────┘
   └───────────────┘
```

**저장소 구분 원칙**
- **PostgreSQL** — 트랜잭션·관계형 무결성이 중요한 신규 도메인(실적·이용자·사업·단체·상담)
- **Firestore** — 기관 가입 워크플로, 알림 토큰, 슈퍼관리자 대시보드 캐시 등 문서형·이벤트 친화 영역
- 두 저장소를 잇는 신규 마이그레이션은 [docs/FIRESTORE_BOUNDARY.md](docs/FIRESTORE_BOUNDARY.md) 결정 표 참고

---

## 기술 스택

| 영역 | 기술 |
|------|------|
| 프론트엔드 | Vite 8 + React 19 + TypeScript + TailwindCSS v4 |
| 상태 관리 | Zustand (글로벌 UI 상태) |
| 인증 | Firebase Auth (Google 로그인) + Custom Claims |
| 신규 도메인 API | Cloud Run (Express + Prisma + Neon PostgreSQL) |
| 사이드이펙트·레거시 | Cloud Functions for Firebase (TypeScript ESM, Node.js 22) |
| 레거시·캐시 저장소 | Cloud Firestore |
| AI/OCR | Gemini API (Cloud Functions 경유) |
| 호스팅 | Firebase Hosting (정적 + `/api/*` Cloud Run rewrite) |
| 모니터링 | Sentry (Frontend + Functions) |
| 알림톡 | 알리고 API + Cafe24 PHP 프록시 |

---

## 사용자 역할

| 역할 | 권한 |
|------|------|
| `superAdmin` | 기관 신청 승인/거절, 기관·사용자 관리, 서비스 대시보드 |
| `admin` | 직원 관리, 사업 관리, 실적 조회/수정/출력, 진척률 분석, 설정 |
| `teamLeader` | (M5에서 권한 매트릭스 활성) 팀 단위 조회·수정 |
| `employee` | 실적 입력, 출석부 관리, 내 입력 실적 조회 |
| `instructor` | 담당 사업(leaf)에 한해 실적 입력 |

---

## 시작하기

### 사전 요구사항

- **Node.js 22 LTS 필수** (Node 24는 Rollup 빌드 실패) — `fnm use 22`
- Firebase CLI (`npm i -g firebase-tools`)
- gcloud CLI (Cloud Run 배포용)
- 로컬 Postgres 또는 Neon PostgreSQL 접근 (API 개발 시)

### 설치

```bash
npm install
cd api && npm install && cd ..
cd functions && npm install && cd ..
```

> **네트워크 요구사항** — 루트 `npm install`은 `registry.npmjs.org` 외에
> **`cdn.sheetjs.com`** 에도 접근할 수 있어야 합니다. SheetJS가 npm 배포를 중단해
> `xlsx`를 CDN tarball로 직접 참조하기 때문입니다(`package.json` 참고).
> 사내망·프록시 허용목록 환경에서는 이 호스트가 막혀 설치 전체가 `403`으로 실패합니다.
> 그런 환경에서는 tarball을 사내 레지스트리에 미러링하거나 `vendor/`에 두고
> `file:` 참조로 바꾸세요. (URL에 버전이 박혀 있어 dependabot 갱신 대상도 아닙니다.)

### 환경변수

**루트 `.env`** (프론트엔드 빌드용)

```env
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=...
VITE_FIREBASE_PROJECT_ID=...
VITE_FIREBASE_STORAGE_BUCKET=...
VITE_FIREBASE_MESSAGING_SENDER_ID=...
VITE_FIREBASE_APP_ID=...
VITE_FIREBASE_VAPID_KEY=...
VITE_SENTRY_DSN=...
VITE_API_URL=/api          # 기본값 /api (Hosting rewrite)
```

**`api/.env`** (Cloud Run API)

```env
DATABASE_URL=postgresql://...
FIREBASE_PROJECT_ID=performance-management-e52ed
CORS_ORIGINS=https://performance-management-e52ed.web.app,http://localhost:5173
KAKAO_REST_API_KEY=...      # 행정동 자동 추론용 (선택)
```

**`functions/.env`** (Cloud Functions)

```env
GEMINI_API_KEY=...
EMAILJS_SERVICE_ID=...
EMAILJS_TEMPLATE_ID=...
EMAILJS_PUBLIC_KEY=...
EMAILJS_PRIVATE_KEY=...
HOLIDAY_API_KEY=...
ALIMTALK_PROXY_URL=...
ALIMTALK_PROXY_TOKEN=...
```

---

## npm 스크립트

| 명령어 | 설명 |
|--------|------|
| `npm run dev` | 프론트엔드 + API 동시 실행 (concurrently) |
| `npm run dev:frontend` | Vite 개발 서버만 (localhost:5173) |
| `npm run api:dev` | Cloud Run API 로컬 실행 (localhost:8080) |
| `npm run api:db:migrate` | Prisma 마이그레이션 적용 (개발) |
| `npm run api:db:studio` | Prisma Studio 실행 |
| `npm run build` | 프로덕션 빌드 (prebuild: SW 설정, postbuild: 번들 크기 검사) |
| `npm run lint` | ESLint |
| `npm run type-check` | `tsc --noEmit` |
| `npm test` | 단위 테스트 (Vitest) |
| `npm run test:e2e` | E2E 테스트 (Playwright) |
| `npm run audit` | 보안 감사 |
| `npm run screenshots` | PWA 스크린샷 생성 |

---

## 배포

```bash
# 1) Node 22 확인
fnm use 22 && node --version

# 2) 프론트엔드 빌드 & 배포
npm run build
firebase deploy --only hosting

# 3) Cloud Functions 배포
firebase deploy --only functions

# 4) 보안 규칙 배포
firebase deploy --only firestore:rules,storage

# 5) Cloud Run API 배포
# GitHub Actions → "Deploy API — Cloud Run" → Run workflow
# operation은 deploy_only 선택
```

> 배포 전 점검은 `pre-deploy-check` 스킬로 자동화. type-check / lint / test / 번들 크기 / 인덱스 / 환경 변수 / CHANGELOG 일괄 확인.
> Prisma 변경이 있으면 [OPERATIONS.md §4.5](OPERATIONS.md)의 additive/파괴적 순서에 따라 별도 `migrate_only` run을 실행한다.

---

## 프로젝트 구조

```
실적관리프로그램/
├── src/                          프론트엔드
│   ├── App.tsx                   역할별 라우팅 + AuthGuard
│   ├── components/
│   │   ├── auth/                 로그인·랜딩·약관·초대코드
│   │   ├── superAdmin/           시스템 관리자 (기관 관리, 서비스 대시보드)
│   │   ├── admin/                기관관리자 (사업·이용자·실적·통계)
│   │   ├── employee/             직원 (모바일 최적화)
│   │   └── common/               공통 (모달, Toast, 에러)
│   ├── hooks/                    커스텀 훅 (비즈니스 로직 분리)
│   ├── lib/
│   │   ├── api/                  Cloud Run API 클라이언트 (신규 도메인)
│   │   ├── firestore/            Firestore 모듈 (레거시 도메인 한정)
│   │   ├── pdf/                  PDF 내보내기
│   │   └── sentry.ts             프론트엔드 Sentry 설정
│   ├── store/                    Zustand (테마, Toast, 모달)
│   └── types/                    도메인 타입
├── api/                          Cloud Run (Express + Prisma)
│   ├── prisma/schema.prisma      PostgreSQL 스키마
│   ├── src/routes/               도메인별 라우터
│   ├── src/middleware/auth.ts    토큰 검증 + 역할 게이트
│   └── src/lib/prisma.ts         Prisma 싱글톤
├── functions/                    Cloud Functions (Node.js 22 ESM)
│   └── src/                      OCR, 가입 흐름, 알림, 배치
├── e2e/                          Playwright E2E
├── docs/                         아키텍처·운영 문서
├── scripts/                      빌드·운영 일회성 스크립트
└── .github/workflows/            CI/CD
```

---

## 주요 Cloud Functions

### 호출형 (onCall)

| 함수명 | 용도 |
|--------|------|
| `ocrDashboard`, `ocrDocument` | Gemini OCR |
| `autoVerifyDocument` (트리거) | 고유번호증 AI 검증 → 자동 승인/거절 |
| `joinOrganization` | 초대 코드 가입 (서버사이드 권한 처리) |
| `setCustomClaims` (트리거) | 사용자 변경 → Firebase Auth Claims 동기화 |
| `disableUser`, `restoreUser` | 사용자 비활성화/복원 |
| `notifyNewApplication` (트리거) | 신규 기관 신청 → 슈퍼관리자 FCM |
| `sendApprovalEmail`, `sendRejectionEmail`, `sendManualApprovalAlimtalk` | 가입 결과 알림 |
| `sendAdminNotice` | 관리자 공지 FCM |
| `generateFeedbackDraft`, `regenerateFeedbackDraft`, `sendFeedbackReply` | 피드백 회신 보조 |
| `askAI` | FAQ·매뉴얼 기반 AI 챗봇 |
| `apiHealthCheck` | 함수 헬스 점검 |

### 스케줄

| 함수명 | 주기 | 용도 |
|--------|------|------|
| `dailyNightlyBatch` | 매일 새벽 | 정리·아카이브·purge 통합 배치 |
| `backupFirestore` | 매일 03:00 | Firestore 백업 → Cloud Storage |
| `syncHolidaysScheduled` | 매월 1일 06:00 KST | 공휴일 캐시 갱신 |
| `computeDashboardStats` | 매시간 | 슈퍼관리자 대시보드 통계 캐싱 |

전체 목록은 [docs/FUNCTIONS_REFERENCE.md](docs/FUNCTIONS_REFERENCE.md) 참고.

---

## 테스트

| 종류 | 위치 | 도구 |
|------|------|------|
| 프론트엔드 단위 | `src/__tests__/` (~19개) | Vitest + RTL |
| Functions 단위 | `functions/src/__tests__/` (~14개) | Vitest |
| E2E | `e2e/` (~16 spec) | Playwright |
| 보안 규칙 | `firestore-rules.test.ts` (산재) | `@firebase/rules-unit-testing` |

---

## 관련 문서

| 문서 | 설명 |
|------|------|
| [CLAUDE.md](CLAUDE.md) | AI 에이전트·신규 기여자용 작업 가이드 |
| [CONTRIBUTING.md](CONTRIBUTING.md) | 개발 참여 가이드 (코딩 컨벤션, PR 규칙, 브랜치 전략) |
| [OPERATIONS.md](OPERATIONS.md) | 운영 매뉴얼 (백업, 장애 대응, 기관 관리) |
| [docs/FIRESTORE_BOUNDARY.md](docs/FIRESTORE_BOUNDARY.md) | Firestore 잔존 모듈 종착지 결정표 |
| [docs/FUNCTIONS_REFERENCE.md](docs/FUNCTIONS_REFERENCE.md) | Cloud Functions API Reference (자동 생성) |
| [docs/walkthrough.md](docs/walkthrough.md) | 화면·기능 둘러보기 |
| [CHANGELOG.md](CHANGELOG.md) | Phase별 변경 이력 |

---

## 라이선스

비공개 프로젝트
