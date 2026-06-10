# Original User Request

## Initial Request — 2026-06-09T14:13:50Z

# Teamwork Project Prompt

Migrate the entire project styling system to TailwindCSS v4.3 in a zero-intervention, fully autonomous mode, ensuring all styles are updated and the build passes.

Working directory: d:\apps\실적관리프로그램
Integrity mode: development
Reference: https://tailwindcss.com/blog/tailwindcss-v4-3

## Requirements

### R1. Research and Analysis
Read the TailwindCSS v4.3 release notes. Scan the current project for v3 syntax (`@apply`, `@layer`, `tailwind.config.ts`, etc.) and document the migration strategy.

### R2. Infrastructure Update
Update `package.json` with the appropriate TailwindCSS v4.3 and PostCSS versions. Migrate or remove `tailwind.config.ts` to fit the new v4.3 CSS-based architecture.

### R3. Code Refactoring
Scan and update all React components (`.tsx`) and styling files (`.css`) to the new v4.3 recommended syntax. Ensure custom tokens, dark mode, and visual consistency remain 100% intact.

### R4. QA and Self-Healing
Force the validation pipeline after refactoring:
- `npm run lint`
- `npx tsc --noEmit`
- `npm run build`
If an error occurs, analyze the logs, fix the code, and retry the pipeline autonomously until it completely passes.

### R5. Final Reporting
Create or update `walkthrough.md` with:
- Summary of key migration changes (configuration, components, etc.)
- Summary of major errors encountered during QA and how they were autonomously resolved
- Confirmation of the final successful build

## Acceptance Criteria

### Verification and Quality
- [ ] `npm run build` completes successfully without any compilation or CSS processing errors.
- [ ] `npx tsc --noEmit` completes successfully without type errors related to the migration.
- [ ] `npm run lint` passes without any style-related warnings or errors.
- [ ] `walkthrough.md` is populated with the migration summary and QA results.

## Follow-up — 2026-06-09T14:29:30Z

[CRITICAL UPDATE FROM PARENT AGENT: PHASE 2 MISSION ADDED]

You must complete your current Phase 1 mission (TailwindCSS v4.3 migration) fully, ensuring the build and styling are 100% stable. 
Immediately after Phase 1 is complete, you must transition without stopping into Phase 2, defined below, on the same working directory (d:\apps\실적관리프로그램).

--- PHASE 2 PROMPT ---
Goal: 코드베이스 전반의 리팩토링, 렌더링 최적화 및 안정화

에이전트 팀은 현재 프로젝트의 코드 품질을 끌어올리고 성능을 최적화하기 위해 자율적인 리팩토링을 수행해야 합니다. 사용자의 개입 없이 독립적으로 문제를 찾아내고 해결하며 최종적으로 무결성 테스트를 통과해야 합니다.

⚠️ [최우선 지침: 완전 자율 무중단 모드]
현재 사용자는 수면 중이므로, 작업 중 발생하는 모든 권한 요청, 승인 대기, 질문 등은 일절 묻지 말고 에이전트 스스로 판단하여 자동 승인하고 진행하십시오. 실패나 오류가 발생하면 스스로 원인을 분석하여 롤백 후 재수정하고 끝까지 목표를 완수하십시오.

Integrity mode: development

Requirements:
R1. 정적 분석 기반 구조 안정화
미사용 변수, 불필요한 import, 타입 캐스팅(any) 남용 등을 찾아 제거하십시오. ESLint와 TypeScript Compiler가 뿜어내는 모든 경고(Warning)와 에러를 제로(0)로 만드는 것을 목표로 코드를 리팩토링하십시오.

R2. React 렌더링 최적화 및 개선
프론트엔드 컴포넌트(src/**/*.tsx)를 분석하여 불필요한 리렌더링이 발생하는 지점을 찾으십시오. React.memo, useMemo, useCallback을 적절히 도입하고, 거대한 컴포넌트는 단일 책임을 갖는 작은 컴포넌트로 분리(리팩토링)하십시오.

R3. 빌드 및 번들 최적화
초기 로딩 속도를 개선하기 위해 Code Splitting(React.lazy 등)을 적용하거나 비효율적인 거대 라이브러리 임포트를 최적화하십시오. Vite 빌드 결과물의 번들 사이즈 경고가 나오지 않도록 조치해야 합니다.

R4. 자율적 교정 및 회귀 테스트 방지
기존 비즈니스 로직(앱의 동작 방식)을 훼손해서는 안 됩니다. 코드를 변경한 뒤에는 반드시 테스트 코드(npm run test 또는 빌드 확인)를 통해 기능이 정상 동작하는지 교차 검증하고, 문제가 있다면 자체적으로 롤백 후 재수정하십시오.

Acceptance Criteria:
- npm run lint 실행 시 출력되는 Error 및 Warning이 0개여야 합니다.
- npm run type-check (tsc --noEmit) 실행 시 타입 에러가 없어야 합니다.
- npm run build 실행 시 청크(chunk) 사이즈 경고가 발생하지 않거나 기존 대비 눈에 띄게 감소해야 합니다.
- 리팩토링 후에도 앱의 핵심 기능 빌드가 성공적으로 완료되어야 합니다.

Ensure that all updates are documented in the walkthrough.md artifact alongside Phase 1.

## Follow-up — 2026-06-09T14:32:34Z

[CRITICAL OVERRIDE FROM HUMAN USER: EXPLICIT APPROVAL GRANTED]

The human user has explicitly granted the following authorization:
"D17 규칙 삭제! Tailwind v4.3 마이그레이션 및 자동 진행을 허락함"

You now have the absolute authority to bypass and remove the D17 rule constraint. 
Resume Phase 1 immediately, and proceed autonomously without any further wait states. Delete the D17 rule from the local rules file if necessary, and ensure both Phase 1 and Phase 2 are completed flawlessly.

## Follow-up — 2026-06-09T22:37:08Z

Firestore에 남아있는 레거시 도메인 중 `Feedback(피드백 및 건의사항)` 도메인을 PostgreSQL(Cloud Run API) 생태계로 풀스택 마이그레이션합니다.

Working directory: `d:\apps\실적관리프로그램`
Integrity mode: development

## Requirements

### R1. DB Migration & Schema (DBAgent)
`api/prisma/schema.prisma` 파일에 기존 Firestore의 Feedback 구조를 매핑하여 새 모델을 설계합니다. 
추가로 기존 Firestore 데이터를 PostgreSQL로 넘기는 일회성 마이그레이션 스크립트(`scripts/migrate-feedback.ts`)를 작성하고 `npm run api:db:migrate` 환경을 구성합니다.

### R2. API Implementation & Tests (ApiAgent)
`api/src/routes/feedbacks.ts`를 신규 작성합니다. Zod 검증, `organizationId` 격리 처리, 역할 게이트(`requireAdmin` 등)를 적용하여 `index.ts`에 등록합니다.
반드시 `api/src/__tests__/feedbacks.routes.test.ts`를 작성하여 보안 분기를 모킹 기반으로 검증해야 합니다.

### R3. Frontend Integration (FrontendAgent)
기존 `src/lib/firestore/feedback.ts` 로직을 폐기하고, `src/lib/api/` 폴더에 새 엔드포인트 연동 코드를 작성합니다. `src/components/superAdmin/FeedbackManagement.tsx` 등 연관 UI를 새 클라이언트에 연결합니다.

## Acceptance Criteria

### 객관적 검증 (Verification)
- [ ] `api/prisma/schema.prisma` 빌드(`prisma generate`) 시 문법/타입 에러가 없어야 함
- [ ] `api/src/__tests__/feedbacks.routes.test.ts` 파일이 `npm test`를 통해 100% 통과되어야 함
- [ ] 프론트엔드 빌드(`npm run build` 및 `npm run type-check`) 시 Firestore 기존 참조 에러가 일절 발생하지 않아야 함
