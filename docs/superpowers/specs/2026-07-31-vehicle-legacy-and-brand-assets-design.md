# 차량 운행일지 잔재 제거 및 브랜드 자산 정비 설계

## 목표

실적관리 프로그램 저장소에 남은 차량 운행일지 도메인의 사용자 노출 자산, 실행 가능 스크립트, 데이터 모델, 테스트, 문서를 제거한다. 동시에 현재 서비스의 인디고·바이올렛 3D 브랜드를 기준으로 Open Graph, 파비콘, Apple Touch, PWA 아이콘과 설치 스크린샷을 일관되게 구성한다.

## 성공 기준

- 배포 산출물과 활성 코드에 차량·운행일지·TMAP·차량 예약 도메인 참조가 남지 않는다.
- `requireReservationApproval` 필드가 프런트엔드, API, Prisma 현재 스키마에서 제거되고 새 마이그레이션이 해당 DB 컬럼을 삭제한다.
- 기존 Prisma 마이그레이션 파일은 변경하지 않는다.
- OG 이미지는 1200×630 PNG이며 정확한 한국어 제목과 설명을 포함한다.
- 브라우저는 16·32·48px favicon, iOS는 180px Apple Touch, PWA는 192·512px 아이콘을 사용하고 maskable 512px 아이콘에 중앙 80% 안전 여백이 있다.
- PWA 설치 스크린샷이 현재 실적관리 랜딩페이지를 보여준다.
- 메타데이터·자산 계약 테스트, lint, TypeScript, 단위 테스트, API 테스트, 빌드가 통과한다.

## 브랜드 방향

현행 랜딩페이지와 기존 OG 이미지의 딥 인디고·바이올렛 3D 분위기를 유지한다. 작은 크기에서 복잡한 3D 오브젝트가 뭉개지지 않도록 파비콘과 PWA 아이콘은 단순한 벡터 마크를 사용하고, OG 이미지는 풍부한 3D 일러스트를 사용한다.

### 핵심 시각 요소

- 의미: 사람, 실적 기록, 성장과 분석
- 마크: 둥근 문서/클립보드 안의 사람 실루엣과 상승 막대
- 기본 색상: 딥 인디고, 바이올렛, 청록 포인트
- 금지 요소: 자동차, 트럭, 도로, 지도 핀 중심 구성, TMAP, 계기판, 번호판
- 톤: 사회복지기관이 신뢰할 수 있으면서도 낡은 행정 시스템처럼 보이지 않는 현대적 업무 도구

## 자산 설계

### Open Graph

`public/og-image.png`를 1200×630으로 교체한다.

- AI 이미지 생성은 텍스트 없는 3D 업무 분석 일러스트와 우측 시각 요소, 좌측 문구용 음영 여백을 만든다.
- 정확한 한국어 문구는 Sharp의 SVG 오버레이로 합성한다.
- 제목: `사회복지 실적관리 프로그램`
- 설명: `이용자·사업·실적·통계를 한곳에서`
- 워터마크, 임의 로고, 읽을 수 없는 가짜 UI 텍스트는 허용하지 않는다.

`index.html`과 `SEOHead.tsx`는 같은 절대 URL을 사용하고 다음 계약을 명시한다.

- `og:image:width=1200`
- `og:image:height=630`
- `og:image:type=image/png`
- `og:image:alt`
- `twitter:image:alt`
- `twitter:card=summary_large_image`

### 아이콘과 파비콘

`public/icons/icon-512.svg`를 단일 벡터 원본으로 사용한다. `scripts/generate-icons.ts`가 다음 파일을 결정적으로 생성하도록 확장한다.

- `public/favicon.ico`: 16·32·48px 멀티사이즈
- `public/icons/favicon-16.png`
- `public/icons/favicon-32.png`
- `public/icons/icon-180.png`
- `public/icons/icon-192.png`
- `public/icons/icon-512.png`
- `public/icons/icon-maskable-512.png`
- `public/icons/safari-pinned-tab.svg`

maskable 아이콘은 핵심 마크가 중앙 80% 안전 영역 안에 들어오도록 별도 패딩을 둔다. `index.html`, `public/manifest.json`, `vite.config.js`는 생성된 파일만 참조한다. 집 이모지 data URI 파비콘은 제거한다.

### PWA 스크린샷

`scripts/generate-screenshots.ts`로 현재 랜딩페이지를 390×844, 1280×800에서 다시 캡처한다. 인증 세션이나 개인정보가 없는 공개 랜딩페이지를 사용하며, 차량 운행일지 화면 파일을 같은 경로에서 교체한다.

## 차량 도메인 제거

### 실행 가능 코드

다음 독립 스크립트를 삭제한다.

- `functions/scripts/recalculate-stats.js`
- `scripts/find-org.ts`
- `scripts/restoreArchivedLogs.ts`

복원 스크립트 삭제 전 현재 프로젝트의 `archives/driveLogs` GCS 경로를 읽기 전용으로 확인한다. 보존 데이터가 있으면 삭제하지 않고 결과를 보고하며, 없거나 경로가 존재하지 않으면 스크립트를 삭제한다. 원격 확인이 권한 문제로 불가능하면 추측하지 않고 스크립트 삭제를 보류한다.

### 프런트엔드와 테스트

- `e2e/offline-pwa.spec.ts`에서 `veh-log-offline-sync`, `CREATE_DRIVELOG`, `vehicleId`를 사용하는 fixme 블록만 제거한다.
- `src/lib/holiday.ts`는 import가 없는 차량 예약 캘린더용 래퍼이므로 삭제한다.
- `src/lib/dateUtils.ts`에서 호출되지 않는 `formatTimestamp`, `formatTimestampShort`, `formatTimestampTime`만 제거한다.
- 직접 사용이 없는 `fake-indexeddb` 개발 의존성을 제거하고 lockfile을 갱신한다.
- `public/tmap_icon.webp`, `public/icons/tmap_icon.webp`를 삭제한다.

### 조직 예약 승인 필드

`requireReservationApproval`을 다음 현재 코드에서 제거한다.

- `src/hooks/useSettings.ts`
- `src/lib/api/organizations.ts`
- `src/types/organization.ts`
- `src/schemas/organization.ts`
- `api/src/routes/organizations.ts`
- `api/src/__tests__/organizations.me.routes.test.ts`
- `scripts/migrateOrgWorkflowToPg.ts`
- `api/prisma/schema.prisma`

기존 `20260706170000_add_org_workflow_fields` 마이그레이션은 이력 보존을 위해 수정하지 않는다. 새 Prisma 마이그레이션에서 `organizations.requireReservationApproval`만 삭제한다. 다른 결재선·기관 워크플로 필드는 현재 PDF와 가입 흐름에서 사용되므로 유지한다.

## 문서 정리

- `CONTRIBUTING.md`의 DriveLog·차량 정비·운행일지 예시를 현재 실적관리 예시로 교체한다.
- `docs/API_FALLBACK.md`의 핵심 기능 예시를 실적 입력·조회·통계로 교체한다.
- `OPERATIONS_SCHEDULE.md`에서 TMAP 키 점검을 제거하고 실제 운영 API 기준으로 현행화한다.
- `docs/ARCHIVE_POLICY.md`는 현재 구현과 전혀 다르므로 삭제한다.
- `docs/FIRESTORE_COST_ANALYSIS.md`는 현재 `firestore.indexes.json`과 Functions를 기준으로 다시 작성한다.
- `docs/MONITORING_GUIDE.md`의 존재하지 않는 차량 함수와 스케줄러를 현재 export 목록으로 교체한다.
- CHANGELOG와 과거 `docs/plans/` 문서의 차량 프로젝트 분리 기록은 역사적 근거이므로 유지한다.
- 무시된 `.env*` 파일은 시크릿 보호를 위해 자동 수정하거나 내용을 출력하지 않는다. 코드에서 TMAP 키를 읽지 않으므로 런타임 영향은 없다.

## 테스트 전략

### RED

Node 환경 Vitest 테스트를 추가해 현재 상태에서 다음 이유로 실패하는 것을 확인한다.

- data URI 파비콘 사용
- OG 이미지 크기가 1200×630이 아님
- manifest가 차량 SVG와 maskable 공용 파일을 사용
- 배포·활성 코드에 `requireReservationApproval` 또는 차량 도메인 문자열 존재

### GREEN

최소 변경으로 계약 테스트를 통과시킨다. 자산 테스트는 파일 존재, 이미지 크기, manifest 목적, HTML 메타 태그를 검증한다. 레거시 테스트는 배포·활성 코드와 운영 스크립트만 검사하고 CHANGELOG·과거 계획 문서는 제외한다.

### 전체 검증

다음 순서로 실행한다.

1. 관련 Vitest
2. `npm run lint`
3. `npm run type-check`
4. `npm test`
5. `npm --prefix api test`
6. `npm run build`
7. 생성된 OG 이미지·아이콘·PWA 스크린샷 육안 검토

## 오류 처리와 안전성

- 기존 사용자 변경인 `.claude/settings.local.json`과 루트의 미추적 보고서는 건드리지 않는다.
- 원격 GCS 확인 실패는 데이터 부재로 간주하지 않는다.
- DB 컬럼 삭제는 새 마이그레이션 파일로만 표현하고 운영 DB에 직접 적용하거나 배포하지 않는다.
- 생성 자산이 잘못된 경우 기존 자산을 임의 삭제한 상태로 완료하지 않고 참조와 파일을 함께 복구한다.
- 작업 범위를 벗어난 Leaflet 기관 지도, Workbox PWA 캐시, 공휴일 관리, 결재선 기능은 유지한다.

## 배포 및 롤백

이번 작업은 로컬 코드와 마이그레이션 파일까지만 작성하며 배포하지 않는다. 롤백은 코드 커밋을 되돌리고 이전 자산을 복원하는 방식으로 수행한다. DB 마이그레이션이 운영에 적용된 뒤에는 `requireReservationApproval` 값이 소실되지만 폐기된 차량 예약 기능 전용 데이터이므로 복원 요구사항은 없다.
