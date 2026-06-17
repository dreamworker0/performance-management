# 실적관리 프로그램 품질 개선 계획서

작성일: 2026-06-17  
대상: 사회복지관 실적관리 PWA(`performance-management`)  
기준 평가: 82/100점

## 1. 목적

이번 개선의 목적은 현재 제품 수준으로 구현된 기능을 안정적으로 운영 가능한 상태까지 끌어올리는 것이다. 특히 실적 데이터는 기관별 격리와 역할별 접근 제한이 핵심이므로, 기능 추가보다 권한 경계와 회귀 방어를 우선한다.

## 2. 현재 진단 요약

| 영역 | 진단 |
|---|---|
| 기능 완성도 | 5유형 실적, 이용자, 사업 트리, 단체, 상담, 통계, PWA가 구현되어 제품 골격은 충분하다. |
| 검증 체계 | 프론트/API/Functions 단위 테스트와 E2E가 갖춰져 있다. 로컬 검증 기준으로 대부분 통과한다. |
| 아키텍처 | Cloud Run API와 Cloud Functions 역할 분리가 명확하고, 신규 도메인은 대체로 API 클라이언트를 경유한다. |
| 주요 리스크 | `instructorUserIds` 기반 권한 검증이 단건/일괄 실적 입력 경로에서 누락되어 강사 담당 사업 제한이 느슨하다. |
| 유지보수 부채 | 일부 대형 서비스 파일, `any` 잔존, `alert()` 사용, Tailwind 기본 색상 직접 사용이 남아 있다. |
| 운영 부채 | E2E 일부 핵심 업무 시나리오가 스킵 상태이고, 접근성 키보드 테스트 1건이 flaky하다. |

## 3. 개선 원칙

1. 보안과 데이터 격리를 최우선으로 한다.
2. 기존 도메인 모델과 API 경계를 유지한다.
3. 권한 수정은 재현 테스트를 먼저 추가한 뒤 고친다.
4. UI 정리는 기능 변경과 분리해 작은 단위로 진행한다.
5. 운영 배포 전 `type-check → lint → test → build → e2e → audit` 순서로 확인한다.

## 4. 우선순위별 실행 계획

### P0. 권한 경계 보강

목표: 강사/팀장/직원 권한으로 타 담당 사업 실적을 조회·입력·수정할 수 없도록 보장한다.

| 작업 | 상세 | 완료 기준 |
|---|---|---|
| 단건 입력 권한 수정 | `api/src/services/performanceRecordService.ts`의 `assertValidCategory()`가 `instructorUserIds`를 반영하도록 수정한다. | `instructorUserIds`에 없는 강사는 403, 포함된 강사는 201 테스트 통과 |
| 일괄 입력 권한 수정 | `api/src/services/performanceBulkService.ts`의 `ScopedCategory`와 조회 select에 `instructorUserIds`를 추가하고 동일 규칙을 적용한다. | bulk aggregate/individual/partner 모두 권한 테스트 통과 |
| 조회 스코프 우회 차단 | `GET /api/performance-records?categoryId=...`가 역할 스코프를 덮어쓰지 않도록 `AND` 조건 또는 사전 접근 검증으로 변경한다. | 담당 외 `categoryId` 조회 시 결과 0건 또는 403 테스트 통과 |
| 권한 헬퍼 단일화 | `scopeCategoriesForRole()`, `checkCategoryAccess()`, 실적 입력 검증 규칙의 조건을 동일하게 맞춘다. | 같은 카테고리에 대해 조회/입력/수정 판단이 일관됨 |

권장 검증:

```bash
npm.cmd --prefix api test
npm.cmd run type-check
npm.cmd run lint
```

### P1. 테스트 신뢰도 강화

목표: 이미 좋은 테스트 체계를 운영 배포 차단 장치로 더 믿을 수 있게 만든다.

| 작업 | 상세 | 완료 기준 |
|---|---|---|
| 권한 회귀 테스트 추가 | 강사 담당자, 강사 명단, 팀 담당, 미지정 사업 케이스를 단건/일괄/조회별로 추가한다. | API 테스트에 권한 매트릭스 케이스 반영 |
| E2E 스킵 목록 정리 | 인증 필요 핵심 업무 4개와 오프라인 2개가 왜 스킵인지 문서화하고 활성화 조건을 정한다. | 스킵 사유와 활성화 선행조건이 파일 주석 또는 계획서에 명확 |
| flaky 접근성 테스트 안정화 | 첫 Tab이 `body`에 머무는 케이스를 고려해 명시적 포커스 대상 또는 재시도 없는 안정 조건으로 개선한다. | E2E 1회 실행에서 flaky 없이 통과 |
| CI와 로컬 명령 일치 | Windows에서는 `npm.cmd` 사용이 필요하다는 점을 개발 문서에 보강한다. | 신규 기여자가 로컬 검증을 그대로 재현 가능 |

권장 검증:

```bash
npm.cmd run test:e2e
npm.cmd test
npm.cmd --prefix api test
```

### P2. 유지보수성 개선

목표: 기능 확장 속도를 떨어뜨리는 큰 파일과 타입 부채를 줄인다.

| 작업 | 상세 | 완료 기준 |
|---|---|---|
| 대형 서비스 분리 | `clientService.ts` 1000줄, `statisticsService.ts` 766줄을 도메인 단위 helper/service로 나눈다. | 파일별 책임이 분리되고 기존 테스트 통과 |
| `any` 제거 | `api/src/routes/master.ts`, `organizations.ts`, Functions 일부 `any`를 구체 타입 또는 좁은 타입 가드로 대체한다. | ESLint disable 감소 |
| `alert()` 제거 | `src/lib/firebase.ts`의 저장공간/캐시 오류 알림을 Toast 또는 공통 모달 경로로 교체한다. | 브라우저 기본 alert 사용 0건 |
| 불필요 lint 대상 정리 | `coverage/`가 lint 대상에 포함되어 경고가 나는 문제를 ignore 설정으로 정리한다. | `npm.cmd run lint` 경고 0건 |

권장 검증:

```bash
npm.cmd run lint
npm.cmd run type-check
npm.cmd test
```

### P3. UX·디자인 시스템 정리

목표: 화면 품질을 기능 수준에 맞게 끌어올리고, 디자인 토큰 사용을 일관화한다.

| 작업 | 상세 | 완료 기준 |
|---|---|---|
| Tailwind 기본 색상 제거 | `blue-500`, `red-600` 등 기본 색상 직접 사용을 `primary-*`, `accent-*`, `surface-*` 또는 의미 토큰으로 전환한다. | 신규/수정 파일에서 기본 색상 직접 사용 없음 |
| 위험/경고 토큰 정의 | danger/warning/info 토큰이 부족해 기본 색상이 반복되므로 `index.css`에 의미 토큰을 추가한다. | 버튼/배지/알림의 의미 색상 일관화 |
| 번들 경고 개선 | `excelExport`의 정적 import와 동적 import가 섞인 문제를 정리한다. | 빌드의 `INEFFECTIVE_DYNAMIC_IMPORT` 경고 제거 |
| 접근성 흐름 개선 | 공개 페이지 첫 Tab 포커스, nav landmark, 버튼 이름을 E2E 기준으로 재점검한다. | 접근성 E2E 안정 통과 |

권장 검증:

```bash
npm.cmd run build
npm.cmd run test:e2e
```

### P4. 운영·문서 정합성 개선

목표: 배포와 인수인계 시 혼란을 줄인다.

| 작업 | 상세 | 완료 기준 |
|---|---|---|
| README 스택 버전 정정 | 실제 `package.json` 기준으로 Vite/Tailwind 버전 설명을 맞춘다. | 문서와 패키지 버전 불일치 제거 |
| 보안 운영 체크리스트 보강 | `PII_ENCRYPTION_KEY` 미설정 시 운영 배포 차단 기준을 문서화한다. | 배포 전 체크리스트에 PII 키 확인 포함 |
| E2E 실행 조건 문서화 | Playwright 브라우저 캐시 권한 이슈와 설치 명령을 문서에 추가한다. | Windows 로컬 E2E 실행 실패율 감소 |
| 변경 이력 관리 | 권한 보강, 테스트 안정화, UI 정리를 각각 별도 커밋/릴리스 노트로 분리한다. | 회귀 원인 추적 가능 |

## 5. 단계별 일정안

| 단계 | 기간 | 산출물 |
|---|---|---|
| 1단계 | 1일 | P0 권한 버그 수정, API 권한 테스트 추가 |
| 2단계 | 1일 | E2E flaky 제거, 스킵 시나리오 정리 |
| 3단계 | 2~3일 | 대형 파일 1차 분리, `alert()`·lint 경고 제거 |
| 4단계 | 2~4일 | 디자인 토큰 정리, 번들 경고 제거 |
| 5단계 | 1일 | README/운영 문서 갱신, 전체 회귀 검증 |

총 예상 기간: 7~10일

## 6. 완료 기준

개선 작업은 아래 조건을 모두 만족할 때 완료로 본다.

| 기준 | 목표 |
|---|---|
| 보안 | 강사/팀장 권한 우회 재현 테스트가 모두 통과 |
| 테스트 | 프론트/API/Functions 단위 테스트 통과 |
| E2E | flaky 없이 공개 페이지와 기본 보호 라우트 통과 |
| lint | 제품 코드 기준 경고 0건 |
| 빌드 | 번들 예산 통과, 주요 경고 제거 |
| 문서 | README/운영 문서와 실제 명령·버전 정합 |

## 7. 리스크와 대응

| 리스크 | 영향 | 대응 |
|---|---|---|
| 권한 규칙 변경으로 기존 강사 입력 흐름이 막힘 | 현장 입력 차질 | 담당자/강사/팀/미지정 사업 케이스를 테스트 데이터로 재현 |
| 대형 서비스 분리 중 회귀 발생 | 통계·이용자 관리 오류 | 리팩토링 전후 결과를 기존 테스트로 비교하고 한 번에 한 서비스만 분리 |
| 디자인 토큰 전환 범위 과대 | 일정 지연 | 신규/수정 파일 우선, 나머지는 점진 전환 |
| E2E 인증 플로우 구성 난이도 | 핵심 업무 자동 검증 지연 | 우선 공개 페이지와 권한 라우트 안정화 후 에뮬레이터 기반 인증 시나리오 추가 |

## 8. 권장 작업 순서

1. `instructorUserIds` 권한 누락 재현 테스트 작성
2. 단건·일괄 실적 입력 권한 검증 수정
3. 실적 목록 조회의 `categoryId` 스코프 덮어쓰기 방지
4. API 테스트 전체 실행
5. E2E flaky 테스트 안정화
6. `alert()`와 lint 경고 제거
7. 디자인 토큰 정리 범위 확정 후 점진 적용
8. README/운영 문서 갱신
9. 전체 검증 후 커밋

## 9. 최종 검증 명령

Windows 로컬 기준:

```bash
npm.cmd run lint
npm.cmd run type-check
npm.cmd test
npm.cmd --prefix api run build
npm.cmd --prefix api test
npm.cmd --prefix functions run build
npm.cmd --prefix functions test
npm.cmd run build
npm.cmd run test:e2e
npm.cmd run audit
```

## 10. 기대 효과

- 기관 간 데이터 격리와 역할별 담당 사업 제한을 더 명확히 보장한다.
- 실적 입력·조회·수정 규칙이 같은 기준으로 작동한다.
- 테스트가 실제 운영 리스크를 더 잘 잡아낸다.
- UI와 디자인 시스템의 일관성이 높아진다.
- 신규 기능을 추가할 때 권한·테스트·문서 기준이 분명해진다.
