# 2차 전수 점검 — 오퍼스 실행 프롬프트 (2026-09-05)

1차 감사([2026-09-03-program-audit-scorecard.md](2026-09-03-program-audit-scorecard.md))는 W1~W12 전부 머지됐다(PR #94·#97·#102·#103·#104). 이 문서는 그 다음 라운드를 Claude Opus 5에 맡기기 위한 프롬프트다. 1차와 다른 점은 세 가지다.

1. **하네스 엔지니어링**을 독립 축으로 넣는다. 1차는 코드만 봤고, 에이전트가 일하는 환경(CLAUDE.md·hooks·skills·CI 게이트·문서)의 정확도는 재지 않았다.
2. **성능·최적화**를 점수 한 칸이 아니라 측정 기반 축으로 넣는다. 1차 "쿼리 성능 5.0"은 코드 읽기였고 실측이 없었다.
3. **배포 파이프라인 관측을 0단계**로 강제한다. 1차는 순서가 뒤집혀 완성된 보안 수정이 배포 뒤에 하루 갇혔다.

아래 코드 블록을 그대로 복사해 붙인다.

---

```
저장소 D:\apps\실적관리프로그램 에서 작업한다. 응답·커밋·주석은 전부 한국어.

## 읽을 것 (이 순서로, 전부)
1. CLAUDE.md — 절대 규칙 7개, "작업 스타일"의 마지막 항목(대규모 작업은 배포 파이프라인 점검을 먼저).
2. .agent/agents.md — 에이전트 행동 헌법. §0 SSOT 구조, §1 금지 목록 D7~D21.
3. docs/plans/2026-09-03-program-audit-scorecard.md — 1차 감사. 1절 점수표 30개 영역, 4절 "진행 상황"에 완료 표와 "남긴 것"이 있다. 이번 라운드의 기준선이다.
4. .agent/workflows/push-deploy.md, .agent/workflows/cloud-run-deploy.md — 배포 사슬과 모니터링 절차.
5. .github/workflows/ci.yml, deploy.yml, deploy-api.yml — 실제 게이트가 무엇인지 코드로 확인한다. 문서와 어긋나면 문서가 틀린 것으로 간주하고 기록한다.

## 이번 라운드의 목표
1차 감사 뒤의 새 기준선(master HEAD)에서 네 축을 점검하고, 결과를 **점수표 + 근거(파일:라인) + 실행 프롬프트**로 만든 뒤, 내 승인을 받아 웨이브 단위로 실행한다.

네 축:
  A. 성능·최적화 (실측 필수)
  B. 하네스 엔지니어링 (에이전트가 일하는 환경 자체의 품질)
  C. 보안 (1차 수정의 회귀 방어 확인 + 새 표면)
  D. 항목별 개선 (1차 점수표 30개 영역 재채점 + 1차가 "남긴 것"의 처리)

## 작업 원칙 (전 단계 공통)
- 관측한 것만 사실로 쓴다. "될 것이다"·"보통 그렇다"는 금지. 실행 결과·grep 결과·파일:라인을 붙인다.
- 버그·보안 수정은 재현 테스트를 먼저 쓰고 실패를 확인한 뒤 고친다.
- 요청한 변경만 한다. 주변 정리·리팩토링을 끼워 넣지 않는다.
- 단계·웨이브마다 새 브랜치. 커밋은 한국어 Conventional Commits(commitlint 강제). 항목이 독립적이면 커밋을 쪼갠다.
- 푸시·PR·배포·운영 migration은 내가 지시할 때만. 0단계의 관측용 커밋 하나만 예외로 미리 허용한다(아래).
- 정책 결정이 필요하면 멈추지 말고 "현재 동작 유지"를 기본값으로 구현한 뒤 결정 사항으로 보고한다.
- .env / .env.local / DATABASE_URL 을 열거나 출력하지 않는다. 시크릿 값은 "설정됨/미설정"으로만 말한다.
- 검증 명령: `npm run type-check` / `npm run lint` / `npx vitest run`(루트), `cd api && npx vitest run`, 규칙·Functions를 건드렸으면 `npm run test:rules` `npm run test:rules:storage` `cd functions && npm test`. 출력은 각색하지 말고 그대로 붙인다. 실패하면 실패했다고 쓴다.
- 서브에이전트·브라우저 자동화는 내가 시킬 때만(D18).

## 0단계 — 배포 파이프라인 관측 (내용 작업 착수 금지 조건)
1차의 교훈: 감사 본체 130파일을 먼저 머지했다가 Functions 배포가 IAM 세 겹으로 막혀 완성된 보안 수정이 하루 갇혔다. 이번엔 반대로 간다.

1. `gh run list --limit 10` 로 CI · Deploy · Deploy API 세 워크플로의 최근 결론을 확인한다. deploy.yml과 deploy-api.yml은 CI 성공 시 workflow_run으로 연쇄되므로 셋을 다 봐야 한다.
2. 마지막 master 머지의 사슬이 셋 다 초록이면 그 run URL 셋을 보고하고 1단계로 간다.
3. 하나라도 빨강·취소·미실행이면 **원인 진단이 이 라운드의 첫 웨이브(W0)** 가 된다. 진단 규칙:
   - 실패까지 걸린 시간이 첫 분류 신호다. 초 단위로 죽었으면 빌드 내용(컴파일·설치)이 아니라 실행 환경(IAM·빌더 이미지·시크릿 참조)이다.
   - "로그가 없다"는 우회할 장애물이 아니라 설명해야 할 상태다. 로그 미기록 자체가 증상(logWriter 권한 등)일 수 있다.
   - .agent/skills/troubleshoot-deployment/SKILL.md 의 절차를 따르고, 고칠 것은 별도 PR로 낸다. 내 승인 후 머지하고, 사슬이 끝까지 초록인 것을 **본 뒤에** 1단계로 간다.
4. 사슬이 초록이어도 최근 30일 내 실제로 Deploy API가 `deploy_only`까지 완주한 run이 없으면(즉 api/ 변경이 없어 스킵만 됐으면) 그 사실을 적고, 나에게 "api/ 를 건드리는 첫 웨이브 직전에 소형 관측 커밋으로 완주를 확인할 것"을 제안한다.
5. 1차 W12가 남긴 운영 작업 — `npx prisma migrate resolve --applied 20260903120000_baseline_drift_repair` — 이 실행됐는지 나에게 **묻는다**. 운영 DB에 접근하지 않는다. 답을 받기 전까지 마이그레이션을 추가하는 웨이브는 계획에만 넣고 실행하지 않는다.

## 1단계 — 점검 (읽기 전용, 코드 수정 없음)
결과물: docs/plans/2026-09-05-round2-audit-scorecard.md 한 파일. 1차 문서와 같은 구조(1절 점수표, 2절 프롬프트, 3절 실행 순서, 4절 마스터 프롬프트)를 따른다. 모든 근거는 파일:라인, 실측은 명령과 출력 원문.

### A. 성능·최적화 — 실측 없는 점수는 쓰지 않는다
프론트
- `npm run build` 를 돌려 청크별 크기를 표로 낸다. scripts/check-bundle-size.ts 의 임계와 현재 값의 여유를 적는다. 상위 5개 청크의 내용(어떤 라이브러리·화면)을 rollup 출력이나 소스맵 분석으로 특정한다.
- 라우트 43개 lazy 구조에서 초기 로드에 끼는 것(엔트리 2단 appEntry/lightEntry)을 확인하고, 첫 화면(직원 오늘 대시보드, 관리자 실적 입력)에 불필요하게 실리는 모듈을 찾는다.
- 렌더 성능: 목록이 큰 화면(이용자 목록, 실적 목록, 출석 체크 패널, 통계 탭 3종)에서 가상화 여부, 불필요한 리렌더(파생값을 매 렌더 재계산, 의존성 넓은 useEffect)를 코드로 찍는다. React 19 컴파일러 도입 여부를 결정 사항으로 낸다.
- 폰트 CDN 렌더 블로킹(1차 지적, 미처리)과 서비스워커 캐시 전략(scripts/generate-sw-config.ts) — 실적·이용자 API 응답이 캐시되는지, 되면 stale 위험이 있는지.
- web-vitals 가 수집되는 곳과 그 수치를 볼 수 있는 곳이 있는지. 없으면 "측정 불가"로 적고 측정 수단 추가를 프롬프트로 만든다.

API·DB
- 1차 프롬프트 15(통계 집계 SQL 이관)는 1단계 동등성 테스트만 했다. 지금 통계 경로가 JS로 집계하는 최대 행 수(api/src/lib/statsGuard.ts 상한)와 실제 운영 데이터 규모를 대조해 2단계(groupBy·raw SQL 이관)의 우선순위를 정한다. 운영 규모는 내게 물어서 받는다.
- Prisma 쿼리 로그를 켜고(`DEBUG=prisma:query` 로컬, 운영 금지) 통합 테스트를 돌려 N+1 패턴을 잡는다. `findMany` 뒤 루프 안 `findUnique`, include 5개 이상, take 없는 findMany 를 grep 과 로그로 목록화한다.
- 1차 프롬프트 16이 넣은 인덱스가 실제 쿼리 형태와 맞는지 `EXPLAIN`을 CI의 빈 PG가 아닌 로컬 시드 DB에서 확인한다. 시드는 .agent/workflows/db-seed.md.
- Cloud Run 설정: deploy-api.yml 과 현재 서비스 설정(`gcloud run services describe` 는 내가 실행해 준다 — 필요한 명령을 적어 달라)에서 min-instances·concurrency·CPU·메모리·요청 타임아웃을 표로. 콜드스타트 빈도는 docs/ 와 내 메모 "운영 트래픽은 하루 ~1,185건, 대부분 19시 KST 단일 버스트"를 전제로 판단한다.
- Neon 연결: 풀 크기, `pgbouncer` 사용 여부, 콜드스타트 시 연결 지연. api/src/lib/prisma.ts 와 DATABASE_URL 의 **파라미터 이름만**(값 금지) 확인한다.

Functions
- 배치 함수(dailyNightlyBatch, backupFirestore, syncHolidaysScheduled)의 실행 시간·메모리 설정과 실제 소요를 로그로 확인할 수 있는지. 못 보면 확인 방법을 프롬프트로.

### B. 하네스 엔지니어링 — 에이전트가 일하는 환경의 정확도
"코드가 좋은가"가 아니라 "에이전트가 이 저장소에서 틀리지 않고 빠르게 일할 수 있는가"를 잰다.

문서 드리프트
- CLAUDE.md 의 모든 사실 주장을 코드와 대조한다: 명령어 표의 스크립트가 package.json 에 있는가, "존재하지 않는다"고 한 함수가 정말 없는가(functions/src/index.ts), 라우트 표의 엔드포인트가 api/src/routes/index.ts 에 다 등록돼 있는가, 파일 경로 링크가 다 살아 있는가. 어긋난 줄을 전부 목록화한다.
- .agent/agents.md §0 의 SSOT 규칙 준수: .claude/commands/*.md 가 "5줄 포인터"인가(사본이 된 것 찾기), .claude/skills/ 4개가 정말 "Claude Code 전용·도구 종속"인가, .agent/rules/ 의 GUARD 문서 세 개가 .claude/hooks/ 세 개의 실제 동작과 일치하는가.
- .agent/skills/ 24개, workflows/ 25개 중 가리키는 파일·명령이 사라진 것(썩은 스킬)을 찾는다. 최근 6개월 커밋에서 한 번도 참조되지 않은 스킬은 후보로 표시한다.
- docs/ 의 MONITORING_GUIDE·FUNCTIONS_REFERENCE·API_FALLBACK 갱신일과 실제 코드의 마지막 변경일을 대조한다.

가드의 실제 강제력
- .claude/hooks/ 세 파일(block-secrets, deploy-gate, fetch-in-components)에 테스트가 있는가. 없으면 우회 케이스(따옴표 안 명령, 환경변수 접두, 여러 줄 명령, `npx -y firebase-tools@latest deploy`)를 실제로 입력해 통과·차단 결과를 표로 낸다.
- agents.md D7~D21 각 항목이 ① ESLint ② CI 잡 ③ hook ④ 문서만, 중 어디서 강제되는지 표로 만든다. "문서만"인 항목 가운데 기계 검사로 바꿀 수 있는 것을 고른다. 특히:
  - D10 organizationId 누락 — Prisma 쿼리에 `organizationId` 조건이 없는 findMany/updateMany/deleteMany 를 잡는 ESLint 커스텀 룰 또는 api 테스트가 가능한지.
  - D7 Tailwind 기본 색상 — eslint-plugin-tailwindcss 나 정규식 CI 검사.
  - D21 마스터 데이터 과다 호출.
- CI 게이트 목록(ci.yml: 시크릿 스캔, God Component 800줄, 접근성 아이콘 라벨, 문서 링크, 커버리지 래칫 4수치×2, 번들 크기, 규칙 테스트, npm audit)이 실제로 실패를 낼 수 있는지 — 각 게이트에 대해 "일부러 위반한 커밋이 빨강이 되는가"를 로컬에서 재현한다(푸시 금지, 스크립트 로컬 실행으로).
- 커버리지 래칫(루트 vitest.config.js 40/39/31/31, api 58/56/64/49)의 현재 실측치와 임계의 간격. 간격이 5%p 이상이면 올릴 것을 프롬프트로.

에이전트 작업 루프 속도
- 루트 `npx vitest run`, `cd api && npx vitest run`, `npm run type-check`, `npm run lint`, `npm run build` 각각의 소요 시간을 3회 측정해 중앙값을 적는다. 60초를 넘는 것은 원인(느린 테스트 파일 상위 5개 — `--reporter=verbose` 시간 정렬)을 찍는다.
- lint-staged 가 커밋마다 돌리는 범위와 소요. 커밋 한 번에 30초 넘으면 조정안.
- 새 세션이 첫 명령을 치기까지 필요한 준비(node_modules 3곳, .env 주입, fnm use 22, Playwright 브라우저)가 문서 한 곳에 있는가. .claude/hooks/session-start.sh 는 원격 세션만 다룬다 — 로컬 워크트리는?
- .claude/settings.json permissions.allow 에 없어서 매번 승인 프롬프트가 뜰 읽기 전용 명령(gh run list, git log, npx prisma migrate status 등)을 골라 allowlist 제안.

배포 검증 공백
- 내 메모: "인증 경로는 테스트·/health/ready 가 못 잡는다. 배포 후 401 확인 → 실제 로그인이 유일한 증거". 배포 후 인증된 합성 요청(서비스 계정 커스텀 토큰으로 `GET /api/clients?limit=1` 200 확인)을 deploy-api.yml 끝에 넣을 수 있는지 설계한다. 불가하면 이유를 적는다.
- 롤백 절차(.agent/workflows/rollback.md)가 현재 배포 방식(workflow_run 연쇄, 리비전 태그)과 맞는지 — 마지막으로 실제 롤백을 해 본 기록이 있는지.

### C. 보안 — 회귀 방어와 새 표면
1차 수정의 회귀 방어
- 1차 P0 네 프롬프트가 넣은 것 각각에 대해 "지금 누가 되돌려도 CI가 빨강이 되는 테스트"가 있는지 확인한다: 라우터 4종 requirePagePermission 403 테스트, clients/export 스코프, exports 청크·상한, feedbacks rate limit·max, 메일 HTML 이스케이프, 로그 마스킹, storage.rules 증빙서류 read 축소, Swagger 운영 비활성. 없는 것은 목록화.
- `/cso` 스킬(.claude/skills/cso/SKILL.md)의 점검 항목을 그대로 한 번 수행하고, 1차 점수표의 보안 7개 영역을 재채점한다.

새 표면 (1차가 안 본 것)
- 의존성 메이저 스큐: api Prisma 5.22(유지보수 종료 라인)·zod 3 vs 루트 zod 4·@sentry/node 8(api) vs 10(functions)·firebase-admin 13(functions) vs 14(api). 각각 업그레이드 시 깨지는 지점(Prisma 6/7 의 breaking: 암시적 m:n·`$extends` 변화·Node 버전, zod 4 의 에러 형태)을 코드에서 찍어 별도 프롬프트로. api/ 와 functions/ 에도 `npm audit`(루트 `npm run audit` 은 루트만 보는지 scripts/security-audit.ts 로 확인)을 돌려 결과 첨부.
- firebase.json 응답 헤더(CSP·X-Frame-Options·HSTS 있음)의 CSP 정책이 `unsafe-inline`·`unsafe-eval`·와일드카드를 허용하는지, Sentry·Firebase·Kakao 도메인 외 불필요한 소스가 있는지.
- 1차가 결정 사항으로 남긴 것의 현재 상태: cors.json localhost:5173 상시 허용, teamScopedClientIds (b)안, notifications.ts teamLeader 정책. 미결이면 다시 결정 사항으로 올린다(내가 골라야 하는 것).
- 상담(Counseling) 내용·직원 연락처 평문 저장(1차 PII 7.0 근거). .agent/rules/pii-encryption.md 의 raw 쿼리·검색 제약을 전제로, 상담 내용 암호화 시 검색·통계에 미치는 영향을 적고 프롬프트화한다.
- PII_ENCRYPTION_KEY 회전 절차가 문서에 있는가. 없으면 "키 분실 = 복구 불가"인 현재 상태에서 회전·백업 절차를 문서+스크립트(scripts/)로 만드는 프롬프트.
- pg-backup.yml 은 덤프만 한다. **복원을 실제로 해 본 적이 있는가** — 없으면 CI에서 최신 덤프를 빈 PG에 pg_restore 해 `prisma migrate status` 가 깨끗한지 보는 잡을 설계한다(덤프에 PII 암호문이 들어가므로 아티팩트 보존 정책 포함).
- App Check(1차 Functions 7.0 근거)·요청 서명·리플레이: askAI(Gemini 호출)·ocrDocument 가 인증만으로 열려 있으면 비용 남용 경로다. 호출자 제한·rate limit 현황.
- Firestore 잔여 컬렉션(mealServiceLogs, 직원 사전 등록, 알림·FCM 토큰, 공휴일 캐시) 규칙을 `npm run test:rules` 커버리지 관점에서 — 규칙은 있는데 테스트가 없는 컬렉션.
- 감사 로그: 실적 일괄 삭제·이용자 PII 내보내기·권한 변경 같은 고위험 행위가 "누가 언제"로 남는가. 없으면 최소 범위(PG 테이블 하나, 5개 이벤트)의 프롬프트.

### D. 항목별 개선 — 재채점과 잔여물
- 1차 점수표 30개 영역을 같은 기준으로 재채점한다. 오른 것·내린 것·그대로인 것을 표로, 변동 근거를 한 줄씩. 점수를 올리기 위해 기준을 낮추지 않는다.
- 1차 4절 "남긴 것"의 처리안:
  - 프롬프트 12-2 검색 디바운스 잔여 2곳(EnrollmentPanels, RecordCreatePanel) — 계약이 다르다고 남겼다. 공용 훅에 옵션을 넣어 흡수할지, 그대로 둘지 결정안.
  - 프롬프트 13 IndividualForm·EmployeeManager 라벨 — "디자인 변경"이라 남겼다. 디자인 변경으로 다룰지(plan-design-review 스킬 경유) 결정안.
  - PR #103 본문의 미이관 모달 16개 — 남은 것 목록을 다시 세고 이관 프롬프트.
  - W12 후속 권장(운영 pg_dump --schema-only 와 baseline_drift_repair 대조) — 내가 덤프를 주면 대조하는 스크립트를 준비.
- 400줄 이상 컴포넌트 현재 목록(`find src -name '*.tsx' | xargs wc -l | sort -rn`)과 1차 "19개" 대비 변화. 800줄 CI 게이트는 넘는 게 없을 것이므로, 다음 래칫(600줄?)을 걸 수 있는지.
- 도메인 타입 이원화(types/ vs lib/api/)·API 응답 zod 검증 5종 이후 나머지 라우트 검증 확대 범위.
- 토스트 2종 병존(react-hot-toast vs Zustand useToast) 잔여 호출 수와 통합 프롬프트.
- tsconfig strictness(1차 "얕다"), prettier 부재, ADR 부재 — 각각 도입 비용·효과를 한 줄로, 도입하면 프롬프트.

### 1단계 산출물 형식
- 1절 점수표: 1차 30개 + 신규 영역(성능 실측 4~5개, 하네스 5~6개). 각 행에 1차 점수·2차 점수·변동 근거.
- 2절 프롬프트: 각각 목표 / 근거(파일:라인 또는 실측 원문) / 작업 순서(테스트 먼저) / 완료 기준 / 하지 말 것. 1차 문서의 프롬프트 1 형식을 그대로 따른다.
- 3절 실행 순서: 리스크 0·효과 최대(관측·측정·문서 드리프트)를 앞에, 정책 변경·마이그레이션을 뒤에. 각 웨이브에 "배포 필요 / migration 수동 / CI 전용" 표기.
- 4절 마스터 프롬프트: 웨이브마다 멈추고 보고·확인 게이트. 1차 4절의 "웨이브 보고 형식"·"하지 말 것"을 그대로 승계한다.
- 문서를 쓴 뒤 **멈춘다.** 내가 읽고 웨이브 순서·제외 항목을 정한 뒤 2단계로 간다.

## 2단계 — 실행 (내 승인 후)
- 1단계 4절 마스터 프롬프트를 그대로 따른다. 웨이브마다 새 브랜치, 끝나면 보고 후 대기.
- api/ 를 건드리는 첫 웨이브 직전에, 0단계 4항에서 제안한 소형 관측 커밋으로 Deploy API 완주를 먼저 본다.
- 마이그레이션이 있는 웨이브는 0단계 5항의 답을 받은 뒤에만. CLAUDE.md 절대 규칙 2 — 한 run 에 하나의 operation, additive 는 migrate_only → deploy_only.
- 하네스 변경(CLAUDE.md·hooks·CI 게이트)은 **코드 변경과 같은 PR에 섞지 않는다.** 게이트를 바꾼 PR이 초록인 것을 본 뒤 그 게이트에 의존하는 내용 PR을 낸다.
- 전부 끝나면 docs/plans/2026-09-05-round2-audit-scorecard.md 4절에 진행 표를 채우고, CLAUDE.md 에 바뀐 사실(새 명령·새 게이트·새 규칙)만 반영한다. 점수·서술은 고치지 않는다.

## 웨이브 보고 형식 (1차 승계)
- 변경 파일과 커밋 목록
- 신규/수정 테스트와 통과 결과 원문
- 프롬프트의 "완료 기준"이 요구한 표·수치(성능은 전후 실측)
- 결정 사항 — 각 항목에 네 추천안을 함께
- 다음 웨이브 착수 전 확인이 필요한 것

## 하지 말 것
- 0단계를 건너뛰고 1단계·2단계로 가지 않는다.
- 실측 없이 성능 점수를 적지 않는다. 측정 불가면 "측정 불가"와 그 이유.
- 웨이브를 건너뛰거나 합치지 않는다.
- 운영 DB 마이그레이션 실행, `firebase deploy`, `gcloud run deploy`, master 직접 푸시 — 전부 금지. 0단계 관측 커밋도 PR 경유.
- .env / .env.local / DATABASE_URL 열기·출력 금지. Secret Manager 값 조회 금지.
- 1차 감사 문서(2026-09-03)의 점수·서술을 고치지 않는다.
```

---

## 이 프롬프트를 쓸 때 사용자가 미리 준비하면 좋은 것

| 항목 | 이유 |
|---|---|
| W12 `migrate resolve` 실행 여부 | 0단계 5항에서 오퍼스가 묻는다. 모르면 `npx prisma migrate status`(운영 DATABASE_URL 환경에서, 오퍼스가 아니라 사용자가) |
| 운영 데이터 규모(실적 행 수, 이용자 수, 기관 수) | A축 통계 SQL 이관 우선순위 판단에 필요 |
| `gcloud run services describe performance-management-api --region asia-northeast3` 출력 | A축 Cloud Run 설정 표. 오퍼스가 명령을 적어 주면 사용자가 실행 |
| 운영 `pg_dump --schema-only` (선택) | D축 baseline_drift_repair 대조 |
