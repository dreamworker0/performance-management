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
