# 프로그램 전수 감사 — 점수표와 개선 프롬프트 (2026-09-03)

기준 커밋 `bd4c5e3` (master). 정적 검사(`type-check`·`lint`) 통과, 단위 테스트 프론트 799건·API 548건 전부 통과, 루트 `npm audit` 0건. 감사는 보안 / 프론트 품질 / API·DB 설계 / 테스트·CI·문서·성능 4축으로 나눠 코드를 읽었고, 모든 근거는 `파일:라인`으로 남겼다.

아래 "개선 프롬프트"는 그대로 복사해 Claude Opus 5에 붙이면 되도록 썼다. 프롬프트마다 독립 실행 가능하며, 앞에 **공통 서문**을 붙인다.

프롬프트를 하나씩 붙여 넣는 대신 전체를 한 번에 맡기려면 **[4절 마스터 실행 프롬프트](#4-마스터-실행-프롬프트)** 를 쓴다 — 3절 순서를 웨이브 10개로 묶고 웨이브마다 보고·확인 게이트를 둔다.

---

## 1. 종합 점수표

| 영역 | 점수 | 한 줄 평 |
|---|:---:|---|
| 멀티테넌트 격리 (organizationId) | **9.0** | 누락 쿼리 0건. 복합 테넌트 FK로 DB가 교차 참조를 거부하는 구조 |
| 인증·인가 | **6.0** | 구조는 좋으나 실적·상담·내보내기·통계 4개 라우터에 페이지 권한 게이트가 없음 |
| PII 암호화 | **7.0** | AES-GCM + Prisma 확장으로 투명 처리. 상담 내용·직원 연락처는 평문, 로그 마스킹 불일치 |
| 입력 검증 | **6.0** | zod 적용 넓음. `clients` 목록 `limit` 무제한, 내보내기·상담 전량 조회 |
| 시크릿·로깅 | **8.0** | 스택·Prisma 원문 노출 없음. Kakao 키 앞 8자 로깅, Swagger 무인증 공개 |
| Firestore·Storage 규칙 | **8.0** | PG 이관 컬렉션 전면 차단. 기관 증빙서류 read가 멤버 전원 |
| Cloud Functions | **7.0** | superAdmin 클레임 재조회까지 함. 메일 HTML 미이스케이프, App Check 미적용 |
| DB 스키마 | **7.0** | enum·부분 UNIQUE 우수. soft delete 4종 병존, 복합 인덱스·GIN 누락 |
| 마이그레이션 | **8.0** | 26개 선형, 가드·의도 주석 충실 |
| 쿼리 성능 | **5.0** | 통계가 최대 30만 건을 JS로 집계(groupBy 0회). `findMany` 63개 중 `take` 8개 |
| API 설계 일관성 | **5.0** | 응답 봉투 없음, 페이지네이션 3종 혼용, 같은 함수가 배열/객체 조건부 반환 |
| API 계층·에러 처리 | **6.0** | 서비스 계층 절반만 이관. P2002 9곳 복붙, P2025 1곳만 처리 |
| API 운영 (health·shutdown·rate limit) | **7.0** | 모범적. 단 requestId·액세스 로그·요청 타임아웃 전무 |
| 프론트 규칙 준수 | **9.0** | `fetch`·`alert` 0건, `any` 1건. ESLint가 강제 |
| 프론트 컴포넌트 크기·책임 | **5.0** | 400줄+ 19개, 683줄 단일 함수 존재, 반환 키 50개 훅 |
| 프론트 상태·캐시 | **6.0** | 수제 캐시 품질 높음. AbortController 0건, 38개 파일이 stale 가드 없음 |
| 프론트 중복 코드 | **5.0** | 통계 탭 3중 복붙, 모달 프리미티브 채택률 15%, 토스트 2종 병존 |
| 라우팅·코드 스플리팅 | **8.0** | 43개 lazy + 재시도 래퍼 + 2단 엔트리 |
| 프론트 에러 처리 | **6.0** | 페칭 실패가 "데이터 없음"으로 표시됨. 슈퍼관리자·공개 경로에 ErrorBoundary 없음 |
| 타입 안전성 | **6.0** | API 응답 런타임 검증 0. 도메인 타입이 `types/`·`lib/api/` 이원화 |
| 접근성·다크모드 | **5.0** | `<label htmlFor>` 연결률 8%, 자작 모달 20개, 통계 탭 다크모드 누락 |
| 단위 테스트 | **6.5** | 규모·래칫 게이트·계약 테스트 우수. 커버리지 33%, 핵심 화면 6종 무테스트 |
| E2E | **3.0** | 55개 전부 비로그인 표면. 로그인 후 핵심 흐름 커버 0 |
| CI/CD | **9.0** | 7잡 병렬·게이트 완비. API 자동 배포만 미개시 |
| 코드 품질 도구 | **7.5** | ESLint·husky·dependabot 강함. tsconfig 얕고 prettier 없음 |
| 문서 | **7.0** | CHANGELOG 규율·링크 검사 CI 우수. 모니터링 가이드 낙후, ADR 없음 |
| 성능·PWA | **8.0** | xlsx·firebase 청크 처리 모범. 폰트 CDN 렌더 블로킹 |
| 관측성 (Sentry·로깅) | **5.5** | 프론트 Sentry에 release 없음, Functions 설정 껍데기, 구조화 로깅 없음 |
| 저장소 위생 | **9.0** | gitignore 모범, 산출물 0건. 대용량 PNG 2개 |
| 의존성 | **6.0** | Prisma 5(유지보수 종료 라인), zod 3/4·Sentry 8/10 메이저 스큐, 미사용 EmailJS |

**종합 6.7 / 10.** 8개월 운영 저장소 기준 상위권이다. 판단 근거를 주석과 문서에 남기는 문화가 강점이고, 대부분의 부채는 코드가 이미 스스로 인지하고 있다.

### 부채가 몰린 세 곳

1. **인가 누락 한 패턴** — `performance-records`·`exports`·`counseling`·`statistics` 라우터에만 `requirePagePermission`이 없다. 보안 상위 1~4위가 모두 이 뿌리다.
2. **관측성 정합성** — 프론트 Sentry release 부재, requestId 없음, Functions Sentry 하드코딩. 최근 같은 Sentry 이슈를 두 번에 걸쳐 잡은 원인.
3. **표면화되지 않는 실패** — 프론트는 페칭 실패를 빈 목록으로 보여주고, API는 응답 검증 없이 타입 단정하며, E2E는 로그인 뒤를 한 번도 보지 않는다.

---

## 2. 오퍼스 5용 개선 프롬프트

### 공통 서문 (모든 프롬프트 앞에 붙인다)

```
저장소 D:\apps\실적관리프로그램 에서 작업한다. 먼저 CLAUDE.md를 읽고 절대 규칙 7개를 지킨다.
작업 원칙:
- 버그·보안 수정은 재현 테스트를 먼저 쓰고 실패를 확인한 뒤 고친다.
- 요청한 변경만 한다. 주변 정리·리팩토링을 끼워 넣지 않는다.
- 새 브랜치에서 작업하고, 커밋은 한국어 Conventional Commits. 푸시·PR은 내가 지시할 때만.
- 끝나면 `npm run type-check && npm run lint && npx vitest run`(루트)과 `cd api && npx vitest run`을 돌려 결과를 그대로 보고한다.
- 정책 결정이 필요한 지점은 구현을 멈추지 말고 "현재 동작 유지"를 기본값으로 구현한 뒤 결정 사항으로 보고한다.
아래 근거의 파일:라인은 2026-09-03 커밋 bd4c5e3 기준이다. 어긋나면 grep으로 다시 찾는다.
```

---

### P0 — 보안 (즉시)

#### 프롬프트 1. 실적·상담·내보내기·통계 라우터에 페이지 권한 게이트 추가

```
목표: api/src/routes/performanceRecords.ts, counseling.ts, exports.ts, statistics.ts 네 라우터에 requirePagePermission / requireAnyPagePermission 게이트를 추가한다. 현재 이 네 파일은 authenticate + orgGuard만 통과하면 어떤 역할이든(권한 'none'인 nutritionist 포함) 기관 전체 실적을 조회·수정·일괄삭제·CSV 다운로드할 수 있다.

근거:
- api/src/routes/clients.ts:130,170,189,255 는 requireAnyPagePermission(['clients','read'],['records','read'])로 막고 있다. 같은 데이터를 다루는 네 라우터에는 이 게이트가 0건이다 (grep requirePagePermission 로 확인).
- api/src/routes/statistics.ts:148-152 주석이 "프론트 stats 권한으로 게이팅된다"고 명시 → 서버 미집행.
- 게이트 구현: api/src/middleware/auth.ts:203 requirePagePermission, :225 requireAnyPagePermission. 페이지 키는 api/src/lib/pagePermissions.ts ADMIN_PAGE_KEYS.

작업 순서:
1. api/src/__tests__/ 에 각 라우터별로 "권한 none인 nutritionist 토큰으로 호출하면 403" 테스트를 먼저 추가한다. 기존 라우트 테스트(performanceRecords.routes.test.ts 등)의 mock 패턴을 그대로 따른다. 실패를 확인한다.
2. 게이트 매핑 규칙:
   - performance-records: GET 계열은 ['records','read'], POST/PATCH/DELETE/bulk 계열은 ['records','write'].
   - counseling: 프론트에서 상담 메뉴를 어느 페이지 권한으로 노출하는지 src/ 에서 찾아 그 키를 쓴다(records 로 추정). 못 찾으면 records 로 두고 보고한다.
   - exports: ['records','read'] 와 ['clients','read'] 중 any.
   - statistics: 프론트가 통계 메뉴를 노출하는 권한 키를 src/components/admin/AdminLayout.tsx 라우트 게이트에서 찾아 동일하게 적용한다. 모바일 권한(mobilePagePermissionTemplates)도 걸려 있으면 함께 반영한다.
3. employee 기본 권한이 records:write 이므로(api/src/lib/pagePermissions.ts:35) 일반 직원의 실적 입력은 그대로 동작해야 한다. 이를 확인하는 양성 테스트도 추가한다.
4. api/src/routes/notifications.ts:31 의 requireRole('superAdmin','admin','employee')는 teamLeader가 빠져 있어 오타로 보인다. 일반 직원이 기관 전체 공지를 관리자 명의로 발송할 수 있다. 'superAdmin','admin','teamLeader' 로 바꾸고 테스트를 추가한다. 이것이 의도된 정책일 가능성은 보고서에 남긴다.

완료 기준: 네 라우터 모든 핸들러에 게이트가 있고, 신규 403 테스트와 기존 테스트가 전부 통과한다. 변경한 라우트와 적용 권한을 표로 보고한다.
하지 말 것: teamScopedClientIds 스코프 정책(프롬프트 2)은 건드리지 않는다.
```

#### 프롬프트 2. 이용자 PII 내보내기 스코프 비대칭 해소

```
목표: employee 역할이 기관 전체 이용자의 복호화된 연락처·주소·비고를 내보낼 수 있는 경로를 막는다.

근거:
- api/src/routes/clients.ts:170 GET /export 는 records:read 로 통과된다. employee 기본 권한이 records:write(api/src/lib/pagePermissions.ts:35)이므로 통과.
- api/src/services/clientService.ts:118 teamScopedClientIds 가 employee 에는 null(무필터)을 반환하고 :133-144 에서 phone·address·note 를 복호화해 최대 10000건 응답한다.
- 읽기 스코프가 instructor/teamLeader 에만 적용되는 비대칭은 api/src/middleware/auth.ts:262-268 주석에 이미 인지돼 있다.

작업 순서:
1. api/src/__tests__/clients.routes.test.ts 에 "employee 가 /clients/export 호출 시 자기 담당 사업(카테고리) 이용자만 포함되거나 403" 테스트를 먼저 쓴다.
2. 구현 선택지 두 개를 검토하고 하나를 택한다:
   (a) /export 를 requireAnyPagePermission(['clients','read']) 단독으로 좁힌다 (records 권한으로는 내보내기 불가). 가장 단순하고 정책 변화가 작다.
   (b) teamScopedClientIds 적용 역할을 isCategoryScopedRole 기준으로 통일한다 — 직원이 보는 목록·통계 숫자가 줄어드는 정책 변경.
   기본값은 (a)로 구현한다. (b)는 결정 사항으로 보고한다.
3. api/src/routes/users.ts:89 superAdmin 이 organizationId 미지정 시 전 기관 사용자 email·phone 전량을 반환한다. take 상한(예: 500)과 organizationId 필수화 중 하나를 적용한다.
4. api/src/routes/clients.ts:135-151 의 query 파라미터(status/page/limit/adminDistrictId/incomeBracketId)를 zod 스키마로 검증하고 limit 상한을 performanceRecords 와 동일하게 Math.min(…, 1000) 으로 맞춘다.

완료 기준: 신규 테스트 통과, 기존 테스트 통과. (a)/(b) 선택 근거와 (b) 채택 시 영향 범위를 보고한다.
```

#### 프롬프트 3. 상한 없는 대량 조회와 피드백 남용 경로 봉합

```
목표: OOM·데이터 일괄 유출 경로가 되는 무제한 findMany 와, 매 요청 Gemini 를 호출하는 피드백 POST 를 제한한다.

근거:
- api/src/routes/exports.ts:73-79 실적 CSV 가 take 없이 include 5개(category/client/participant/partner/createdBy)로 전량 조회. 최대 위험 단일 지점.
- api/src/routes/counseling.ts:54, api/src/routes/feedbacks.ts:247 도 상한 없음.
- api/src/services/statisticsClientService.ts:52, :115 는 assertStatsScope 가드가 빠진 유일한 통계 경로. :115 는 기관 전체 이용자 + relation 2개를 무제한 로드.
- api/src/routes/feedbacks.ts:39 message 에 max() 없음(본문 4MB 까지 허용, api/src/index.ts:102), 전용 rate limit 없음, :211 매 POST 가 Gemini 호출. 공개 폼 publicFeedbacks.ts:21 은 2000자·5회/시간으로 보호돼 있어 대비된다.

작업 순서:
1. 각 항목마다 실패 테스트를 먼저 쓴다(예: 5000건 mock 시 청크 단위로 조회하는지, message 3000자 시 400).
2. exports.ts: 기간 필수화 + 청크(예: 5000건씩 cursor) 로 순회하며 CSV 를 스트리밍하거나, 최소한 assertStatsScope 와 동일한 상한 가드를 적용한다. 기존 lib/statsGuard.ts 를 재사용한다.
3. counseling.ts:54, feedbacks.ts:247 에 페이지네이션(limit/offset, 상한 1000)을 추가한다. 프론트 호출부(src/lib/api/)도 함께 맞춘다.
4. statisticsClientService.ts:52, :115 에 assertStatsScope 와 take 적용.
5. feedbacks.ts: message max(4000), 인증 사용자 uid 기준 rate limit(routes/index.ts:37-56 의 기존 limiter 패턴 재사용, 시간당 10회).

완료 기준: 테스트 통과. 변경 전후 각 엔드포인트의 최대 응답 행 수를 표로 보고한다.
```

#### 프롬프트 4. Functions 메일 HTML 이스케이프, 로그 마스킹, Storage 규칙 축소

```
목표: 낮음~중간 심각도 보안 결함 묶음을 한 번에 정리한다. 서로 독립적이므로 항목별 커밋으로 나눈다.

1) 메일 HTML 인젝션
- functions/src/sendRejectionEmail.ts:53 (reason), functions/src/sendApprovalEmail.ts:64-72 (orgName·applicantName·inviteCode), functions/src/verifyHelpers.ts:121-122,183,187 이 사용자 입력을 이스케이프 없이 HTML 템플릿에 보간한다.
- api/src/lib/escapeHtml.ts 와 동일한 유틸을 functions/src/ 에 만들고(공유 불가 구조) 위 지점 전부에 적용한다. `<script>` 가 포함된 reason 이 이스케이프되는 테스트를 functions/src/__tests__/ 에 먼저 추가한다.

2) 로그 마스킹 통일
- functions/src/sendAlimtalk.ts:91,170 은 maskPhone/maskName 을 쓰는데 sendApprovalEmail.ts:94, sendRejectionEmail.ts:92, verifyHelpers.ts:149,204 는 이메일 원문을 기록한다. 같은 마스킹 헬퍼(maskEmail 신설)를 적용한다.
- api/src/routes/addressLookup.ts:52 가 KAKAO_REST_API_KEY 앞 8자와 길이를 로깅한다. 키 정보를 전부 제거하고 "설정됨/미설정" 불리언만 남긴다. 기존 테스트 addressLookup.routes.test.ts 가 응답 본문 노출은 검사하므로 로그 출력 검사를 추가한다.
- api/src/middleware/auth.ts:138, api/src/routes/organizations.ts:278 의 이메일 로깅도 마스킹.

3) Storage 규칙
- storage.rules:19 organizations/{orgId}/** read 가 소속 멤버 전원이다. 기관 증빙 서류(고유번호증 등)이므로 admin·teamLeader·superAdmin 으로 좁힌다. storage-tests/ 에 employee 거부·admin 허용 테스트를 먼저 추가한다(`npm run test:rules:storage`).
- firestore.rules:116,118 applicantEmail 비교에 request.auth.token.email_verified == true 조건을 추가한다.

4) Swagger
- api/src/index.ts:202 /api-docs 를 NODE_ENV === 'production' 에서는 비활성화하거나 requireSuperAdmin 뒤로 옮긴다.

완료 기준: 각 항목 테스트 통과, functions 테스트(`cd functions && npm test`)와 규칙 테스트 통과. cors.json:3 의 localhost:5173 상시 허용은 수정하지 말고 결정 사항으로만 보고한다.
```

---

### P1 — 관측성·신뢰성

#### 프롬프트 5. Sentry 3개 설정 정합화 (프론트 release 주입)

```
목표: 프론트·Functions·API 세 Sentry 설정을 같은 수준으로 맞춘다. 가장 큰 효과는 프론트 release 주입이다.

근거:
- 배포 파이프라인은 커밋 aee8b38 이후 SENTRY_RELEASE 에 커밋 SHA 를 새기는데 src/lib/sentry.ts:8-16 은 이를 받지 않는다. 브라우저 에러를 배포 리비전에 묶을 수 없어 같은 이슈 JAVASCRIPT-REACT-67 을 두 번(47a4bd8, 3f87ea5)에 걸쳐 잡았다.
- functions/src/sentry.ts:34 environment 가 'cloud-functions' 하드코딩, :35 tracesSampleRate 0, release 없음, :16 손수 쓴 init 타입이 SDK 시그니처와 어긋나도 잡지 못한다.
- api/src/lib/sentry.ts:16-19 는 release·environment·sampleRate 를 env 로 받는다 — 이것이 기준.

작업 순서:
1. src/__tests__/lib/ 에 "VITE_SENTRY_RELEASE 가 있으면 Sentry.init 옵션 release 로 전달된다" 테스트를 먼저 쓴다(기존 sentry 테스트가 있으면 거기에 추가).
2. src/lib/sentry.ts 에 release: import.meta.env.VITE_SENTRY_RELEASE 추가. .env.local.example 에 항목 추가.
3. .github/workflows/deploy.yml 의 프론트 빌드 스텝에 VITE_SENTRY_RELEASE=${{ github.sha }} 를 주입한다. 소스맵 업로드가 이미 있으면 같은 release 이름을 쓰는지 확인한다.
4. functions/src/sentry.ts: environment 를 process.env 기반으로, tracesSampleRate 0.1, release 를 env(FUNCTIONS 배포 시 주입 가능하면 SHA, 아니면 package.json version)로. 수동 타입 대신 @sentry/node 의 실제 타입을 import 한다.
5. docs/MONITORING_GUIDE.md 에 "Sentry" 섹션을 추가한다: 프로젝트 3개, 각 환경변수, release 확인 방법, 노이즈 필터 위치(src/lib/sentry.ts ignoreErrors, sentry-noise-filter 스킬). 문서 마지막 갱신은 2026-07-31 이고 Sentry 언급이 0건이다.

완료 기준: 테스트 통과, `npm run build` 시 release 가 번들에 들어가는 것을 grep 으로 확인해 보고한다.
```

#### 프롬프트 6. API requestId·구조화 로깅·요청 타임아웃

```
목표: Cloud Run API 에 요청 추적 키와 구조화 로그, 요청 타임아웃을 넣는다. 현재 requestId/x-request-id/pino/morgan 검색 결과 0건이고 server.requestTimeout 설정도 없다.

근거:
- api/src/middleware/errorHandler.ts:28-33 은 method/path 만 기록해 Sentry 이벤트와 로그를 상관시킬 키가 없다.
- api/src/lib/notification.ts:52,59, api/src/lib/seed.ts:84 등이 raw console.log + 문자열 보간 → Cloud Logging 에서 severity 필터가 안 된다. docs/MONITORING_GUIDE.md:34 의 로그 필터 안내가 실제로 작동하지 않는다.
- 통계가 최대 30만 건을 로드하는 구조(api/src/lib/statsGuard.ts:22)라 장기 요청이 인스턴스를 무한정 점유한다.

작업 순서:
1. pino 를 api 에 추가하고 api/src/lib/logger.ts 를 만든다. Cloud Logging 이 인식하는 필드명(severity, logging.googleapis.com/trace)으로 매핑한다. GCP 환경에서는 X-Cloud-Trace-Context 헤더에서 trace 를 추출한다.
2. requestId 미들웨어: 들어오는 x-request-id 가 있으면 사용, 없으면 crypto.randomUUID(). res.setHeader 로 반환하고 req 에 부착. 테스트: 응답 헤더에 x-request-id 존재.
3. errorHandler.ts 에서 Sentry.setTag('requestId', …) 와 로그에 requestId 포함.
4. 기존 console.log/warn/error 호출을 logger 로 치환한다. 단 테스트가 console 출력을 검사하는 곳(addressLookup.routes.test.ts 등)은 테스트도 함께 수정한다.
5. api/src/index.ts 의 server.listen 뒤에 server.requestTimeout = 60000, server.headersTimeout = 65000 을 설정한다. Cloud Run 요청 타임아웃(기본 300초)보다 짧아야 한다. Prisma 쪽은 DATABASE_URL 에 statement_timeout 을 주는 방식을 검토만 하고 결정 사항으로 보고한다.
6. docs/MONITORING_GUIDE.md 의 로그 필터 예시를 새 필드명에 맞게 갱신한다.

완료 기준: API 테스트 통과, 로컬 `npm run api:dev` 로 한 요청을 보내 JSON 한 줄 로그와 x-request-id 헤더를 확인해 붙인다.
```

#### 프롬프트 7. 프론트 페칭 실패를 화면에 드러내기 (에러 상태 UI)

```
목표: 목록 화면에서 API 실패가 "조회된 데이터가 없습니다" 로 표시되는 문제를 고친다. 현재 페칭 훅 대부분이 catch { toast.error('...실패') } 만 하고 목록을 [] 로 남겨, 사용자가 실패를 정상 상태로 오해하고 재시도 수단도 없다.

근거:
- src/components/admin/ClientListView.tsx:141-144 가 전형: loading ? 스피너 : length === 0 ? 빈 문구. 에러 분기 없음.
- src/components/admin/hooks/useClientManager.ts:106-108, src/components/admin/statistics/CategoryStatsTab.tsx:63 은 서버가 준 body.error 메시지를 버린다. 반면 AgeStatsTab.tsx:51 은 살린다 — 불일치.
- src/lib/api/client.ts:123 이 ApiError(status, message, body) 를 던지는데 src/components/** 에서 ApiError 를 import 하는 곳이 0건이다.
- useState<string|null> 형태의 에러 상태를 두는 파일은 16개뿐.

작업 순서:
1. src/components/common/ListStateView.tsx 를 만든다: props { loading, error, isEmpty, emptyMessage, onRetry, children }. 에러일 때 서버 메시지 + "다시 시도" 버튼, 로딩 스피너, 빈 문구, 정상 children 순서로 분기. 다크모드·aria-live 포함. RTL 테스트 4분기 먼저 작성.
2. src/lib/api/client.ts 옆에 getApiErrorMessage(err): string 헬퍼를 만든다 — ApiError 면 body.error ?? message, 그 외 Error 면 message, 아니면 기본 문구. 테스트 추가.
3. 적용 대상은 5개 관리자 목록 화면으로 한정한다: ClientManager(useClientManager), EmployeeManager(useEmployeeManager), PartnerManager(usePartnerManager), EnrollmentManager, CategoryTreeManager(useCategoryTree). 각 훅에 error 상태와 retry 함수를 추가하고, 렌더를 ListStateView 로 감싼다. 기존 훅 테스트(src/__tests__/hooks/useClientManager.test.ts 등)에 "페칭 실패 시 error 가 세팅되고 retry 로 재조회" 케이스 추가.
4. 통계 탭 3종(AgeStatsTab/CategoryStatsTab/ClientStatsTab)은 catch 에서 getApiErrorMessage 만 적용하고 구조 변경은 하지 않는다(프롬프트 12 에서 통합 예정).

완료 기준: 테스트 통과. 적용한 화면 5개와 아직 미적용인 목록 화면 목록을 보고한다.
```

#### 프롬프트 8. ErrorBoundary 공백과 API 응답 런타임 검증

```
목표: (1) 슈퍼관리자 레이아웃과 공개 경로(lightEntry) 에 ErrorBoundary 를 넣고, (2) 핵심 API 응답 5종에 zod 런타임 검증을 붙인다.

근거:
- src/components/superAdmin/SuperAdminLayout.tsx:273-283 은 Suspense 만 있고 ErrorBoundary 가 없다. src/components/admin/AdminLayout.tsx:308 은 <ErrorBoundary inline resetKey={location.pathname}> 으로 라우트 단위 격리를 한다 — 이 패턴을 복제한다.
- src/lightEntry.tsx 전체에 ErrorBoundary 가 없고 Sentry 도 의도적으로 제외돼, 공개 랜딩·로그인 페이지 크래시가 백지 화면 + 무보고가 된다.
- src/lib/api/client.ts:127 res.json() as Promise<T> — 무검증 타입 단정. zod 는 이미 의존성에 있으나 src/schemas/ 4개 파일은 Firestore 컨버터 전용이다.

작업 순서:
1. SuperAdminLayout 에 AdminLayout:308 과 동일한 ErrorBoundary 를 추가. lightEntry 에는 경량 폴백(새로고침 버튼 + 문구)을 가진 ErrorBoundary 를 추가. 각 RTL 테스트에서 자식이 throw 하면 폴백이 렌더되는지 확인.
2. src/lib/api/client.ts 의 apiFetch 에 선택 인자 schema?: ZodType<T> 를 추가한다. 주어지면 safeParse 하고, 실패 시 개발 모드에서는 throw, 프로덕션에서는 Sentry.captureMessage(엔드포인트·issues 요약) 후 데이터를 그대로 반환한다(사용자 화면을 깨지 않기 위해). 테스트: 스키마 불일치 시 캡처 호출.
3. src/schemas/api/ 에 스키마 5개를 만들고 해당 클라이언트에 연결한다: GET /clients(목록·페이지 봉투 두 형태 모두), GET /categories, GET /performance-records, GET /enrollments, GET /organizations/me. 스키마는 src/types/ 의 기존 타입에서 z.infer 가 일치하도록 작성하고, 타입 동치 테스트(expectTypeOf)를 추가한다.
4. 나머지 엔드포인트는 건드리지 않는다.

완료 기준: 테스트 통과. 스키마와 기존 타입이 어긋난 필드가 발견되면(있을 가능성 높음) 고치지 말고 목록으로 보고한다.
```

---

### P2 — 품질·테스트

#### 프롬프트 9. E2E 인증 픽스처와 로그인 후 핵심 흐름 3개

```
목표: Playwright 에 인증 상태 픽스처를 만들고 로그인 후 핵심 흐름 3개를 E2E 로 덮는다. 현재 e2e/ 14 spec 55 test 는 전부 비로그인 표면(랜딩·약관·기관신청·a11y)이고, 실적 입력이라는 제품 핵심을 한 번도 보지 않는다.

근거:
- playwright.config.js 에 storageState·setup project 없음. e2e/core-workflows.spec.ts:48,55 두 개가 "로그인 진입"과 "미인증 차단"만 확인.
- 로그인 스위치: .env.local 의 VITE_USE_EMULATOR=true 로 Firebase Auth 에뮬레이터(9099) 사용 가능. functions/src/__tests__/emulator.setup 에 에뮬레이터 부트 코드가 있다.
- .github/workflows/ci.yml:252 browser 잡이 이미 Playwright 를 돌리므로 에뮬레이터 기동 스텝만 추가하면 된다. API 는 Cloud Run 이 아니라 로컬 `npm run api:dev` + TEST_DATABASE_URL 이 필요하다 — 이 부분은 ci.yml 의 api 잡에 통합 테스트용 DB 시크릿이 들어오는 시점과 맞물린다(프롬프트 10).

작업 순서:
1. e2e/auth.setup.ts: 에뮬레이터에 admin 사용자 1명·employee 1명을 REST 로 생성하고 커스텀 클레임(orgId, role)을 부여한 뒤 로그인해 storageState 를 e2e/.auth/{admin,employee}.json 으로 저장한다. .gitignore 에 e2e/.auth/ 추가.
2. playwright.config.js 에 setup project 와 dependencies 를 구성한다. 기존 55개 테스트는 비인증 project 로 유지한다.
3. 시나리오 3개를 작성한다:
   a. 관리자가 이용자를 1명 등록하고 목록에서 검색해 찾는다.
   b. 직원이 개별 실적(INDIVIDUAL) 1건을 입력하고 내 실적 목록에서 확인한다.
   c. 권한 none 역할(nutritionist)이 /admin/records 진입 시 차단된다(프롬프트 1의 서버 게이트 회귀 방어).
   각 테스트는 API 가 로컬로 떠 있어야 하므로 process.env.E2E_API_BASE 가 없으면 test.skip 한다.
4. ci.yml browser 잡에 에뮬레이터 기동을 추가하되, API 기동은 TEST_DATABASE_URL 시크릿이 CI 에 등록된 뒤 켜도록 if 조건을 둔다. 로컬 실행 절차를 e2e/README.md 에 적는다.

완료 기준: 로컬에서 `npm run test:e2e` 가 3개 시나리오를 통과하는 스크린샷 또는 리포트를 붙인다. CI 에서 skip 되는 조건을 명시해 보고한다.
```

#### 프롬프트 10. API 통합 테스트를 CI 에 편성하고 API 자동 배포 켜기

```
목표: api/src/__tests__/integration/ 가 CI 에서 실제로 돌게 하고, 그 뒤 .github/workflows/deploy-api.yml 의 push 트리거 주석을 해제해 Cloud Run API 자동 배포를 켠다.

근거:
- deploy-api.yml:33-49 의 자동화 체크리스트가 남은 유일한 블로커를 "integration 테스트가 CI 에서 실제로 돌기 시작하는 시점"으로 명시. :47-51 이 주석 처리된 push 블록.
- integration/dbConstraints.integration.test.ts(268줄)는 TEST_DATABASE_URL 미설정 시 skip. integration/setup.ts:22-32 에 운영 DB 오접속 가드가 있다.
- CLAUDE.md 절대 규칙 2: migration 과 deploy 는 한 run 에 하나의 operation 만.

작업 순서:
1. ci.yml 의 api 잡에 PostgreSQL 16 service container 를 추가하고 TEST_DATABASE_URL 을 그 컨테이너로 지정한다(Neon 이 아니라 CI 로컬 PG — 시크릿 불필요). prisma migrate deploy 를 먼저 실행한 뒤 vitest 를 돌린다. integration 테스트가 skip 이 아니라 실제 pass 로 나오는지 로그로 확인한다.
2. api/prisma/migrations 전체가 빈 PG 에서 순서대로 적용되는지가 여기서 처음 검증된다. 실패하면 마이그레이션을 고치지 말고 실패 내용을 보고한다.
3. 1이 통과한 뒤 별도 커밋으로 deploy-api.yml:47-51 주석을 해제한다. 트리거 경로 필터는 api/** 로 제한하고, workflow_run 으로 CI 성공 뒤에만 실행되도록 deploy.yml 과 같은 방식을 쓴다. 기본 operation 은 deploy_only 로 하고 migrate_only 는 수동(workflow_dispatch) 유지.
4. .agent/workflows/cloud-run-deploy.md 와 CLAUDE.md 의 "Cloud Run API 는 포함되지 않는다" 서술을 갱신한다. 메모리 파일 github-actions-expired-manual-deploy 의 내용도 사용자가 갱신할 수 있게 변경 요약을 남긴다.

완료 기준: CI 가 녹색이고 integration 테스트 pass 카운트가 로그에 보인다. 자동 배포 첫 실행은 하지 말고(푸시 금지) 주석 해제 diff 만 준비해 보고한다.
```

#### 프롬프트 11. 거대 컴포넌트 3개 훅 추출과 테스트

```
목표: 테스트가 없는 최대 화면 3개에서 로직을 훅으로 추출하고 훅 단위 테스트를 붙인다. 기존 useClientManager 패턴(훅 테스트로 Manager 검증)이 이미 검증된 전략이다.

대상과 근거:
1. src/components/admin/CategoryTreeManager.tsx:19-702 — 683줄 단일 함수. 로직은 useCategoryTree 로 빠져 있지만 렌더에 트리·우측 상세 패널·일괄 삭제 모달·통계 카드(:649)가 섞여 있다. 그리고 src/hooks/useCategoryTree.ts 자체가 512줄·useState 18개·반환 키 49개다.
2. src/components/admin/RecordBulkRegisterModal.tsx (604줄) — 테스트 없음. 이름이 비슷한 RecordBulkUploadModal 은 테스트가 있다.
3. src/components/employee/InstructorAttendancePage.tsx:214-534 AttendanceCheckPanel — useState 6개, Promise.all 페칭(:245-266), 오프라인 큐 병합(:232-242), 낙관적 토글(:277-306), 렌더가 한 함수. 강사 사용 빈도 1위 화면.

작업 순서(대상마다 별도 커밋):
- 각 대상에 대해 먼저 현재 동작을 고정하는 RTL 특성화 테스트(characterization test)를 3~5개 쓴다. 이것이 리팩토링 안전망이다.
- CategoryTreeManager: useCategoryTree 를 useCategoryData(조회·캐시), useCategorySelection(선택·펼침 상태), useCategoryBulkOps(일괄 등록·삭제) 3개로 나눈다. 반환 키는 훅당 15개 이하. 컴포넌트에서 통계 카드와 일괄 삭제 모달을 별 파일로 뺀다. 목표: CategoryTreeManager.tsx 400줄 이하.
- RecordBulkRegisterModal: 폼 상태·검증·제출을 useRecordBulkRegister 훅으로 추출하고 훅 테스트(정상 제출, 검증 실패, API 실패)를 쓴다.
- AttendanceCheckPanel: useAttendanceCheck(categoryId, date) 로 페칭·오프라인 병합·낙관적 토글을 추출. 오프라인 큐 병합은 순수 함수로 분리해 단위 테스트한다.
- vitest.config.js 의 커버리지 래칫(lines 32 / statements 31 / functions 23 / branches 21)을 새 실측치 -1pt 로 올린다.

완료 기준: 특성화 테스트가 리팩토링 전후 모두 통과, 신규 훅 테스트 통과, 파일 줄수 전후 표, 커버리지 전후 수치 보고. UI 동작·문구는 바꾸지 않는다.
```

#### 프롬프트 12. 중복 패턴 통합 — 통계 탭·이용자 검색·모달 프리미티브

```
목표: 세 가지 복붙 패턴을 공통 구현으로 모은다. 서로 독립이니 항목별 커밋.

1) 통계 탭 3중 복붙
- src/components/admin/statistics/AgeStatsTab.tsx:30-68 과 CategoryStatsTab.tsx:29-67 은 (a) exporting 상태 + handleExportStatsExcel, (b) getXxxStats({from,to,categoryIds}) + cancelled 가드 useEffect, (c) getGroupKey/groupDepth 소계 useMemo 가 변수명만 다르다. ClientStatsTab.tsx 도 동류.
- useStatsTab({ fetcher, exporter, grouper }) 훅으로 통합한다. 먼저 세 탭의 현재 렌더 결과를 고정하는 특성화 테스트를 쓴다. 통합 후 파일당 줄수를 보고한다.
- 이 세 파일의 하드코딩 색상(AgeStatsTab.tsx:208,274,276 / CategoryStatsTab.tsx:179,246,248,419,470 / ClientStatsTab.tsx:82,87,94,96,119,144 의 text-gray-*)을 surface-* 토큰 + dark: 짝으로 교체한다. .agent/skills/dark-mode-audit/SKILL.md 의 규칙을 따른다.

2) 이용자 검색 디바운스 4중
- src/components/admin/IndividualForm.tsx:55-74(300ms), RecordCreatePanel.tsx:94-105, EnrollmentPanels.tsx:90(200ms), statistics/ClientStatsTab.tsx 가 각자 디바운스 검색을 구현하고 간격도 다르다.
- src/hooks/useClientSearch(term, { debounceMs = 300 }) 훅 하나로 통합하고 AbortController 로 이전 요청을 취소한다(현재 저장소에 AbortController 사용 0건 — apiFetch 가 signal 을 받도록 src/lib/api/client.ts 확장 필요, in-flight 합치기 로직 :21 과 충돌하지 않게 GET 캐시 키에 영향 주지 않는 방식으로).
- 훅 테스트: 디바운스, 취소, 빈 문자열 시 미호출.

3) 모달 프리미티브 채택
- src/components/common/Modal.tsx 는 포커스 트랩·role="dialog"·aria-modal·Escape·포커스 복원·스크롤 잠금을 갖췄는데 사용자가 3개뿐이고, fixed inset-0 으로 직접 만든 모달이 20개 파일이다.
- 이번엔 5개만 이관한다: RecordBulkRegisterModal, CategoryBulkRegisterModal, ClientBulkUploadModal, AskAIModal, OrgBulkRegisterModal. 각 모달에 "Escape 로 닫힘", "열릴 때 첫 포커스 요소로 이동" RTL 테스트를 먼저 추가한다.
- src/components/common/ConfirmModal.tsx:60-82 의 중복 포커스 트랩은 Modal 을 재사용하도록 바꾼다.

완료 기준: 테스트 통과. 미이관 모달 15개 목록을 후속 과제로 보고한다.
```

#### 프롬프트 13. 폼 label 연결과 a11y 회귀 테스트

```
목표: <label> 과 <input> 의 htmlFor/id 연결률을 올린다. 현재 src/components/** 에 <label> 111개 중 htmlFor 9개(8%). htmlFor 를 쓰는 파일은 ClientFilterBar.tsx 와 CounselingRecordForm.tsx 둘뿐이다.

근거:
- src/components/admin/ClientCreateModal.tsx:171-330 이용자 등록 폼 8개 필드(이름·생년월일·성별·연락처·주소·행정동·소득구분·메모) 전부 <label className="block …"> + 형제 <input> 구조로 암묵 연결도 아니다. 스크린 리더에서 필드명이 읽히지 않는다.
- @axe-core/playwright 가 이미 설치돼 있고 e2e/ 에 a11y spec 9개가 있다.

작업 순서:
1. src/components/common/Field.tsx 를 만든다: useId() 로 id 를 생성해 label htmlFor 와 자식 input id 를 자동 연결. props { label, required, hint, error, children(render prop 으로 id 전달) }. RTL 테스트: getByLabelText 로 input 을 찾을 수 있어야 한다.
2. 적용 대상 4개 폼: ClientCreateModal, ClientDetailPage 편집 폼, EmployeeManager 우측 편집 폼(EmployeeManager.tsx:63-77 상태 부분), IndividualForm. 각 폼에 getByLabelText 기반 테스트를 추가한다(기존 테스트가 getByPlaceholderText 등으로 찾고 있으면 getByLabelText 로 바꾼다).
3. 아이콘 버튼 aria-label 누락 2곳: src/components/employee/MyRecords.tsx:210(삭제 버튼), src/components/admin/AdminLayout.tsx:290-298(title 만 있음) 에 aria-label 추가.
4. ci.yml:98 의 a11y 아이콘 라벨 검사 스크립트가 있다. 같은 방식으로 "htmlFor 없는 label 개수"를 세는 래칫 검사를 추가한다(현재 실측 -0 을 상한으로).

완료 기준: 테스트 통과, htmlFor 연결률 전후 수치 보고.
```

---

### P3 — 백엔드 구조·성능

#### 프롬프트 14. Prisma 에러 전역 매핑과 서비스 계층 이관

```
목표: (1) errorHandler 에 Prisma 에러 코드 매핑을 추가해 9곳 복붙을 제거하고, (2) routes/users.ts 의 prisma 직접 호출을 userService 로 옮긴다.

근거:
- api/src/middleware/errorHandler.ts:19 에 P2002/P2025 처리가 없다. P2002 → 409 매핑이 routes/categories.ts:371,392, clients.ts:286, master.ts:52,78, partners.ts:91,133, users.ts:140, services/clientBulkService.ts:402, performanceRecordService.ts:271,430 에 동일 보일러플레이트로 복붙돼 있다. P2025 는 organizations.ts:486 한 곳만 처리 → 나머지 update/delete 에서 동시 삭제가 겹치면 500.
- routes/users.ts 는 636줄에 prisma 호출 31회. services/userService.ts 가 존재하는데 절반만 이관됐다. 반례로 routes/categories.ts·clients.ts·performanceRecords.ts 는 prisma 호출 0회다.

작업 순서:
1. errorHandler 에 Prisma.PrismaClientKnownRequestError 분기 추가: P2002 → 409 { error: '이미 존재하는 데이터입니다.' , field?: meta.target }, P2025 → 404, P2003(FK) → 400. 테스트를 먼저 쓴다(errorHandler 단위 테스트가 있으면 추가).
2. 위 9곳의 로컬 P2002 처리를 제거한다. 단 각 곳이 내던 한국어 메시지가 전역 메시지보다 구체적이면(예: "동일한 이름의 사업이 이미 있습니다") 그 라우트는 유지하고 목록으로 보고한다. 기존 라우트 테스트가 409 메시지를 검사하므로 하나씩 돌려 확인한다.
3. routes/users.ts 의 prisma 호출을 services/userService.ts 로 이관한다. 라우트는 zod 검증·권한 확인·응답만 남긴다. 기존 users.*.routes.test.ts 8개가 prisma 를 mock 하므로 mock 대상이 서비스로 바뀌어도 통과하도록 조정한다. 목표: routes/users.ts 300줄 이하, prisma 호출 0회.
4. routes/organizations.ts(527줄/21회), feedbacks.ts(431줄/14회)는 이번에 건드리지 않고 후속 과제로 보고한다.

완료 기준: API 테스트 통과, 제거한 보일러플레이트 줄수와 users.ts 전후 줄수 보고.
```

#### 프롬프트 15. 통계 집계 SQL 이관 — 1단계 동등성 테스트

```
목표: statisticsPerformanceService 를 groupBy/COUNT(DISTINCT) 로 옮기기 위한 선행 조건인 동등성 테스트를 만든다. 이번 프롬프트에서는 집계 구현을 바꾸지 않는다.

근거:
- api/src/services/statisticsPerformanceService.ts:105-124, :275-288, :397-424 세 함수가 findMany 로 기간 내 실적 전량을 메모리에 올려 Set 으로 실인원을 센다. groupBy 0회. api/src/lib/statsGuard.ts:22 가 30만 건 상한으로 막고 있고 :9-12 주석이 "동등성 통합 테스트를 갖춘 뒤" 이관하라고 명시한다.
- 이 파일(526줄)에 대응하는 단위 테스트가 없다. statisticsHelpers.test.ts 는 헬퍼만 덮는다.
- 실제 DB 테스트 인프라는 api/src/__tests__/integration/ 에 있다(TEST_DATABASE_URL, setup.ts 의 운영 DB 가드).

작업 순서:
1. api/src/__tests__/integration/statisticsEquivalence.integration.test.ts 를 만든다. 시드: 기관 2개, 사업 트리 3단, 이용자 30명(성별·연령 분포), 실적 5유형 각각 수십 건(같은 이용자 중복 참여, soft delete 된 행, 타 기관 행 포함). 시드는 결정적(seed 고정)이어야 한다.
2. 현재 JS 구현의 결과를 스냅샷이 아니라 명시적 기대값(직접 계산한 실인원·연인원·성별·유무료 합)으로 고정한다. 세 함수 각각 최소 6개 케이스(기간 경계, 카테고리 하위 포함, 타 기관 제외, soft delete 제외, 빈 결과, 5유형 혼합).
3. 같은 테스트 파일에 "SQL 구현 자리표시자"를 describe.skip 으로 만들어, 다음 단계에서 구현을 바꾼 뒤 skip 만 풀면 같은 기대값으로 검증되게 한다.
4. 프롬프트 10 이 끝나 CI 에 PG 컨테이너가 있으면 이 테스트도 CI 에서 실행된다. 아니면 로컬 실행 결과를 붙인다.

완료 기준: 통합 테스트가 현재 구현으로 전부 통과. 세 함수의 입력 조합과 기대값 표를 보고한다. 집계 로직은 한 줄도 바꾸지 않는다.
```

#### 프롬프트 16. 스키마 인덱스·soft delete 정리 (additive 마이그레이션)

```
목표: 누락된 복합 인덱스를 추가하고 중복 인덱스를 제거하는 additive 마이그레이션을 만든다. CLAUDE.md 절대 규칙 2(migrate_only → deploy_only 순서)를 따른다.

근거 (api/prisma/schema.prisma):
- PerformanceRecord 에 (organizationId, recordType, date) 복합 인덱스 없음(:354-360). recordType 필터는 statisticsPerformanceService.ts:270, performanceRecordService.ts:106 에서 상시.
- statisticsClientService.ts:52-58 은 organizationId+clientId+recordType+date 로 조회하나 clientId 단일 인덱스만(:357).
- User 에 (organizationId, status) 없음 — routes/users.ts:69 가 status:'active' 상시 필터.
- Feedback 목록이 createdAt desc 정렬(routes/feedbacks.ts:249)인데 (organizationId, status, createdAt) 없음(:497-499).
- Category.assignedUserIds/instructorUserIds/assignedTeamIds 가 String[] 이고 { has: uid } 로 필터(middleware/auth.ts:295-308)되는데 GIN 인덱스가 마이그레이션 전체에 0건.
- 중복: @@unique([organizationId, …]) 가 선행 인덱스를 만드는데 @@index([organizationId]) 를 별도 선언한 곳 6개 — :88, :134, :146, :159, :171, :226.

작업 순서:
1. 스키마에 위 복합 인덱스 4개를 추가하고 중복 6개를 제거한다. GIN 은 Prisma 가 `@@index([assignedUserIds], type: Gin)` 으로 지원하는지 확인하고, 안 되면 마이그레이션 SQL 에 수동으로 CREATE INDEX … USING GIN 을 추가한다.
2. `npm run api:db:migrate` 로 마이그레이션을 생성한다. 이름은 20260903000000_add_composite_indexes. 생성된 SQL 에 CREATE INDEX CONCURRENTLY 를 쓸 수 있는지 검토한다(Prisma 마이그레이션은 트랜잭션 안에서 실행되므로 CONCURRENTLY 불가 — 이 제약을 SQL 주석에 남기고 20260822000000 마이그레이션의 주석 스타일을 따른다).
3. api/src/__tests__/migrationContracts.test.ts 에 새 인덱스 존재를 계약으로 추가한다.
4. soft delete 4종 병존(PerformanceRecord.deletedAt 확장 자동 주입 / Organization status+deletedAt+purgedAt / User disabledAt+status / Feedback 하드삭제)은 이번에 바꾸지 않는다. 대신 api/src/lib/prisma.ts:7 SOFT_DELETE_MODELS 위에 현재 4종의 위치와 통일 방향을 주석으로 기록하고 결정 사항으로 보고한다.

완료 기준: 마이그레이션이 빈 PG 에서 적용되고(integration setup 활용) API 테스트 통과. 운영 적용은 하지 않는다 — deploy-api.yml migrate_only 를 사용자가 수동 실행하도록 절차만 보고한다.
```

---

### P4 — 저비용 정리 (한 프롬프트로 묶어 실행)

#### 프롬프트 17. 소규모 정리 묶음

```
목표: 각각 30분 이내인 정리 항목을 항목별 커밋으로 처리한다. 순서 무관.

1. index.html:8-9 의 fonts.googleapis.com / fonts.gstatic.com preconnect 는 사용하지 않는 대상이다(실제 폰트는 :14 jsdelivr Pretendard). 둘을 제거하고 cdn.jsdelivr.net preconnect 를 추가한다. 폰트 자체 호스팅(public/fonts/ + font-display: swap + SW precache)은 별도 판단이 필요하니 번들 크기 영향만 계산해 보고한다.
2. vite.config.js:65 chunkSizeWarningLimit 500 인데 상위 4청크(firebase-db 528KB, recharts 364KB, react-vendor 332KB, xlsx 256KB)가 초과해 경고가 상시 발생한다. 600 으로 올리고 그 이유를 주석에 남긴다.
3. src/lib/holidayApi.ts:9,32,58 이 src/lib/api/ 밖에서 fetch 를 쓰고 src/lib/firestore/ 밖에서 Firestore 를 읽는다(규칙 6·7 위반). 페칭은 src/lib/api/holidays.ts 로, Firestore 읽기는 이미 있는 src/lib/firestore/holidays.ts 로 이관하고 src/lib/authFetch.ts(소비자가 holidayApi 하나)를 삭제한다. 테스트 먼저.
4. eslint.config.js:102-118 GUARD-3 의 files 를 src/components/** 에서 src/** 로 확대하고(src/lib/api/** 는 제외), no-restricted-imports 로 src/components/**·src/hooks/** 에서 firebase/firestore 직접 import 를 차단한다. 위반이 나오면 고치지 말고 목록만 보고한다(3번 이후엔 0건이어야 함).
5. src/hooks/useFeedbackManagement.ts:40 의 유일한 `: any` 를 타입으로 교체.
6. src/App.tsx:85 파일 중간의 import toast 를 상단으로 이동.
7. tsconfig.json 에 noImplicitOverride, noFallthroughCasesInSwitch 를 추가한다(에러 0건 예상). noUncheckedIndexedAccess 는 켜 보고 에러 개수만 세서 보고한 뒤 되돌린다.
8. scripts/ 의 완료된 일회성 마이그레이션 7종(migrateCustomClaims.ts, migrateOrgWorkflowToPg.ts, migrateUsersMirrorRemoval.ts, backfillFirstEmployee.ts, linkYiMongRyeong.mjs, setupInviteCode.mjs, syncFirestoreAndRdb.mjs)을 scripts/archive/ 로 이동한다. package.json 이나 문서에서 참조하는지 grep 후 이동.
9. functions/package.json 의 @emailjs/nodejs 는 functions/src/sendApprovalEmail.ts:4 주석에 nodemailer 로 대체됐다고 적혀 있다. 실제 import 가 0건이면 제거.
10. 루트의 2026-07-11개선보고서.md 와 ORIGINAL_REQUEST.md 를 docs/ 로 이동하고 CLAUDE.md 등의 링크를 갱신한다(scripts/check-doc-links.ts 가 CI 에서 검사한다).

완료 기준: 항목별 커밋 10개 이하, 전체 검사 통과, 각 항목 결과 한 줄씩 보고.
```

---

## 3. 실행 순서 제안

| 순서 | 프롬프트 | 이유 |
|---|---|---|
| 1 | 5 | 리스크 0, 효과 최대(Sentry release). 회귀 위험이 있는 다음 단계부터 리비전 추적이 되게 먼저 둔다 |
| 2 | 1, 2 | 보안 상위 1~4위가 같은 뿌리. 반나절 |
| 3 | 3, 4 | 남은 보안 항목 |
| 4 | 10 | 프롬프트 9·15·16 의 전제(CI 에 PG) |
| 5 | 7, 8 | 사용자가 체감하는 신뢰성 |
| 6 | 9 | E2E 인증 |
| 7 | 6, 14 | API 관측성·구조 |
| 8 | 11, 12, 13 | 프론트 부채 |
| 9 | 15, 16 | 통계 SQL 이관 준비·인덱스 |
| 10 | 17 | 틈틈이 |

프롬프트 1·2·3·4 는 배포 후 `.agent/workflows/push-deploy.md` 절차로 모니터링하고, 403 이 늘어난 사용자 문의가 오면 게이트 매핑을 재검토한다.

---

## 4. 마스터 실행 프롬프트

2절의 프롬프트 17개를 하나씩 붙여 넣는 대신, 아래 한 덩어리를 붙이면 3절 순서대로 웨이브 단위로 진행된다. 상세 근거·파일:라인은 이 문서 2절을 읽게 해서 재사용한다.

```
저장소 D:\apps\실적관리프로그램 에서 작업한다.

## 읽을 것
1. CLAUDE.md — 절대 규칙 7개, 커밋·테스트 정책.
2. docs/plans/2026-09-03-program-audit-scorecard.md — 2026-09-03 전수 감사 결과. 2절에 프롬프트 1~17이 있고 각각 근거를 파일:라인으로 달아 뒀다. 네가 할 일은 그 프롬프트들을 3절 실행 순서대로 수행하는 것이다. 프롬프트 본문을 매번 다시 읽고, 거기 적힌 "작업 순서"·"완료 기준"·"하지 말 것"을 그대로 따른다.

파일:라인은 커밋 bd4c5e3 기준이다. 어긋나면 grep 으로 다시 찾고, 근거 자체가 이미 해소됐으면 그 항목은 "해소됨"으로 보고하고 건너뛴다.

## 작업 원칙 (전 웨이브 공통)
- 버그·보안 수정은 재현 테스트를 먼저 쓰고 실패를 확인한 뒤 고친다.
- 요청한 변경만 한다. 주변 정리·리팩토링을 끼워 넣지 않는다.
- 웨이브마다 새 브랜치를 판다. 커밋은 한국어 Conventional Commits, 프롬프트가 "항목별 커밋"이라고 하면 쪼갠다.
- 푸시·PR·배포는 내가 지시할 때만. 특히 운영 migration 실행과 Cloud Run 배포는 절대 직접 하지 않는다 — 절차만 준비해 보고한다.
- 정책 결정이 필요한 지점은 멈추지 말고 "현재 동작 유지"를 기본값으로 구현한 뒤 결정 사항으로 보고한다.
- 검증 명령: `npm run type-check` / `npm run lint` / `npx vitest run` (루트), `cd api && npx vitest run`, 규칙·Functions 를 건드렸으면 `npm run test:rules:storage` 와 `cd functions && npm test`. 결과는 각색하지 말고 그대로 붙인다.

## 웨이브 구성 — 하나 끝날 때마다 멈추고 보고한 뒤 내 확인을 받는다

### 진행 상황 (2026-09-04 — 전 항목 완료)

| 웨이브 | 상태 | 비고 |
|---|---|---|
| W1~W9, W12 | ✅ 완료 | PR #94. 여기서 한 번 동결하고 나머지를 후속 PR로 나눴다. |
| W10 | ✅ 완료 | PR #97 — 정리 10건(프롬프트 17). |
| W11 | ✅ 완료 | PR #102 — `deploy-api.yml`을 `workflow_run`으로. 주석 해제가 아니라 재설계였다. |
| 프롬프트 12-3 | ✅ 완료 | PR #103 — 모달 5개 이관 + ConfirmModal 중복 트랩 제거. |
| 프롬프트 11 | ✅ 완료 | PR #104 — 거대 컴포넌트 3종 분해. 특성화 테스트 선행. |

배포 파이프라인 자체를 고친 PR이 넷 더 있다(#95 감사 게이트 OSV 대체 소스, #96 배포
진단·`npm ci --no-audit`, #99 Hosting 분리, #100·#101 Functions 재배포). 감사 항목은
아니지만 이 감사분을 운영에 반영하는 과정에서 드러난 것들이다.

**PR #94 를 동결한 이유** — 이미 커밋 30개·파일 130개다. 프롬프트 11(테스트 없는 화면 3개
분해)을 얹으면 사람이 리뷰할 수 있는 크기를 넘고, 보안 수정과 순수 리팩토링이 한 되돌림
단위에 묶인다. 문제가 생겼을 때 따로 되돌릴 수 없다.

**머지 전 남은 판단 2건** (PR 본문에도 적어 뒀다)
1. `notifications/admin-notice` 에서 employee 를 뺀 것이 맞는가.
2. employee·instructor 에게 `records: none` 을 건 기관이 실제로 있는가 — 있으면 모바일이 403 이다.

**머지 후 수동 1회** — `npx prisma migrate resolve --applied 20260903120000_baseline_drift_repair`


W1 (관측성 최소) — 프롬프트 5
  프론트 Sentry release 주입. 리스크 0, 효과 최대. 회귀 위험이 있는 W2 배포본부터 브라우저 에러를 리비전에 묶을 수 있어야 하므로 맨 앞에 둔다.

W2 (보안 P0 뿌리) — 프롬프트 1, 2
  4개 라우터 페이지 권한 게이트 + 이용자 PII 내보내기 스코프. 보안 상위 1~4위가 여기서 닫힌다.
  보고: 라우트별 적용 권한 표, notifications.ts:31 teamLeader 누락이 의도인지 판단, 프롬프트 2 의 (a)/(b) 선택 근거.

W3 (남은 보안) — 프롬프트 3, 4
  무제한 findMany·피드백 남용 봉합, 메일 HTML 이스케이프·로그 마스킹·Storage 규칙·Swagger.
  보고: 엔드포인트별 최대 응답 행 수 전후 표.

W4 (테스트 기반) — 프롬프트 10
  CI 에 PostgreSQL 컨테이너를 붙여 integration 테스트를 실제로 돌린다. W6·W9 의 전제다.
  deploy-api.yml 주석 해제는 diff 만 준비하고 커밋은 하되 푸시하지 않는다.

W5 (사용자 체감 신뢰성) — 프롬프트 7, 8
  페칭 실패의 화면 표면화, ErrorBoundary 공백, API 응답 zod 검증 5종.

W6 (E2E) — 프롬프트 9
  인증 픽스처 + 로그인 후 흐름 3개. W2 의 서버 게이트 회귀 방어가 여기 포함된다.

W7 (API 구조) — 프롬프트 6, 14
  requestId·구조화 로깅·요청 타임아웃, Prisma 에러 전역 매핑, users.ts 서비스 이관.

W8 (프론트 부채) — 프롬프트 11, 12, 13
  거대 컴포넌트 훅 추출, 중복 패턴 통합, label 연결·a11y 래칫. 특성화 테스트를 반드시 먼저 쓴다.

W8 잔여 — 정리됨
  프롬프트 12-3(모달 5개 이관 + ConfirmModal 중복 트랩 제거)은 PR #103에서 끝냈다.
  미이관 모달 16개 목록은 그 PR 본문에 있다.
  프롬프트 11(거대 컴포넌트 3종 분해)은 PR #104에서 끝냈다.

  남긴 것 두 가지는 그대로 남긴다.
  · 프롬프트 12-2 검색 디바운스는 4곳 중 2곳만 이관했다. EnrollmentPanels는 페이지네이션+
    등록자 필터, RecordCreatePanel은 이용자·단체를 한 타이머로 동시 검색해 계약이 다르다 —
    절반만 옮기면 타이머가 오히려 둘이 된다.
  · 프롬프트 13의 IndividualForm·EmployeeManager는 label이 각각 1개(체크박스 감싸기)·0개라
    연결할 대상이 없다. 라벨을 새로 만드는 것은 접근성 수정이 아니라 디자인 변경이다.

W9 (통계·스키마) — 프롬프트 15, 16
  집계 동등성 테스트(구현은 안 바꾼다), additive 인덱스 마이그레이션.

W10 (정리) — 프롬프트 17
  소규모 항목 10개.

W12 (마이그레이션 드리프트 보정) — CI가 새로 찾아낸 것 ✅ 코드 완료 / 운영 적용 대기
  schema.prisma와 마이그레이션 이력이 어긋나 있었다. 빈 PostgreSQL에 기존 25개를 전부
  적용해도 아래가 만들어지지 않아 통합 테스트 beforeAll이 P2022로 죽었다:
    enum EmploymentStatus
    users.disabledAt, users.status
    organizations.activeFiscalYear
    categories.isMealService
    payments 테이블 전체 (CREATE TABLE 자체가 이력에 없음)
  운영 DB에는 db push·수동 DDL로 들어가 있어 드러나지 않았다 — 유일한 검증 수단이
  "운영에 적용해 보기"였던 탓이다. 그 결과 DB를 새로 세울 수 없었다(재해 복구·스테이징·
  신규 리전).

  처리: 20260903120000_baseline_drift_repair 추가.
   - DDL은 `prisma migrate diff --from-empty --to-schema-datamodel`이 낸 것을 그대로
     옮겼다 — db push가 운영에 만들었을 정의와 같다. 운영 DB 접근 없이 확보 가능하다.
   - 모든 문을 IF NOT EXISTS로 감쌌다(CREATE TYPE·FK는 DO 블록). resolve를 빠뜨리고
     실수로 실행해도 기존 객체를 건드리지 않는다.
   - enum·테이블·컬럼·인덱스·FK 5개 축을 정본 DDL과 대조해 드리프트 0을 확인했고,
     CI의 빈 DB가 실제 적용까지 검증한다.

  ⚠️ 남은 일 — 운영 적용(사용자 수행):
     npx prisma migrate resolve --applied 20260903120000_baseline_drift_repair
   운영에는 이미 객체가 있으므로 **적용 표시만** 한다. DDL을 실행하지 않는다.
   이걸 하지 않으면 다음 migrate_only 실행이 이 마이그레이션을 운영에 적용하려 든다
   (IF NOT EXISTS라 무해하게 통과하겠지만, 이력을 정직하게 맞추는 편이 낫다).
   CLAUDE.md 절대 규칙 2에 따라 migrate_only와 deploy_only는 별도 run으로 나눈다.

  후속 권장: 운영에서 pg_dump --schema-only 를 떠 이 마이그레이션이 만드는 정의와
  실제 운영 DDL이 일치하는지 한 번 대조한다. 어긋나면 신규 환경이 운영과 달라진다.

W11 (API 자동 배포 게이팅) — 프롬프트 10의 잔여분
  deploy-api.yml을 workflow_run 기반으로 바꿔 CI 성공 뒤에만 배포되게 한 다음
  자동 배포를 켠다. 프롬프트 10은 "주석 해제"로 봤지만 실제로는 재설계다 —
  migration-guard가 push 전용 필드(github.event.before)로 새 마이그레이션을
  판정하고, 세 잡의 if 조건이 전부 event_name == 'push'를 본다. 이전 SHA 판정·
  checkout ref·조건 세 벌을 함께 고쳐야 한다.
  선행 조건: W4의 CI가 실제로 초록인 것을 확인한 뒤.
  보고: 바뀐 트리거·조건 표, migration-guard가 새 이벤트에서도 fail-closed인지,
  자동 배포 첫 실행은 사용자 지시 후.

## 웨이브 보고 형식
- 변경 파일과 커밋 목록
- 신규/수정 테스트와 통과 결과 원문
- 프롬프트의 "완료 기준"이 요구한 표·수치
- 결정 사항 (내가 골라야 하는 것) — 각 항목에 네 추천안을 함께
- 다음 웨이브 착수 전 확인이 필요한 것

## 하지 말 것
- 웨이브를 건너뛰거나 합치지 않는다. W4 는 W6·W9 보다 먼저다.
- 감사 문서의 점수·서술을 고치지 않는다. 항목이 해소되면 보고에만 적는다 — 문서 갱신은 전체가 끝난 뒤 한 번에 한다.
- 운영 DB 마이그레이션 실행, `firebase deploy`, Cloud Run 배포, master 푸시 — 전부 금지.
- .env / .env.local / DATABASE_URL 을 열거나 출력하지 않는다.
```

### 웨이브별 예상 규모

| 웨이브 | 프롬프트 | 성격 | 배포 필요 |
|---|---|---|:---:|
| W1 | 5 | 설정 주입 | 예 |
| W2 | 1, 2 | 서버 인가 — 회귀 위험 있음(403 증가) | 예 |
| W3 | 3, 4 | 보안 — Functions·Rules 포함 | 예 |
| W4 | 10 | CI 전용 | 아니오 |
| W5 | 7, 8 | 프론트 UX | 예 |
| W6 | 9 | E2E 전용 | 아니오 |
| W7 | 6, 14 | API 내부 구조 | 예 |
| W8 | 11, 12, 13 | 프론트 리팩토링 — 특성화 테스트 필수 | 예 |
| W9 | 15, 16 | 테스트 + additive migration | migration 수동 |
| W10 | 17 | 잡정리 | 예 |
| W11 | 10 잔여 | 배포 트리거 재설계 — 워크플로만 수정 | 아니오 |
| W12 | (CI 발견) | 마이그레이션 드리프트 보정 ✅ | migrate resolve 수동 |

W2·W3 은 배포 후 [.agent/workflows/push-deploy.md](../../.agent/workflows/push-deploy.md) 로 모니터링한다. W9 의 마이그레이션은 절대 규칙 2에 따라 `migrate_only` → `deploy_only` 순서로 수동 실행한다.
