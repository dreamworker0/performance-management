---
description: 실적관리프로그램 GitHub Actions 기반 CI/CD 파이프라인 규칙 및 배포 시나리오별 지침
triggers:
  - ".github/workflows/ 파일을 생성하거나 수정할 때"
  - "CI/CD 파이프라인, GitHub Actions, Dependabot, Sentry 소스맵에 관한 질문"
  - "Node.js 버전 고정, Cloud Functions 빌드 최적화 문의"
---

# 🚀 CI/CD 파이프라인 규칙

이 문서는 실적관리프로그램 프로젝트의 GitHub Actions 워크플로우를 다룰 때 에이전트와 개발자가 준수해야 할 규칙이다.

> **에이전트 발동 조건**: `.github/workflows/` 파일을 생성·수정하거나, GitHub Actions·Dependabot·Sentry 소스맵·Node.js CI 버전과 관련된 요청이 들어올 때 이 파일을 참조한다.

> **핵심 원칙 (2026-06-13~)**: **배포의 1차 경로는 `master` push다.** push만 하면 CI 검증 후 Hosting + Functions + Rules가 자동 배포된다. 수동 배포 워크플로(deploy-functions/hosting/rules.md)는 비상 경로다. 절차는 [workflows/push-deploy.md](../workflows/push-deploy.md) 참고.

---

## 1. 워크플로우 구성

저장소: `dreamworker0/performance-management` (비공개). `.github/workflows/`에 3개 워크플로우가 있다.

1. **`ci.yml` (CI — 린트 · 테스트 · 빌드)**
   - **트리거**: PR 생성 및 `master` 푸시
   - **단계 순서**: Secret scan(gitleaks, `.gitleaks.toml` 허용 목록 적용) → God Component 검사(D20, 800줄 초과 차단) → Lint → Type check → Build → Unit tests(루트) → **API unit tests(`api/`에서 `npm ci` + `prisma generate` + `vitest run` — 루트 vitest와 별개)** → Playwright E2E → 번들 크기 → npm audit
2. **`deploy.yml` (Deploy — 프로덕션 배포)**
   - **트리거**: `master` 푸시 (CI와 병렬 실행)
   - **게이트**: Build → Unit tests → API unit tests → Security audit 통과 후에만 배포 단계 진입
   - **배포**: Hosting(action-hosting-deploy) → Functions + Firestore Rules(`firebase-tools deploy`)
   - **GitHub Secrets**: `ENV_FILE`(루트 .env 내용), `FUNCTIONS_ENV_FILE`, `FIREBASE_SERVICE_ACCOUNT`(firebase-adminsdk SA 키)
3. **`preview.yml` (PR 미리보기)**
   - **트리거**: PR 생성
   - **목적**: 변경 내용을 임시 Firebase Hosting URL로 배포하여 시각적 검증

### 1.1 배포 SA 권한 (재구성 시 필수 목록)
`firebase-adminsdk-fbsvc@...` SA에 부여된 역할: `roles/firebase.admin`, `roles/run.viewer`(hosting의 /api→Cloud Run rewrite 확정에 필요), `roles/cloudscheduler.admin`(스케줄 함수 잡 갱신), 런타임 SA 2개(appspot·compute)에 `roles/iam.serviceAccountUser`. Cloud Billing API 활성화 필요.

> ⚠️ **Cloud Run API(`api/`)는 이 워크플로가 아니라 `.github/workflows/deploy-api.yml`로 나간다** — 다만 같은 CI 성공을 `workflow_run`으로 받아 나란히 도는 두 번째 사슬이므로 자동 배포다(2026-09-04~). `api/`가 실제로 바뀐 경우에만 배포하고, 운영에 미적용 Prisma 마이그레이션이 섞이면 `migration-guard`가 끊는다([workflows/cloud-run-deploy.md](../workflows/cloud-run-deploy.md)). Prisma 운영 migration은 여전히 수동 `migrate_only` run 전용이며, 변경 호환성에 따라 두 operation의 순서를 명시적으로 선택한다.

---

## 2. 배포 및 의존성 환경

### 2.1 Node.js 버전 고정
- **모든 환경(로컬, CI)에서 Node.js 22를 고정 사용한다.**
- 런타임(Functions·Cloud Run)이 Node 22이므로 로컬·CI도 22를 기본으로 맞춘다. Node 24도 빌드는 가능하다 — 과거 Rollup 빌드 실패는 Vite 8 전환으로 해소됐다.
- 로컬 스크립트 실행 시 `fnm use 22` 명령어를 항상 동반한다.

### 2.2 Cloud Functions 빌드
- **`firebase.json`의 `functions.predeploy` 훅이 배포 직전 `npm --prefix functions run build`를 자동 실행한다** — CI든 로컬 수동 배포든 빌드 누락이 발생하지 않는다. 이 훅을 제거하면 CI 배포가 `lib/.../index.js 없음`으로 실패한다.
- Cloud Build 2차 빌드 방지 설정 유지: `functions/package.json`의 `"gcp-build": ""`, 진입점 `"main": "lib/functions/src/index.js"`

### 2.3 `.firebaseignore` 규칙
배포 시 용량 초과나 불필요한 파일 전송을 막기 위해 Cloud Functions 전송 범위는 최적화되어야 한다.
- `node_modules/`, `src/` (TypeScript 원본), 테스트 파일 등은 배포 대상에서 제외된다.

### 2.4 Secret scan 허용 목록
gitleaks 오탐은 `.gitleaks.toml` `[allowlist]`의 경로로만 관리한다 — 현재 허용: 가드 문서의 패턴 예시(`.agent/rules/secret-guard.md`, `SKILL.md`), 공개 설계인 FCM 서비스워커의 Firebase 웹 API 키. **실제 키는 절대 허용 목록으로 풀지 않는다.**

---

## 3. Dependabot 및 Secret 관리

Dependabot이 생성한 PR은 저장소의 Repository Secrets에 직접 접근할 권한이 없다.

### 3.1 Firebase Service Account 에러
- Dependabot PR 빌드 시 Firebase 배포 키나 서비스 계정 인증 에러(`firebaseServiceAccount` 접근 불가)가 발생할 수 있다.
- CI 설정에서 `if: ${{ github.actor != 'dependabot[bot]' }}` 조건을 사용하여, Dependabot이 생성한 PR에서는 배포 관련 Secret을 요구하는 Step(예: Preview 배포)을 우회하도록 구성해야 한다.

---

## 4. Sentry 소스맵 업로드

프로덕션 배포(`npm run build`) 시 Sentry 소스맵이 올바르게 업로드되어야 한다.
- Sentry 플러그인이 소스맵을 업로드하기 위해서는 환경변수에 `SENTRY_AUTH_TOKEN`이 올바르게 등록되어 있어야 한다.
- 로컬에서 프로덕션 배포 워크플로우를 테스트할 때, `.env.local`이나 시스템 환경변수에 해당 토큰이 누락되지 않았는지 확인한다.
