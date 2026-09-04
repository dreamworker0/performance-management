# Original User Request

## Initial Request — 2026-06-08T09:21:58+09:00

실적관리프로그램(performance-management) 프로젝트의 백엔드 비대화된 라우터 코드를 서비스 레이어로 리팩토링하고, 프론트엔드의 다크모드 대응성 및 하드코딩된 TailwindCSS 색상을 디자인 시스템 토큰으로 개선하는 전반적인 리팩토링 작업입니다.

Working directory: d:\apps\실적관리프로그램
Integrity mode: development

## Requirements

### R1. 백엔드 통계 라우터 리팩토링 및 서비스 분리
- `api/src/routes/statistics.ts`에 위치한 Express 컨트롤러 내 집계 연산 및 비즈니스 로직을 신규 서비스 모듈 [statisticsService.ts](file:///d:/apps/실적관리프로그램/api/src/services/statisticsService.ts)를 만들어 이관합니다.
- `api/src/routes/statistics.ts`는 Zod 검증, 인증 정보 수신 및 서비스 호출 후 응답을 내려주는 얇은 컨트롤러 역할만 하도록 리팩토링합니다. (기존 엔드포인트 동작 및 API 스펙은 완전 호환되어야 함)

### R2. 프론트엔드 UI 색상 및 다크모드 개선 (D7, D8 준수)
- 컴포넌트들(`src/components/`)에 하드코딩된 TailwindCSS 기본 색상(예: `blue-500`, `blue-100` 등)을 프로젝트의 공통 디자인 토큰(`primary-*`, `surface-*` 등)으로 변환합니다.
- 변환된 색상 요소들에 대해 `dark:` 페어링이 누락되지 않았는지 점검하여 다크모드 상호 호환성을 강화합니다.

### R3. DB/API 쿼리 계층 분리 재검증 (CLAUDE.md 절대 규칙 준수)
- 프론트엔드에서 컴포넌트 내에 `fetch`를 직접 호출하지 않는지(절대 규칙 #6), 신규 도메인에서 Firestore에 직접 읽기/쓰기를 시도하지 않는지(절대 규칙 #7) 재점검하고 준수하도록 강제합니다.

## Acceptance Criteria

### 품질 및 빌드 검증
- [ ] ESLint 정적 분석 에러가 발생하지 않아야 함 (`npm run lint` 통과)
- [ ] TypeScript 타입 체킹 에러가 없어야 함 (`npm run type-check` 통과)
- [ ] 프론트엔드 및 백엔드가 오류 없이 프로덕션 빌드에 성공해야 함 (`npm run build`)

### 동작성 검증
- [ ] 기존 작성된 프론트엔드 및 백엔드 단위 테스트가 모두 정상 통과해야 함 (`npm test` 통과)
- [ ] Playwright를 통한 E2E 테스트가 성공적으로 동작해야 함 (`npm run test:e2e` 통과)

## Follow-up — 2026-06-21T14:48:03+09:00

이 프로젝트(실적관리프로그램)의 프론트엔드, 백엔드, 설정 파일, 보안 규칙 등 전체 소스 코드를 종합적으로 분석하여 항목별 평가 점수를 산출하고, 구체적인 개선 제안을 포함하는 상세 리포트를 작성합니다.

Working directory: d:\apps\실적관리프로그램
Integrity mode: development

## Requirements

### R1. 종합 코드 품질 평가
프로젝트 전체 소스 코드(프론트엔드 `src`, 백엔드 `api` 및 `functions`, 보안 규칙 `firestore.rules` / `storage.rules`, 빌드 및 린트 설정 등)를 분석하여 다음 5가지 항목을 기준으로 품질을 평가합니다.
1. **보안 및 권한 격리 (Security)**: 조직 격리(`organizationId`), 규칙(`rules`) 무결성, 민감 정보 노출 여부 등
2. **아키텍처 및 가독성 (Architecture & Readability)**: God Component 존재 여부, 관심사 분리(3-Layer 아키텍처), 네이밍 컨벤션 등
3. **성능 및 비용 최적화 (Performance & Cost)**: 불필요한 Firestore/API 호출(쿼리 최적화), 렌더링 성능, 번들 크기 영향 등
4. **테스트 및 안정성 (Testing & Stability)**: 단위/E2E 테스트 작성 상태, 예외 처리 설계 등
5. **프로젝트 규칙 준수 (Rule Compliance)**: `.agent/agents.md`의 절대 금지 목록(Don'ts) 및 `CLAUDE.md` 명세 준수 여부

### R2. 항목별 평가 점수 및 감점 근거 도출
- 각 평가 항목에 대해 100점 만점 기준의 구체적인 평가 점수를 부여합니다.
- 감점 항목이 있는 경우, 구체적인 파일 경로, 코드 라인 또는 구현 패턴을 지목하며 논리적인 근거를 제시해야 합니다.

### R3. 구체적인 개선 제안서 작성
- 도출된 문제점 중 우선순위가 높은 최소 3개 이상의 핵심 개선 영역에 대해 구체적인 개선 방안(Before/After 코드 예시 포함)을 작성합니다.
- 프로젝트 개발 규칙과 모범 사례를 준수할 수 있도록 가이드를 제시합니다.

## Acceptance Criteria

### 평가 보고서 생성
- Working directory 루트에 `evaluation_report.md` 파일이 한국어로 생성되어야 합니다.

### 보고서 내용의 구체성 및 객관성
- 5가지 품질 평가 항목(보안, 아키텍처, 성능, 테스트, 규칙 준수) 각각에 대해 100점 만점의 점수가 명확히 기재되어 있어야 합니다.
- 모든 감점 요인은 구체적인 파일명(예: `src/components/...`)과 함께 기술되어야 합니다.
- 최소 3개 이상의 구체적인 Before/After 리팩토링 코드 예시가 포함되어야 합니다.
- 전체 평가 요약 및 개선 우선순위 로드맵이 표 형태로 정리되어야 합니다.
