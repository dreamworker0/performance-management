---
description: 프로젝트 초기 설정(의존성 설치, Husky 훅 설치, 로컬 환경변수 복사 등)을 수행하는 온보딩 자동화 스크립트
---

# 프로젝트 환경 설정 스크립트 (Setup / Onboard)

이 워크플로우는 처음 저장소를 클론받은 개발자나 로컬 환경 최신화가 필요할 때 실행합니다.
다음 명령어들을 순차적으로 실행하여 즉시 개발에 투입될 수 있는 로컬 환경을 구성합니다.

## 1. 패키지 의존성 설치
```bash
// turbo
npm install
```

## 2. 필수 `.env` 파일 확인 및 복사
> [!NOTE]
> `.env.local` 파일이 존재하지 않는 경우 `.env.local.example` 템플릿으로부터 복사합니다. (루트에 `.env.example`은 없다 — `api/`에만 있다.)
> **주의**: 로컬에서 프로덕션 빌드나 이메일 발송 기능을 테스트하려면 `SENTRY_AUTH_TOKEN`, `EMAILJS_PRIVATE_KEY` 등의 민감한 Secret이 `.env.local`에 반드시 채워져 있어야 합니다.
```bash
// turbo
if (-not (Test-Path ".env.local")) { Copy-Item ".env.local.example" ".env.local" ; Write-Host ".env.local 파일이 생성되었습니다. 필요한 키를 입력해 주세요." } else { Write-Host ".env.local 파일이 이미 존재합니다." }
```

## 2.5. Node.js 환경 고정 (Node 22 LTS)
> [!IMPORTANT]
> 프로젝트의 호환성을 위해 반드시 Node 22 환경으로 강제 전환합니다.
```bash
// turbo
fnm env --use-on-cd --shell powershell | Out-String | Invoke-Expression; fnm use 22
```

## 3. Husky 및 Pre-commit 훅 초기화
> [!NOTE]
> /pre-commit 워크플로우에 기반하여 Husky를 현재 npm 환경에 연동합니다.
```bash
// turbo
npm run prepare
```

## 4. 로컬 검증
> [!IMPORTANT]
> 설치가 정상적인지 확인하기 위해 타입 체크와 린트를 1회 수행합니다.
```bash
// turbo
npm run type-check
```
```bash
// turbo
npm run lint
```

---

## 5. 워크트리·새 세션 준비 (검증 명령을 돌리려면)

> [!IMPORTANT]
> 위 1~4는 **루트만** 설치한다. `api/`·`functions/`는 각자 `node_modules`를 갖는 별도 패키지라
> 루트 설치만으로는 그쪽 테스트가 돌지 않는다. `git worktree`로 만든 새 작업 사본은
> `node_modules`가 **세 곳 다 비어 있다.**
>
> `.claude/hooks/session-start.sh`는 원격 세션(`CLAUDE_CODE_REMOTE=true`)에서만 동작하고
> 그때는 세 곳을 모두 설치한다. 로컬 워크트리는 아래를 직접 한다.

### 명령별로 필요한 것

| 검증 명령 | 필요한 준비 |
|---|---|
| `npm run type-check` · `npm run lint` · `npx vitest run` | 루트 `node_modules` |
| `cd api && npx vitest run` | **`api/node_modules`** + `npx prisma generate` |
| `cd functions && npm test` | **`functions/node_modules`** |
| `npm run build` | 루트 `node_modules` + **`.env`** (prebuild가 `scripts/generate-sw-config.ts` 실행) |
| `npm run test:e2e` | 루트 + **Playwright 브라우저** |
| `npm run test:rules` · `test:rules:storage` | 루트 + **Java** (Firestore/Storage 에뮬레이터) |

### 한 번에 준비

```bash
// turbo
npm install; npm --prefix api install; npm --prefix functions install
```

```bash
// turbo
npm --prefix api exec prisma generate
```

E2E까지 돌릴 때만:
```bash
npx playwright install --with-deps chromium
```

> [!NOTE]
> `api/.env`의 `DATABASE_URL`은 **운영이 아니라 Neon 개발 브랜치**다. 통합 테스트·시드가
> 어느 DB로 가는지 헷갈리면 [db-seed.md](db-seed.md)와
> [cloud-run-deploy.md §6](cloud-run-deploy.md)를 본다.

### 준비가 끝났는지 확인

```bash
// turbo
npm run type-check; npm --prefix api exec vitest run
```

---
> **완료 메세지**
> 모든 설정이 완료되었습니다! `npm run dev`를 실행하여 개발 서버를 시작해 주세요.
