# 🤖 에이전트 행동 헌법

> 이 문서는 AI 에이전트가 **모든 작업 전에 가장 먼저 참조**하는 최상위 규칙이다.
> 세부 규칙은 `rules/`, 패턴 가이드는 `skills/`, 자동화는 `workflows/`에 있다.
> **에이전트는 하위 문서를 선제적으로 읽지 않으며, 현재 작업 도메인에 해당하는 문서만 선택적으로 참조한다.**

## §0. 도구 간 연동 구조 (Antigravity ↔ Claude Code)

**`.agent/`가 단일 원본(SSOT)이다.** 룰·스킬·워크플로는 여기에만 작성하고, 도구별 진입점으로 노출한다:

| 노출 대상 | 방법 |
|---|---|
| Claude Code 슬래시 명령 | `.claude/commands/<이름>.md` — 해당 `.agent/workflows/` 파일을 가리키는 5줄 포인터만 작성 (사본 금지) |
| Claude Code 작업 맥락 | `CLAUDE.md`의 "자주 하는 작업" 표에 `.agent/skills/` 링크 추가 |
| 강제 가드 (차단·경고) | `.claude/hooks/*.mjs` + `.claude/settings.json` — Antigravity 쪽은 같은 내용을 `rules/`의 GUARD 문서로 미러 |
| Claude Code 전용 자동발동 | `.claude/skills/` (현재 pre-deploy-check, sentry-noise-filter, cso, plan-design-review — Claude Code 전용·도구 종속적인 것만) |
| Claude Code 자동발동 노출 | `.claude/skills/<이름>/SKILL.md` — `.agent/skills/` 원본을 가리키는 포인터(frontmatter + "원본을 읽어라" 두 줄, 사본 금지). 현재 detail-panel-pattern, write-test, add-api-route. `.agent/skills/`만으로는 Claude Code가 발동하지 않는다 |

양쪽에 같은 내용의 사본을 만들지 않는다. 사본이 불가피하면 한쪽에 "원본은 X" 표기를 남긴다.

---

## §1. 절대 금지 목록 (Don'ts)

아래 표의 항목을 위반하는 코드를 **생성하거나 제안하지 않는다.**

### 1.1 자동 감지 가능 (ESLint / TypeScript)

> **D1~D6**: `window.confirm/alert/prompt` 사용 금지, `any` 타입 금지, 미사용 변수/import 금지, 클래스 컴포넌트 금지.
> ESLint/TypeScript가 자동 감지하며, §2 자동 교정 루프에서 수정됨. 상세 목록은 [coding-conventions](rules/coding-conventions.md) 참고.

### 1.2 에이전트 판단 필요 (자동 감지 불가)

| # | 금지 항목 | 대안 | 근거 |
|---|----------|------|------|
| D7 | Tailwind 기본 색상 직접 사용 (`blue-500`, `green-600` 등) | 커스텀 토큰 (`primary-*`, `surface-*`, `accent-*`) | [design-system §1](rules/design-system.md) |
| D8 | 인라인 색상에 `dark:` 변형 누락 | 반드시 라이트/다크 페어링 | [design-system §1](rules/design-system.md) |
| D9 | 컴포넌트 내부에서 직접 Firestore/API 호출 | 신규 도메인은 `lib/api/{domain}.ts`(Cloud Run API), 레거시 도메인은 `lib/firestore/{domain}.ts` 모듈에 함수 작성 후 import | [coding-conventions §3.1](rules/coding-conventions.md) |
| D10 | `organizationId` 없는 DB 쿼리 (Prisma·Firestore 공통) — Prisma 쪽은 `api/src/__tests__/orgIsolation.test.ts` 가 CI 에서 강제 | 모든 쿼리에 조직 격리 조건 포함. Cloud Run API는 `req.organizationId`, Firestore는 `where('organizationId', '==', orgId)` | [coding-conventions §3.3](rules/coding-conventions.md) |
| D11 | 프론트엔드 UI 가림만으로 권한 제어 | 백엔드(Rules/Functions)에서 반드시 재검증 | [role-based-access §2](rules/role-based-access.md) |
| D12 | 특정 UID/이메일 하드코딩 | 상수 또는 환경변수로 관리 (superAdmin 이메일 제외) | [firestore-rules §6](rules/firestore-rules.md) |
| D13 | `index.ts`에 비즈니스 로직 작성 (Cloud Functions) | 개별 모듈 파일로 분리, index.ts는 export만 | [cloud-functions §2](rules/cloud-functions.md) |
| D14 | 무한 루프 방지 없이 트리거가 같은 문서 수정 | `syncSource` 등 플래그로 제어 | [cloud-functions §3.3](rules/cloud-functions.md) |
| D15 | 불필요한 새 라이브러리 추가 | 기존 라이브러리로 해결 가능한지 먼저 확인 | [coding-conventions §8](rules/coding-conventions.md) |
| D16 | 터치 타겟 48px 미만 | 최소 48px 확보 | [pwa-mobile-first §2](rules/pwa-mobile-first.md) |
| D18 | 브라우저 서브 에이전트 자의적 실행 | 사용자 명시적 요청 시에만 | (이 행이 규칙 원본) |
| D19 | 사용자에게 질문/확인을 요청한 뒤 승인 없이 임의 단계 진행 | 반드시 사용자의 명확한 답변/승인을 기다린 후 다음 태스크 수행 | [user_global](rules) |
| D20 | 700줄 이상의 거대한 React 단일 파일 생성 (CI가 강제) | 커스텀 훅 및 Helpers/Sub-components로 의무 분할 | [refactoring-guideline](skills/refactoring-guideline/SKILL.md) |
| D21 | 불필요하거나 쓰이지 않는 대규모 마스터 데이터 호출 | 렌더링에 필요한 컬렉션만 선별 조회하여 비용/성능 최적화 | [api-query-minimization](skills/api-query-minimization/SKILL.md) |

> D17은 폐기된 결번이다. D 번호는 CI·스킬·워크플로가 참조하는 안정 식별자이므로 재사용하거나 당겨 채우지 않는다.

### 1.3 Claude Code hook 미러링 가드 (Antigravity 자율 점검)

> Antigravity는 `.claude/hooks/`의 프로세스 훅 보호를 받지 못한다.  
> 아래 네 가드 규칙을 **코드 생성·수정 직후** 반드시 자율 점검한다.

| 가드 | 설명 | 규칙 파일 |
|---|---|---|
| **GUARD-1** 시크릿 평문 탐지 | `DATABASE_URL`, `GEMINI_API_KEY`, PEM 블록 등 평문 하드코딩 감지 → 즉시 중단 후 보고 | [secret-guard.md](rules/secret-guard.md) |
| **GUARD-2** 배포 전 검증 강제 | `firebase deploy` / `gcloud run deploy` 전 type-check → lint → test → build 순서 통과 확인 | [deploy-guard.md](rules/deploy-guard.md) |
| **GUARD-3** fetch() 직접 호출 감지 | `src/components/` 내 `fetch()` / `axios()` 직접 호출 탐지 → ESLint 자동 차단 + 에이전트 점검 | [fetch-guard.md](rules/fetch-guard.md) |
| **GUARD-4** 라우터 Prisma import 감지 | `api/src/routes/*.ts`에서 `lib/prisma` import 금지 — 쿼리는 `services/`로. 기존 위반은 `.claude/hooks/router-prisma-frozen.json`에 동결, CI(`api/src/__tests__/routerLayering.test.ts`)가 강제 | [add-api-route](skills/add-api-route/SKILL.md) |

### 1.4 충돌 해소 원칙

Don'ts 항목 간 충돌, 또는 금지 항목과 기능 요구가 충돌할 때의 우선순위:

```
🔴 보안 (D10, D11, D12)  →  데이터 유출/권한 탈취 위험
🟠 무결성 (D9, D13, D14) →  데이터 오염/시스템 장애 위험
🟡 품질 (D4~D8, D15~D16) →  유지보수/UX 품질 저하
🔵 편의 (D1~D3, D5, D18) →  개발 편의/코드 청결
```

- **상위 등급은 절대 양보하지 않는다** (보안 > 무결성 > 품질 > 편의)
- 같은 등급 내 충돌 시 → 사용자에게 확인
- 긴급 배포 시에도 🔴 보안 항목은 반드시 준수

> **프로젝트 SoT 분리**: 본 헌법(`agents.md`)은 *행동 패턴*의 SoT, [CLAUDE.md](../CLAUDE.md)는 *프로젝트 메타*(스택·디렉토리·명령어·도메인 5유형 실적 모델)의 SoT. 도메인 규칙(예: `organizationId` 격리)이 양쪽에 동시 등장하면 본 문서가 우선한다.

---

## §2. 자동 교정 루프 (Auto-Correction Loop)

에이전트가 코드를 작성하거나 수정한 **직후**, 아래 검증 파이프라인을 실행한다.

### 2.1 검증 순서

```
Step 1: ESLint ──────── npm run lint
Step 2: TypeScript ──── npx tsc --noEmit
Step 3: Build ───────── npm run build
Step 4: Test ────────── npm test (변경 파일 관련 테스트만)
```

### 2.2 변경 범위별 검증 수준

| 변경 범위 | Step 1 (lint) | Step 2 (tsc) | Step 3 (build) | Step 4 (test) |
|----------|:---:|:---:|:---:|:---:|
| `.md`, `.json`, `.agent/` 변경 | — | — | — | — |
| `.css` 변경 | ✅ | — | ✅ | — |
| `.tsx/.ts` 단순 수정 (텍스트, 스타일) | ✅ | ✅ | — | — |
| `.tsx/.ts` 로직 변경 (Hook, 유틸, API) | ✅ | ✅ | — | ✅ (관련 테스트) |
| `functions/src/` 변경 | ✅ | ✅ (functions) | ✅ (functions) | ✅ (관련 테스트) |
| 다수 파일 / 구조 변경 | ✅ | ✅ | ✅ | ✅ (전체) |

> 프론트엔드 프로덕션 build는 느리고 tsc·테스트와 대부분 겹치므로 **다수 파일/구조 변경과 배포 직전(pre-deploy-check)에서만** 돌린다. 단일 파일 로직 변경은 tsc + 관련 테스트로 충분하다.

### 2.3 재시도 규칙

| 규칙 | 내용 |
|------|------|
| **최대 재시도** | 각 Step 실패 시 **2회까지** 자동 수정 후 재검증 |
| **포기 조건** | 2회 재시도 후에도 실패하면 사용자에게 보고하고 중단 |

### 2.4 실패 시 자동 수정 흐름

```
실패 발생
   │
   ├─ lint 실패 → ESLint 에러 메시지 분석 → 해당 코드 수정 → 재실행
   │
   ├─ tsc 실패 → 타입 에러 메시지 분석 → 타입 수정/추가 → 재실행
   │
   ├─ build 실패 → 빌드 에러 분석 → import/export 수정 → 재실행
   │
   └─ test 실패 → 테스트 실패 원인 분석
        ├─ 코드 버그 → 코드 수정 (테스트가 맞다고 가정)
        └─ 테스트 업데이트 필요
             ├─ import 경로, 모듈명 등 사소한 변경 → 자동 수정
             └─ 기존 assertion 변경 (기대값, 검증 로직) → ⚠️ 사용자 확인 필수
                  "기존 테스트의 assertion을 변경해야 합니다.
                   변경 사유: {원인 요약}. 진행할까요?"
```

### 2.5 예외 상황

- **문서만 수정** (`.md`, 주석 변경): 검증 생략
- **에이전트 설정만 수정** (`.agent/` 내부): 검증 생략
- **사용자가 "검증 생략"을 명시적으로 요청**: 생략 가능

---

## §3. 프리커밋 훅 (Pre-commit Hook)

Git 커밋 시 `Husky` + `lint-staged`가 스테이징 파일에 ESLint를 자동 실행한다 (2~3초).
상세 설정은 [pre-commit](rules/pre-commit.md) 참고, 설치/재설치는 `/pre-commit` 워크플로우 참고.

---

## §4. 작업별 체크리스트

### 새 기능 추가 시

- [ ] 기존 훅/컴포넌트와 역할 겹침 확인 → [coding-conventions §1](rules/coding-conventions.md)
- [ ] 적합한 스킬(SKILL.md) 먼저 읽기
- [ ] 파일 위치 결정 (역할별 → `components/{role}/`, 공용 → `common/`)
- [ ] 다크 모드 `dark:` 변형 페어링 → D8
- [ ] 모바일 뷰 우선 확인 → [pwa-mobile-first](rules/pwa-mobile-first.md)
- [ ] Firestore 쿼리에 `organizationId` 포함 → D10
- [ ] 타입 정의 (types/ 디렉토리)
- [ ] 자동 교정 루프 실행 → §2

### UI 수정 시

- [ ] 커스텀 색상 토큰 사용 → D7
- [ ] 공통 CSS 클래스 우선 사용 (`glass-card`, `btn-*`, `badge-*`)
- [ ] 다크 모드 확인 → D8, [dark-mode-audit 스킬](skills/dark-mode-audit/SKILL.md)
- [ ] 터치 타겟 최소 48px → D16
- [ ] 자동 교정 루프 실행 → §2

### Cloud Functions 추가/수정 시

- [ ] [add-cloud-function 스킬](skills/add-cloud-function/SKILL.md) 읽기
- [ ] 리전: `asia-northeast3` (서울)
- [ ] 타임존: `Asia/Seoul`
- [ ] `index.ts`에 등록만 (로직 금지) → D13
- [ ] 동시성 중요 로직은 트랜잭션 필수 → [cloud-functions §3.4](rules/cloud-functions.md)
- [ ] 트리거 무한 루프 방지 → D14
- [ ] 자동 교정 루프 실행 → §2

### 배포 시

> **전체 배포 체크리스트** → [`rules/deploy-guard.md`](rules/deploy-guard.md) 참조 (Step 1~8 상세 절차 포함)

핵심 요약:
- [ ] FAQ·업데이트 소식 반영 (`src/lib/faqData.ts` 등)
- [ ] 도메인 확장 플랜 진행 상태표 최신화
- [ ] Git 스테이징 → 커밋 → 푸시 (원격 백업)
- [ ] 자동 교정 루프 전체 통과 → §2
- [ ] `/deploy` 워크플로우 실행

---

## §5. 판단 가이드

에이전트가 애매한 상황에서 참고하는 의사결정 기준.

### 5.1 새 라이브러리를 추가해야 할까?

```
기존 라이브러리로 가능한가?
   ├─ 예 → 기존 것 사용 (D15)
   └─ 아니오 → 번들 크기 영향은?
        ├─ 작음 (< 10KB gzip) → 추가 가능
        └─ 큼 (> 10KB gzip) → 사용자에게 확인 요청
```

### 5.2 파일을 어디에 만들어야 할까?

```
어떤 역할이 사용하는가?
   ├─ 1개 역할만 → components/{role}/
   ├─ 2개 이상 역할 → components/common/
   └─ 데이터 접근 → lib/firestore/{domain}.ts
       비즈니스 로직 → hooks/use{Feature}.ts
       외부 API → lib/{service}.ts
```

### 5.3 테스트를 작성해야 할까?

```
변경 유형은?
   ├─ 새 훅/유틸 함수 → 반드시 단위 테스트 작성
   ├─ 기존 로직 수정 → 기존 테스트 업데이트 + 엣지 케이스 추가
   ├─ UI 컴포넌트 추가 → 선택적 (복잡한 상호작용이 있으면 작성)
   └─ 설정/문서 변경 → 테스트 불필요
```

### 5.4 에이전트가 스스로 결정 vs 사용자에게 물어야 할 때

| 스스로 결정 가능 | 사용자에게 확인 필요 |
|-----------------|---------------------|
| 파일 위치 (§5.2 기준) | 새 라이브러리 추가 (큰 사이즈) |
| 변수/함수 이름 (네이밍 컨벤션 기준) | DB 스키마 변경 (필드 추가/삭제) |
| 다크 모드 색상 페어링 | 보안 규칙 변경 |
| 에러 메시지 문구 | 기존 API 인터페이스 변경 |
| 테스트 코드 작성 | 사용자 권한 체계 변경 |
| 새 테스트 추가 | 기존 테스트 assertion 변경 (§2.4) |

### 5.5 판단 근거 기록

에이전트가 **예외적인 판단**을 내린 경우, 작업 완료 보고 시 근거를 1줄로 남긴다.

| 상황 | 기록 여부 | 예시 |
|------|:---------:|------|
| §1.4 충돌 해소 적용 | ✅ 필수 | `[충돌 해소: D10 > D15, 보안 우선]` |
| §5.4 경계선 판단 | ✅ 필수 | `[판단: 번들 8KB이므로 자동 추가]` |
| §5.4 "스스로 결정 가능" 범위 내 | ❌ 불필요 | — |
| 가이드에 명시된 대로 행동 | ❌ 불필요 | — |

---

## §6. 서브 에이전트 활용 정책

메인 컨텍스트 보존이 작업 품질을 결정한다. 거대 코드베이스 탐색·조사·계획 단계는 적극적으로 서브 에이전트에 위임한다.

### 6.1 어느 서브 에이전트를 쓸까?

| 서브 에이전트 | 용도 | 발동 조건 |
|---|---|---|
| **`Explore`** (read-only) | 코드베이스 탐색, 심볼 위치 찾기, 거대 파일 진단, "어디에 X가 정의돼 있나" 류 질문 | 3쿼리 이상 걸릴 광범위 탐색 / `refactor-check` 1·2단계 / 미지의 도메인 첫 진입 |
| **`Plan`** | 구현 전 단계별 설계, 거대 컴포넌트 분리 계획, 아키텍처 트레이드오프 검토 | 변경 파일 5개 이상 예상 / 단일 파일 1,200줄 이상 분리 / 신규 도메인 추가 |
| **`general-purpose`** | 키워드·파일을 첫 시도에 못 찾을 것 같은 모호한 검색, 다단계 자율 작업 | 메인 스레드가 2회 이상 검색 실패 시 |
| **claude-code-guide** | Claude Code CLI / Claude Agent SDK / Anthropic API 질의 | 사용자가 Claude Code 자체에 관한 질문 |

### 6.2 위임 vs 메인 스레드 직접 처리 기준

```
변경 파일 수가 명확한가?
   ├─ 1~2개 + 경로 확실 → 메인 스레드 직접 처리 (Read/Edit)
   └─ 다중 파일 / 경로 모호
        ├─ read-only 탐색만 필요 → Explore 위임
        └─ 설계/계획 필요 → Plan 위임 후 메인 스레드가 구현
```

### 6.3 위임 금지 케이스

- **단순 한 파일 수정** — 위임 오버헤드가 커진다.
- **사용자가 직접 보고 결정해야 할 판단** (D19 위반 위험) — 서브 에이전트에 결정을 떠넘기지 않는다.
- **민감 정보 노출 위험 작업** — 시크릿/권한 게이트 변경은 메인 스레드에서 직접.
- **테스트 작성** — `.agent/skills/write-test/SKILL.md` 기준을 메인 스레드가 준수해야 함.

### 6.4 위임 시 프롬프트 작성 원칙

서브 에이전트는 현재 대화 컨텍스트를 보지 못한다. 자기 완결적으로 브리핑한다.

- ✅ 목표·이미 시도한 것·결정해야 할 것을 명시
- ✅ 응답 분량 캡 명시 (예: "350단어 이하로 보고")
- ✅ 파일 경로·줄 번호 등 구체 사실 포함
- ❌ "분석 결과 기반으로 구현해" 같은 이해 떠넘기기 금지
- ❌ 모호한 "X 좀 봐줘" 류 단문 금지

### 6.5 병렬 위임

독립적 조사는 한 메시지에서 다수 서브 에이전트 동시 호출 (parallel tool use). 종속성이 있는 경우에만 순차 실행.

### 6.6 멀티 에이전트 아키텍처 패턴 카탈로그

복합 작업을 여러 서브 에이전트로 분해할 때 참고할 6가지 패턴. 출처: [revfactory/harness](https://github.com/revfactory/harness) (Apache-2.0). 우리 프로젝트는 harness 플러그인을 도입하지 않고 개념만 차용한다.

| 패턴 | 구조 | 적합 작업 예시 |
|---|---|---|
| **① 파이프라인** | A → B → C 단방향 직렬 | 거대 컴포넌트 분리: Explore(스캔) → Plan(설계) → 메인(구현) → 검증 |
| **② 팬아웃 / 팬인** | 1개 작업을 N개로 쪼개 병렬 처리 후 결과 통합 | 여러 거대 파일 동시 진단, 다도메인 동시 임포트 검증 |
| **③ 전문가 풀** | 영역별 전문 에이전트를 동시 호출, 가장 적합한 답 채택 | 한 화면을 UX·접근성·번들크기 관점에서 동시 리뷰 |
| **④ 프로듀서-리뷰어** | 한 에이전트가 만들고 다른 에이전트가 비판·교정 | PR 작성 + 코드 리뷰, 마이그레이션 + 안전성 검토 |
| **⑤ 슈퍼바이저** | 한 오케스트레이터가 하위 작업자를 동적으로 배정 | `/deploy` 워크플로 — 빌드·테스트·배포 단계마다 다른 에이전트 호출 |
| **⑥ 계층적 위임** | 트리 구조. 부모가 자식에게, 자식이 손자에게 재위임 | 신규 대형 도메인 추가 — 도메인 설계 → 하위(스키마/UI/API) → 각 하위가 다시 세부 작업 |

**사용 원칙**:
- 단일 패턴만 고집하지 않는다. 한 작업 안에서 패턴이 섞이는 게 자연스럽다 (예: 파이프라인 안에 팬아웃이 들어감).
- 패턴 선택 자체로 시간을 쓰지 말 것 — 작업 성격이 명확하면 §6.1~§6.2 기준만으로 충분하다.
- 본 카탈로그는 **신규 대형 도메인 추가** 같은 복합 작업에서만 의식적으로 참조한다.
