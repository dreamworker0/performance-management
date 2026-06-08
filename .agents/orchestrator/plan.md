# Project: 리팩토링 및 절대규칙 검증 프로젝트 실행 계획 (plan.md)

## Architecture & Scope
- **Backend**: Express + Prisma + Cloud Run 구조. `api/src/routes/statistics.ts`의 비즈니스 로직을 `api/src/services/statisticsService.ts`로 이관하여 컨트롤러-서비스 계층 분리.
- **Frontend**: React 19 + TailwindCSS. `src/components/` 내 하드코딩된 색상을 디자인 토큰(`primary-*`, `surface-*` 등)으로 전환 및 `dark:` 대응.
- **Rules Compliance**: `fetch` 직접 호출 금지(절대 규칙 6), 신규 도메인의 Firestore 직접 접근 금지(절대 규칙 7) 검증 및 교정.

## Milestones

| # | Name | Scope | Dependencies | Status |
|---|---|---|---|---|
| M1 | 탐색 및 분석 (Explorer) | 통계 라우터 로직 분석, 프론트엔드 색상 및 fetch 호출 지점 추출 | None | PLANNED |
| M2 | R1 백엔드 통계 라우터 리팩토링 | `statisticsService.ts` 생성, 컨트롤러 분리, 단위 테스트 통과 | M1 | PLANNED |
| M3 | R2 UI 색상 및 다크모드 개선 | TailwindCSS 기본 색상을 디자인 토큰으로 변경 및 `dark:` 페어링 추가 | M1 | PLANNED |
| M4 | R3 쿼리 계층 분리 재검증 | 컴포넌트 내 fetch 및 Firestore 직접 접근 점검 및 교정 | M1 | PLANNED |
| M5 | 통합 빌드 및 테스트 검증 | `npm run lint`, `npm run type-check`, `npm run build`, `npm test`, `npm run test:e2e` 실행 및 통과 | M2, M3, M4 | PLANNED |
| M6 | Forensic Audit 및 최종 보고 | `teamwork_preview_auditor`를 통한 최종 무결성 검증 후 Sentinel 완료 보고 | M5 | PLANNED |

---

## Detailed Execution Steps

### Step 1. [M1] 탐색 및 분석
- **Subagent**: `teamwork_preview_explorer` 1명 기동.
- **목표**: 
  - `api/src/routes/statistics.ts`의 핵심 비즈니스 로직과 추출해야 할 헬퍼 함수 정의.
  - `src/components/`에서 하드코딩된 TailwindCSS 색상(`blue-500` 등) 목록 및 `dark:` 페어링이 필요한 컴포넌트 파악.
  - `src/components/` 내 `fetch` 직접 호출이나 신규 도메인 Firestore 호출 여부 탐색.
- **결과물**: `analysis_report.md` 작성.

### Step 2. [M2] R1 백엔드 통계 라우터 리팩토링
- **Subagent**: `teamwork_preview_worker` 1명 및 `teamwork_preview_reviewer` 1명 기동.
- **목표**: 
  - `api/src/services/statisticsService.ts` 구현.
  - `api/src/routes/statistics.ts` 수정 (Zod 스키마 검증 및 컨트롤러 기능만 수행).
  - 백엔드 통계 관련 테스트 통과 여부 검증.
- **결과물**: `statistics_refactoring_report.md` 및 코드 변경사항 적용.

### Step 3. [M3] R2 UI 색상 및 다크모드 개선
- **Subagent**: `teamwork_preview_worker` 1명 및 `teamwork_preview_reviewer` 1명 기동.
- **목표**: 
  - 하드코딩된 TailwindCSS 기본 색상 변환 및 다크모드 대응 추가.
  - 다크모드 감사 결과 반영.
- **결과물**: `color_token_report.md` 및 코드 변경사항 적용.

### Step 4. [M4] R3 쿼리 계층 분리 재검증
- **Subagent**: `teamwork_preview_worker` 1명 기동.
- **목표**: 
  - `fetch` 호출을 API 모듈(`src/lib/api/`)의 `apiFetch` 등으로 대체.
  - Firestore 직접 접근 코드를 `src/lib/firestore/` 모듈로 격리 또는 Cloud Run API로 이관.
- **결과물**: `rules_compliance_report.md` 및 코드 변경사항 적용.

### Step 5. [M5] 통합 빌드 및 테스트 검증
- **Subagent**: `teamwork_preview_worker` 또는 `teamwork_preview_reviewer` 기동.
- **목표**: 
  - `npm run lint`, `npm run type-check`, `npm run build` 검증.
  - `npm test` 및 `npm run test:e2e` 전체 성공 확인.
- **결과물**: `test_verification_report.md`.

### Step 6. [M6] Forensic Audit 및 최종 보고
- **Subagent**: `teamwork_preview_auditor` 기동.
- **목표**:
  - `teamwork_preview_auditor`를 실행해 어떠한 부정행위(하드코딩 등)가 없는지 검증.
  - 최종 Victory Claim 리포트를 작성하여 메인 에이전트(Sentinel)에게 보고.
