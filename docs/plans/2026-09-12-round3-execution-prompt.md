# 3차 라운드 — 정리·수렴·다음 기능 결정 (2026-09-12) 실행 프롬프트

기준 커밋 `0b4ad96` (master). 2차 감사([2026-09-05-round2-audit-scorecard.md](2026-09-05-round2-audit-scorecard.md)) 웨이브 11개와 현장 제보 4건([2026-09-06-field-feedback-4건.md](2026-09-06-field-feedback-4건.md))이 전부 운영에 반영된 뒤의 라운드다.

**이 라운드는 감사가 아니다.** 점수를 다시 매기지 않는다. 2차 감사 7.0점에서 남은 감점 항목 가운데 실행 가치가 있는 것만 골라 **실행**한다.

## 0. 이 라운드가 무엇을 하고 무엇을 하지 않는가

### 하는 것 (웨이브 7개)

| 웨이브 | 내용 | 성격 | 배포 |
|---|---|---|---|
| **W0** | 배포 사슬이 지금 초록인지 확인 | 관측 | 없음 |
| **W1** | 의존성 메이저 4건 (zod 4 · firebase-admin 14 · vitest 5 · TypeScript 7) | 하네스의 마지막 작업 | api·functions 자동 배포 발생 |
| **W2** | 저장소 가지치기 (브랜치·worktree·문서 드리프트·Lighthouse) | 정리 | 없음 |
| **W3** | 다음 기능 결정 준비 (로드맵 M5~M7 갭 표 + E2E 공백 표) | 읽기 전용 산출물 | 없음 |
| **W4** | API 라우트의 Prisma 직접 호출을 서비스 계층으로 내린다 | 표적 리팩토링 | Deploy API 자동 |
| **W5** | 프론트 조회 훅 14개의 loading·error·refresh 중복을 공용 훅 하나로 수렴 (파일럿 3개) | 표적 리팩토링 | Hosting 자동 |
| **W6** | Firestore 잔여 도메인 종결 조사 | 읽기 전용 산출물 | 없음 |

### 하지 않는 것 (의도적 제외)

| 항목 | 이유 |
|---|---|
| 3차 전수 감사 | 2차에서 감점된 항목은 위 웨이브에 다 들어 있다. 감사 한 번이 하루를 쓴다 |
| 하네스 추가 (새 훅·새 규칙·새 스킬·새 CI 게이트) | 이미 `.agent` 8,602줄 + `docs` 6,353줄 + 훅 3개 + 스킬 4개 + 워크플로 24개. 최근 30일 커밋 244건 중 feat 28건, docs·chore·ci 79건. 더 쌓을 때가 아니라 덜어낼 때다 |
| 컴포넌트 분해 추가 라운드 | 800줄 초과 0개, 최대 624줄. 2차 감사에서 5.0→7.0으로 끝났다 |
| 토스트·모달 통일 | 2026-09-05 완료 |
| Cloud Run min-instances | 2차 감사 W8에서 **실측 후 0 유지로 결정**했다(콜드-웜 차이 0.9초, 하루 한 명). 다시 열지 않는다 |
| 목록 가상화 | 운영 실적 1만 행 미만. 다시 볼 조건은 4절 결정 7 참조 |
| Prisma 5→6 | 이 라운드에서 하지 않는다. `api/src/lib/prisma.ts`의 `$extends`가 앱 전체 데이터 접근을 감싸고 있어 단독 웨이브여야 한다. 4절 결정 4 |

### 이미 끝난 것 — 다시 조사하지 않는다

이 문서를 만들 때 "남은 일"로 보였다가 확인 결과 **이미 구현돼 있던** 항목이다. 낡은 계획 문서를 읽고 착수하지 않도록 적어 둔다.

| 항목 | 낡은 출처 | 실제 상태 |
|---|---|---|
| 기관 탈퇴(leave-org) 버튼 | [2026-07-06-incomplete-features-sweep.md](2026-07-06-incomplete-features-sweep.md) A | 구현 완료. `api/src/routes/index.ts:62`에 `verifyToken` 앞 등록, `src/components/auth/AuthGuard.tsx`가 호출 |
| 관리자 직원 수 배지 | 같은 문서 B | 구현 완료. `src/hooks/useAdminBadges.ts`가 `getUsers()`로 센다 |
| 중복 이용자 병합 도구 | field-feedback 문서 "기존 중복은 병합이 따로 필요하다(별도 작업)" | 구현 완료. 서버 `878fce7`(`api/src/services/clientMergeService.ts`, `POST /clients/merge/preview`·`/merge`, `AuditAction.CLIENT_MERGE`), 화면 `897ae54` |

---

## 1. 공통 서문 (모든 웨이브 앞에 붙인다)

```
CLAUDE.md의 절대 규칙 10개를 따른다. 특히 1(organizationId 격리), 4(한국어 Conventional Commits),
5(민감 정보), 6·7(API·Firestore 경계).

사실만 적는다. 근거는 이 저장소에서 실제로 실행한 명령의 출력이다. 실행하지 않은 것은
"미실시"와 이유를 적는다. 추정이면 "추정"이라고 쓴다.

웨이브마다:
- 새 브랜치 → PR → CI 초록을 gh run list로 확인 → 아래 보고 형식으로 보고 → 멈춘다.
- 사용자 확인 전에 다음 웨이브로 가지 않는다. 머지도 사용자 확인 뒤에 한다.
- 항목이 독립적이면 PR을 쪼갠다. 하네스 변경(CLAUDE.md·hooks·CI)과 코드 변경은 같은 PR에 넣지 않는다.
- 동작이 바뀌는 수정은 테스트를 먼저 쓴다. 리팩토링은 기존 테스트가 무수정으로 통과하는 것이 1차 기준이다.
- api/가 바뀌는 PR을 머지한 뒤에는 Deploy API가 완주했는지(리비전·/health/ready)를 보고에 적는다.
  인증 경로는 테스트와 /health/ready가 못 잡는다. 실제 로그인 확인은 사용자에게 요청한다.

금지:
- 운영 DB 마이그레이션 실행, firebase deploy, gcloud run deploy/update, master 직접 푸시.
- .env / .env.local / DATABASE_URL 열기·출력. Secret Manager 값 조회.
- 원격 브랜치 삭제, 저장소 설정 변경 — 사용자 확인 전에는 하지 않는다.
- 1차(2026-09-03)·2차(2026-09-05) 감사 문서의 점수·서술 수정.
- "김에" 정리. 웨이브가 지목한 파일 밖은 건드리지 않는다.

세션 준비는 .agent/workflows/setup.md §5를 따른다. node_modules는 루트·api·functions 세 곳 다 필요하다.
Node 22를 쓴다(fnm use 22).
```

---

## 2. 웨이브별 프롬프트

### W0 — 배포 사슬이 지금 초록인지 확인한다

**목표.** 대규모 작업 전 파이프라인 관측(CLAUDE.md 작업 스타일). 다만 이번에는 새 커밋을 만들기 전에 **최근 이력으로 충분한지** 먼저 본다.

**작업 순서.**
1. `gh run list --limit 15 --json workflowName,conclusion,createdAt,displayTitle`로 최근 master 머지의 CI → Deploy → Deploy API 사슬을 본다. 이 문서 작성 시점(2026-09-12)에는 `0b4ad96`의 셋이 전부 success였고 Deploy API는 3분(스킵이 아니라 완주)이었다.
2. 마지막 master 커밋 기준 사슬 셋이 **7일 이내에 전부 success**이면 W0은 여기서 끝이다. 표로 남기고 W1로 간다.
3. 아니면 2차 감사 W0처럼 `api/` 안의 무해한 커밋 하나(주석 한 줄)를 PR로 머지해 완주를 본다.

**완료 기준.** 워크플로 3개의 결론·소요·run 링크 표.

---

### W1 — 의존성 메이저 4건을 올리거나, 못 올리는 이유를 코드로 찍는다

**목표.** CI 실패의 유일한 원천을 없앤다. 최근 CI 40회 중 실패 6회는 **전부** dependabot 메이저 PR이다.

**근거 (2026-09-12 실측).**

| 열린 PR | 패키지 | 위치 | CI |
|---|---|---|---|
| #126 | zod 3.25 → 4.5 | api | 실패 |
| (functions/firebase-admin-14.3.0) | firebase-admin 13.10 → 14.3 | functions | 실패 2회 |
| #130 · #131 | vitest 4.1 → 5.0 · @vitest/coverage-v8 5.0 | root | 실패 |
| #129 | typescript 6.0 → 7.0 | root | 실패 |
| #127 | minor-and-patch 그룹 4건 | root | 성공 |
| #128 | @google/genai 2.8 → 2.21 | api | 성공 |
| #132 | jsdom 29 → 30 | root | 성공 |
| #133 · #134 · #135 | github-script 9 · setup-java 6 · google-github-actions/auth 3 | actions | 성공 |

접점 조사는 이미 있다. [2026-09-05-dependency-skew.md](2026-09-05-dependency-skew.md)를 **먼저 읽고**, 각 dependabot PR의 실패 로그(`gh run view <id> --log-failed`)를 읽어 실제로 무엇이 깨졌는지 확인한 뒤 손댄다. 추측으로 고치지 않는다.

**작업 순서.** 하나에 PR 하나. 순서는 접점이 적은 것부터.

1. **W1a — zod 4 (api).** skew 문서 §2 기준 접점은 `api/src/middleware/errorHandler.ts`의 `err.flatten()` 한 곳이다(zod 4는 `z.flattenError(err)`). 응답 `details` 모양이 바뀌면 프론트가 그것을 읽는지 `src/` 전체를 grep해 확인한다. 읽고 있으면 모양을 유지하거나 프론트를 같은 PR에서 함께 고친다. `cd api && npx vitest run` 전체 통과. **api/ 변경이므로 머지 후 Deploy API 완주·리비전·/health/ready를 보고하고, 사용자에게 실제 로그인 확인을 요청한다.**
2. **W1b — firebase-admin 14 (functions).** root·api는 이미 14다. functions만 13. 실패 로그를 읽고 고친다. functions 테스트 8개 통과. 머지 후 Deploy(Functions) 완주 확인. 함수 목록이 14개 그대로인지는 `firebase functions:list`를 **사용자가 실행**한다.
3. **W1c — vitest 5 + coverage-v8 5 (root).** api·functions도 vitest를 쓰면 같은 메이저로 맞출지 결정하고 근거를 적는다. **커버리지 래칫이 관건이다.** v5에서 측정값이 달라질 수 있다. 업그레이드 전후 `npm run test:coverage` 실측을 표로 남기고, 래칫은 기존 규칙(실측 −1pt) 그대로 다시 잡는다. 래칫을 내려야만 통과한다면 그 사실을 숨기지 않고 보고한다.
4. **W1d — TypeScript 7 (root·api·functions 동시).** 셋이 `^6.0.3`으로 일치하는 상태를 유지한다. 셋 중 하나라도 못 올리면 **셋 다 보류**한다. 보류 시 사유(깨지는 파일·에러 원문)를 skew 문서에 절을 추가해 남긴다.
5. 성공한 나머지 dependabot PR(#127·#128·#132·#133~#135)은 **리베이스해 CI가 여전히 초록인지 확인한 뒤** 머지 추천 목록으로 보고한다. 머지는 사용자 확인 뒤.

**완료 기준.**
- 패키지 4건 각각: 올림 / 보류. 보류면 에러 원문과 재시도 조건.
- 커버리지 전후 표 (W1c).
- Deploy API·Deploy(Functions) 완주 증거.
- 열린 dependabot PR이 0개이거나, 남은 것마다 이유가 있다.

**하지 말 것.** 여러 패키지를 한 PR에 섞지 않는다. 래칫을 조용히 내리지 않는다. Prisma는 건드리지 않는다.

---

### W2 — 저장소를 가지치기한다

**목표.** 쌓인 것을 덜어낸다. 코드 동작 변경 없음.

#### W2-1. 브랜치·worktree

**근거 (2026-09-12 실측).**

| 항목 | 값 |
|---|---|
| 로컬 브랜치 | 47개. 그중 master에 머지된 것 **44개** |
| 원격 브랜치 | 53개. 그중 origin/master에 머지된 것 **46개** |
| `deleteBranchOnMerge` | **false** (머지된 브랜치가 원격에 계속 남는 이유) |
| worktree | 3개 (아래) |

| worktree | 브랜치 | 상태 (실측) | 조치 |
|---|---|---|---|
| `.worktrees/vehicle-legacy-brand-assets-pr` | `codex/vehicle-legacy-brand-assets-pr` | 고유 커밋 15개. **`git cherry master <브랜치>`로 15개 전부 `-`** = 내용이 다른 해시로 master에 이미 있음 | worktree 제거 + 로컬 브랜치 삭제. 원격에 같은 이름이 있으면 사용자 확인 목록에 넣는다 |
| `.claude/worktrees/confident-napier-6f5d10` | `claude/confident-napier-6f5d10` | 고유 커밋 `01773cc` 1개(analytics 테스트 환경 fix, 2026-09-02). master의 `d4f5a81`과 목적이 같다 | `git diff master..01773cc`로 master에 없는 변경이 있는지 본다. 없으면 제거. 있으면 그 diff를 보고에 붙이고 사용자 결정 |
| `.claude/worktrees/jolly-northcutt-b20901` | (detached `d4f5a81`) | `d4f5a81`은 master 포함 | 제거 |

**작업 순서.**
1. 로컬 머지 브랜치 44개는 `git branch --merged master`로 다시 뽑아 `git branch -d`로 지운다. 확인 없이 진행해도 된다(로컬이고 머지된 것이라 복구 가능).
2. worktree 3개는 위 표대로. `git worktree remove` 뒤 디렉토리가 남으면(내부 `node_modules`) 지운다. **주의: worktree 안 `node_modules` 때문에 `du`·삭제가 2분을 넘길 수 있다.** 백그라운드로 돌리거나 타임아웃을 넉넉히 준다.
3. 원격 머지 브랜치 46개는 **목록만 만들어 보고**한다. 삭제는 사용자 확인 뒤(4절 결정 1).
4. `deleteBranchOnMerge` 켜기는 저장소 설정 변경이므로 추천만 한다(4절 결정 1).

#### W2-2. 하네스 문서 드리프트

**근거.** CLAUDE.md·`.agent`·`.claude` 문서가 백틱으로 가리키는 고유 경로 75개 중 **12개가 존재하지 않는다**. `scripts/check-doc-links.ts`는 마크다운 링크만 검사해 백틱 경로는 잡지 못한 것으로 보인다(12건이 통과 중이다. 이 추정이 맞는지 스크립트를 읽어 확인하고 보고에 적는다).

| 문서 | 없는 경로 | 판정 | 조치 |
|---|---|---|---|
| `.agent/rules/ci-cd.md` · `.agent/rules/cloud-functions.md` · `.agent/skills/troubleshoot-deployment/SKILL.md` | `functions/src/index.js` | 확장자 오류 | `.ts`로 |
| `.agent/rules/pii-encryption.md` | `scripts/encrypt-client-pii.ts` | 위치 이동 | 실제는 `api/scripts/encrypt-client-pii.ts` |
| `.agent/skills/update-faq/SKILL.md` | `scripts/sync-faq.mjs` | 위치 이동 | 실제는 `api/scripts/sync-faq.mjs` |
| `.agent/rules/offline-first.md` | `src/hooks/useNetworkStatus.ts` | 파일 없음 | 현재 오프라인 구현(`useOfflineQueue*`)을 찾아 교체하거나 문장 삭제 |
| `.agent/skills/add-analytics-tracking/SKILL.md` | `src/lib/tracking.ts` | 파일 없음 | 현재 analytics 모듈을 찾아 교체 |
| `.agent/skills/add-scheduler-job/SKILL.md` | `functions/src/scheduler/weeklyInactiveNotice.ts` | 파일 없음 | 현존 스케줄 함수(예: `sendInactiveOrgAlimtalkScheduled`) 경로로 교체 |
| `.agent/skills/api-query-minimization/SKILL.md` | `src/lib/firestore/organizations.ts` | 삭제된 모듈 | 문단을 현재 구조(`/api/organizations`)로 갱신 |
| `.agent/skills/data-migration-script/SKILL.md` | `scripts/backfill-meal-personnel.ts` | 파일 없음 | 현존 스크립트 하나를 예로 교체 |
| `.agent/workflows/db-seed.md` | `scripts/seed-db.js` | 파일 없음 | **워크플로 자체가 허구인지 확인한다.** 2차 감사 부록이 "db-seed 절차 선행 필요"라 했는데 스크립트가 없다. 실제 시드 수단이 있으면 그것으로, 없으면 워크플로에 "미구현" 표기 |
| `.agent/rules/fetch-guard.md` · `.agent/skills/add-api-route/SKILL.md` · `.agent/skills/add-hook/SKILL.md` · `.agent/skills/add-firestore-fn/SKILL.md` | `SomeComponent.tsx` · `myDomain.ts` · `newDomain.ts` | **자리표시자. 드리프트 아님** | 선택: `<도메인>.ts`처럼 경로로 안 보이게 바꾼다 |

같은 PR에서 [2026-09-06-field-feedback-4건.md](2026-09-06-field-feedback-4건.md) 끝의 "기존 중복은 병합이 따로 필요하다(별도 작업)" 문장 아래에 **"→ `878fce7`·`897ae54`로 구현됨"** 한 줄을 붙인다. 이 문서를 만들 때 이 문장 때문에 이미 끝난 일이 남은 일로 보였다.

**게이트 확장은 하지 않는다.** 백틱 경로에는 자리표시자·예시가 섞여 오탐이 많고, 이 라운드는 하네스를 더하지 않는다. 사용자가 원하면 4절 결정 3.

#### W2-3. Lighthouse 야간 검사 — 신호가 없다

**근거 (최신 nightly run 34638613895 로그 원문).**

```
categories:performance    expected >= 0.8   found 0.3 / 0.4
categories:accessibility  expected >= 0.9   found NaN
categories:best-practices expected >= 0.8   found NaN
```

`.lighthouserc.json`이 전 항목 `warn`이고 `staticDistDir: ./dist`라 앱이 부팅되지 않는 정적 페이지를 잰다. 그 사실을 설정 파일 주석이 이미 알고 있다("정적 프리뷰에서 카테고리 점수를 산출 못 하는 경우"). 2차 감사가 지목한 "검사가 있다고 믿지만 그 경로를 안 보는" 유형이다.

**선택지.** 사용자 결정(4절 결정 2). 결정 전에는 손대지 않는다.
- (a) `nightly.yml`에서 Lighthouse 스텝과 `.lighthouserc.json`을 제거한다. 접근성은 `e2e/accessibility-advanced.spec.ts`의 axe가 하드 게이트이고, 성능은 `scripts/check-bundle-size.ts`(JS 총량·초기 페이로드 gzip)가 매 커밋 잡는다. **추천.**
- (b) Playwright가 띄우는 프리뷰 서버(에뮬레이터 포함)를 대상으로 재구성해 실제 점수를 낸다. 야간 6분이 늘어난다.

**완료 기준 (W2 전체).**
- 로컬 브랜치·worktree 전후 개수 표. `git worktree list` 출력 원문.
- 드리프트 12건 각각의 조치. 조치 뒤 위 명령을 다시 돌려 0건 확인(자리표시자 제외).
- 원격 브랜치 46개 목록 + Lighthouse 선택지를 결정 사항으로.

**하지 말 것.** 원격 브랜치를 지우지 않는다. `.agent` 문서의 **내용**(규칙·절차)을 고치지 않는다. 경로만 고친다. 이 라운드에서 새 규칙·새 스킬을 만들지 않는다.

---

### W3 — 다음 기능을 결정할 수 있게 갭을 표로 만든다 (읽기 전용)

**목표.** 사용자가 "다음에 무엇을 만들까"를 표 하나 보고 고를 수 있게 한다. **코드 변경 없음.**

**근거.** [2026-05-22-domain-expansion.md](2026-05-22-domain-expansion.md)에 7차 인터뷰까지 설계된 M5~M7이 있는데, 2026-09-12 스키마 기준 **`DailyOperationLog`·`ApprovalStep`·`Announcement`·`Goal`·`Notification`·온보딩 모델이 전부 0개**다. 감사 로그만 2차 감사 W10에서 최소 범위로 들어갔다. 한편 2차 감사 30개 영역 중 최저점은 **E2E 4.5**다.

**작업 순서.**
1. **로드맵 갭 표.** M5(운영일지+결재) · M6(알림·공지·목표) · M7(감사로그·온보딩) 각각에 대해: 설계된 모델·라우트·컴포넌트 수 / 현재 존재하는 것 / 남은 것 / 설계 시점(5~7월) 이후 낡았을 가능성이 있는 결정(예: 알림은 FCM 토큰이 PG로 옮겨졌고 인앱 이력은 Firestore에 남아 있다). 감사 로그는 W10 구현과 M7 설계의 차이를 적는다.
2. **E2E 공백 표.** `e2e/` 스펙 15개가 실제로 덮는 흐름을 파일별 `test(`·`describe(` 제목으로 나열한다. 핵심 업무 흐름(실적 5유형 각각의 입력 · 출석부 일괄 · 통계 화면 · 이용자 등록과 중복 확인창 · 내보내기) 중 무엇이 비었는지, 채우려면 무엇이 필요한지(인증 픽스처는 W6에서 도입됨, 시드 데이터는?) 적는다.
3. 산출물 하나: `docs/plans/2026-09-12-next-feature-decision.md`. 표 두 개와 추천 하나.

**완료 기준.** 문서 하나. 추천은 "무엇을 먼저"와 "왜"를 한 문단으로.

**하지 말 것.** 구현을 시작하지 않는다. 인터뷰 결정을 임의로 뒤집지 않는다(낡았을 가능성만 표시).

---

### W4 — API 라우트의 Prisma 직접 호출을 서비스 계층으로 내린다

**목표.** 두 라운드 내내 움직이지 않은 "API 설계 일관성 5.0 · 계층 6.0"을 실제로 움직인다. 라우트는 게이트·파싱·호출·응답만, Prisma는 서비스만.

**근거 (2026-09-12 실측, `grep -c "prisma\." api/src/routes/*.ts`).**

| 라우트 파일 | Prisma 직접 호출 | 대응 서비스 |
|---|:---:|---|
| `organizations.ts` (555줄) | **21** | `organizationService.ts` **있음** (라우트가 우회한다) |
| `platformStats.ts` | 14 | 없음 (zod도 안 쓴다) |
| `feedbacks.ts` | 14 | 없음 |
| `partners.ts` | 10 | 없음 |
| `counseling.ts` | 8 | 없음 |
| `usersPermissionRoutes.ts` | 7 | (users 쪽 확인) |
| `superAdmins.ts` | 7 | 없음 |
| `enrollments.ts` | 7 | 없음 |
| `imports.ts` · `payments.ts` · `notifications.ts` · `exports.ts` | 3~4 | 이번 범위 밖 |

참고할 기존 관례: `clientService.ts`·`performanceRecordService.ts`(833줄, 가장 큰 서비스)가 `organizationId`를 **첫 인자로 명시 전달**받는 형태다. 새 서비스도 같은 시그니처를 따른다. `api/src/__tests__/orgIsolation.test.ts`(D10 기계 검사)가 서비스 파일도 검사 대상인지 먼저 확인한다. 아니면 옮긴 쿼리가 검사 밖으로 빠진다.

**작업 순서.** 라우트 파일 하나에 PR 하나. 작은 것부터.

1. `platformStats.ts` → 2. `feedbacks.ts` → 3. `partners.ts` → 4. `counseling.ts` → 5. `enrollments.ts` → 6. `superAdmins.ts` → 7. `usersPermissionRoutes.ts` → 8. `organizations.ts` (가장 크고 Firestore 미러 쓰기가 얽혀 있다. 마지막에, 필요하면 둘로 쪼갠다).

각 PR에서:
- 기존 라우트 테스트(`api/src/__tests__/*.routes.test.ts`)가 **무수정으로 통과**하는 것이 1차 기준이다. 테스트가 `prisma`를 mock하는 방식이면 서비스로 옮겨도 mock 경로가 같은지 확인한다. 테스트를 고쳐야만 통과한다면 그 이유를 보고에 적는다.
- 서비스에 새 단위 테스트는 **옮긴 코드에 분기가 있을 때만** 붙인다. 단순 위임에는 붙이지 않는다.
- 응답 형태·상태 코드·에러 메시지·라우트 경로는 바꾸지 않는다. diff에 문자열 변경이 보이면 되돌린다.
- 머지 후 Deploy API 완주·리비전을 확인한다.

**완료 기준.**
- 대상 8개 파일의 Prisma 직접 호출 **전후 표**(목표 0).
- `cd api && npx vitest run` 결과 원문.
- 각 PR의 Deploy API 리비전.

**하지 말 것.** 두 라우트를 한 PR에 넣지 않는다. 옮기는 김에 로직을 고치지 않는다. 라우트 파일이 여전히 `import { prisma }`를 하면 완료가 아니다.

---

### W5 — 프론트 조회 훅의 loading·error·refresh 중복을 공용 훅 하나로 수렴한다 (파일럿 3개)

**목표.** "프론트 상태·캐시 6.0" 변동 없음의 원인. 조회 훅 14개가 같은 뼈대를 각자 구현한다.

**근거 (2026-09-12 실측).** `useState` + `useEffect`/`useCallback` + loading + error를 직접 구현한 훅:

| 줄 | 훅 | 이번 대상 |
|---:|---|---|
| 504 | `src/components/admin/hooks/useClientManager.ts` | 확장 단계 |
| 420 | `src/hooks/useClientBulkUpload.ts` | **제외** (다단계 업로드 워크플로) |
| 396 | `src/hooks/useEmployeeManager.ts` | 확장 단계 |
| 251 | `src/hooks/useFeedbackManagement.ts` | 확장 단계 |
| 248 | `src/components/admin/hooks/useRecordEntry.ts` | **제외** (폼 상태) |
| 230 | `src/hooks/useAuth.tsx` | **제외** (인증 상태 기계) |
| 227 | `src/hooks/useOrgApplication.ts` | 확장 단계 |
| 209 | `src/hooks/usePartnerManager.ts` | 확장 단계 |
| 204 | `src/hooks/useAttendanceCheck.ts` | 확장 단계 |
| 203 | `src/hooks/useSettings.ts` | **제외** (폼 상태) |
| 139 | `src/hooks/useCategoryData.ts` | 확장 단계 |
| 137 | `src/components/employee/hooks/useInstructorMonthlyAttendance.ts` | **파일럿 3** |
| 136 | `src/components/employee/hooks/useMyRecords.ts` | **파일럿 2** |
| 108 | `src/components/employee/hooks/useTodayDashboard.ts` | **파일럿 1** |

기존 공용 도구: `src/hooks/useRetry.tsx`(네트워크 에러 감지 + 재시도 토스트)뿐. `apiFetch`(`src/lib/api/client.ts`)는 **같은 경로 동시 GET 합치기·수제 캐시·`invalidateApiPath()`**를 이미 가지고 있다.

**절대 하지 말 것 — 캐시 라이브러리 재도입.** TanStack Query는 `9f36785`로 도입했다가 `f405474`로 제거했다. 제거 사유는 그 커밋 본문에 있다. 요지: 두 캐시가 서로의 무효화를 전달하지 않아 같은 데이터가 화면마다 다르게 보일 구조적 여지가 생겼고, 앱 전체가 수제 캐시를 쓰므로 그쪽으로 통일했다. 이번 훅은 **apiFetch 위에 얹는 얇은 상태 뼈대**이지 캐시가 아니다.

**작업 순서.**
1. **조사 먼저.** 14개 훅의 에러 처리 방식(토스트? Sentry? 상태만?), 언마운트 처리, 경쟁 응답 처리, refresh 시그니처를 표로 만든다. 공통분모가 공용 훅의 계약이 된다.
2. 공용 훅 하나(이름은 자유, 예: `useAsyncData`). 계약: 입력 fetcher + deps, 출력 `{ data, loading, error, refresh }`. 반드시: 언마운트 뒤 setState 없음 · 경쟁 응답은 마지막 요청만 반영 · `refresh()`는 `invalidateApiPath()`와 맞물려 옛 값을 받지 않음. 테스트는 이 세 가지를 각각 단언한다.
3. 파일럿 3개(위 표)를 옮긴다. **반환 계약을 바꾸지 않아 컴포넌트가 무수정**인 것이 목표다. 훅별 전후 줄 수를 적는다.
4. 여기서 멈추고 보고한다. 확장(나머지 8개)은 사용자 결정(4절 결정 6). 확장해도 한 PR에 3~4개.

**완료 기준.**
- 조사 표(1번).
- 공용 훅 + 테스트 3종 통과 원문.
- 파일럿 3개 전후 줄 수, 컴포넌트 diff 0줄 여부, `npm test` 전체 통과.
- 초기 페이로드 gzip 전후(게이트 180KB, 현재 여유 약 6%). 늘면 왜 늘었는지.

**하지 말 것.** 제외 표시된 4개를 건드리지 않는다. 캐시를 새로 만들지 않는다. `useRetry`를 삭제하거나 흡수하지 않는다(역할이 다르다).

---

### W6 — Firestore 잔여 도메인을 끊는 데 무엇이 드는지 찍는다 (읽기 전용)

**목표.** 번들 1위가 신규 도메인이 전혀 안 쓰는 SDK인 상태를 끝내기 위한 **조사 산출물**. 코드 변경 없음. 실행은 별도 라운드.

**근거.** `dist/assets/firebase-db-*.js` **528KB**(번들 1위), JS 예산 여유 1.7%(2차 감사 A-1). [FIRESTORE_BOUNDARY.md](../FIRESTORE_BOUNDARY.md) §2 기준 남은 것:

| 도메인 | 컬렉션 | 프론트 모듈 | 서버 쪽 독자 |
|---|---|---|---|
| 급식 운영일지 | `mealServiceLogs/*` | `src/lib/firestore/mealServiceLogs.ts` | ? |
| 인앱 알림 이력 | `notifications/*` | `src/lib/firestore/notifications.ts` | Functions FCM 발송 |
| 공휴일 캐시 | `system/holidays`, `organizations/{id}/customHolidays/*` | `src/lib/firestore/holidays.ts` | `syncHolidaysScheduled` |
| 사전 등록 직원 | `organizations/{orgId}/preRegistered/*` | (훅 직접) | `POST /api/users/join` 승계 |
| 기관 서버 미러 (+좌표) | `organizations/*` | (컴포넌트 직접) | `notifyNewApplication`·알림톡·`dailyNightlyBatch`·Discord |

컴포넌트에서 `lib/firestore`를 직접 import하는 곳 3개: `src/components/admin/EmployeeListItem.tsx` · `src/components/common/NotificationBell.tsx` · `src/components/employee/NutritionistLogListPage.tsx`.

**작업 순서.** 도메인마다:
1. 읽는 곳·쓰는 곳 전수(프론트·API·Functions·rules). `grep`으로 찍고 파일:줄을 적는다.
2. PG 모델 초안(필드·인덱스·organizationId).
3. 따라오는 것: Functions 트리거·배치 이관, rules 삭제, 마이그레이션(멱등 DDL, 절대 규칙 8), 데이터 이관 스크립트 필요 여부.
4. **번들에서 실제로 빠지는 조건.** `firebase/firestore` import가 프론트에서 **0이 되어야** 청크가 사라진다. 하나라도 남으면 528KB는 그대로다. Auth SDK(128KB)는 남는다. 이 사실을 문서 첫 줄에 적는다.
5. 순서 제안: 독자가 적은 것부터. 기관 미러는 Functions 5개가 걸려 있어 가장 뒤.

**산출물.** `docs/FIRESTORE_BOUNDARY.md` §5(마이그레이션 후보)를 갱신하거나, 길면 `docs/plans/2026-09-12-firestore-exit-plan.md` 하나. 웨이브 단위로 쪼갠 실행 순서와 각 웨이브의 배포 종류(Hosting/Functions/Rules/API/마이그레이션)를 표로.

**완료 기준.** 도메인 5개 × 항목 4개 표. 총 웨이브 수와 순서. 코드 diff 0.

**하지 말 것.** 옮기기 시작하지 않는다. rules를 고치지 않는다.

---

## 3. 웨이브 보고 형식 (2차 승계)

- 변경 파일과 커밋 목록, PR 링크, CI run 링크
- 신규·수정 테스트와 통과 결과 **원문**
- 웨이브의 "완료 기준"이 요구한 표·수치. 전후 비교가 있는 것은 반드시 전후 둘 다
- 결정 사항. 각 항목에 추천안과 근거를 함께
- 다음 웨이브 착수 전 사용자 확인이 필요한 것
- **이 웨이브에서 하지 않은 것**과 이유

## 4. 사용자 결정 표

착수 전에 답이 있으면 웨이브가 멈추지 않는다. 없으면 해당 웨이브 보고에서 묻는다.

| # | 결정 | 시점 | 추천 |
|---|---|---|---|
| 1 | 원격 머지 브랜치 46개 삭제 · 저장소 `deleteBranchOnMerge` 켜기 | W2 | 둘 다 예 |
| 2 | Lighthouse 야간 스텝: 제거(a) / 실제 프리뷰로 재구성(b) | W2 | (a) 제거. 접근성은 axe, 성능은 번들 게이트가 이미 매 커밋 본다 |
| 3 | 문서 링크 게이트를 백틱 경로까지 확장 | W2 | 이번엔 안 함. 자리표시자 오탐이 많고 하네스 추가 금지 라운드 |
| 4 | Prisma 5 → 6 | W1 뒤 | W4가 끝난 뒤 단독 웨이브로. skew 문서 §1 절차 그대로 |
| 5 | 다음 기능: M5 / M6 / M7 / E2E 보강 / 없음 | W3 뒤 | W3 갭 표를 보고 |
| 6 | 훅 수렴 확장(나머지 8개) | W5 파일럿 뒤 | 파일럿에서 줄 수가 줄고 컴포넌트 diff가 0이면 예 |
| 7 | 목록 가상화 | 보류 | 다시 볼 조건: 한 기관의 이용자가 2,000명을 넘거나 목록 렌더 100ms 초과가 **실측**될 때 |

## 5. 사용자가 직접 할 일 (에이전트가 못 하는 것)

- 장안종합사회복지관 화면에서 '신호등 › 공동체 활동' 실인원이 20명 안팎으로 내려왔는지 확인. 안 내려왔으면 병합 도구(`897ae54`)로 기존 중복을 정리한 뒤 다시 확인.
- W1a(zod) 머지 뒤 실제 로그인 확인. 인증 경로는 테스트가 못 잡는다.
- W1b(firebase-admin) 머지 뒤 `firebase functions:list`로 함수 14개 확인.
- dependabot PR 머지 승인. 원격 브랜치 삭제 승인(결정 1).

## 6. 하지 말 것 (승계 + 이번 라운드)

- 웨이브를 건너뛰거나 합치지 않는다. W3·W6은 읽기 전용이다.
- 실측 없이 수치를 적지 않는다. 측정 불가면 "측정 불가"와 이유.
- 운영 DB 마이그레이션, `firebase deploy`, `gcloud run deploy/update`, master 직접 푸시 금지.
- `.env`·`.env.local`·`DATABASE_URL` 열기·출력 금지. Secret Manager 조회 금지.
- 1차·2차 감사 문서의 점수·서술을 고치지 않는다. 이 문서의 0절·4절도 고치지 않는다(진행 표만 7절에 채운다).
- 새 훅·새 규칙·새 스킬·새 CI 게이트를 만들지 않는다. 필요해 보이면 보고에 적고 사용자에게 묻는다.
- 캐시 라이브러리를 도입하지 않는다.
- 이미 끝난 것(0절 표)을 다시 조사하지 않는다.

## 7. 진행 상황

| 웨이브 | 상태 | PR | 비고 |
|---|---|---|---|
| W0 | 완료 (2026-09-12) | 없음 (관측) | `0b4ad96` 사슬 3개 전부 success, Deploy API 완주(리비전 `-00058-k6b` 100%) |
| W1a zod 4 | 완료 (2026-09-12) | [#137](https://github.com/dreamworker0/performance-management/pull/137) 머지 `6baf64e` | 실패 원인은 `flatten()`이 아니라 `z.record` 열거형 키 전수 필수화. `z.partialRecord`로 이관. dependabot #126 닫음. Deploy API 완주, 리비전 `-00059-lrc` 100% |
| W1b firebase-admin 14 | 완료 (2026-09-12) | [#140](https://github.com/dreamworker0/performance-management/pull/140) 머지 `9ef3e0a` | 매듭 4개: 미사용 firebase-functions-test 제거 · firebase-functions 6→7.3.2(peer가 admin ^14를 받는 건 7.3.0부터) · @types/express 4→5 · jose@6 ESM용 jest 스텁. Deploy(Functions) 완주, 함수 14개 전부 "Successful update operation" |
| W1c vitest 5 | 완료 (2026-09-12) | [#142](https://github.com/dreamworker0/performance-management/pull/142) 머지 `fba7361` | root·api 동시. coverage-v8 peer가 정확 고정이라 dependabot이 따로 열어 둘 다 죽었다. 깨진 건 타입만 — jest-dom 확장이 안 붙어 307건, `setup.ts` import를 `/vitest` 서브패스로 바꿔 해결. **래칫은 내리지 않고 올렸다**(root 40/39/31/31→42/41/33/33, api 58/56/64/49→64/61/70/54) |
| W1d TypeScript 7 | **보류** (2026-09-12) | 없음 | 코드는 준비됐다 — 세 워크스페이스 전부 TS 7.0.2에서 컴파일 오류 0건. 막는 건 peer 범위다: `typescript-eslint` 계열 8개가 `<6.1.0`(최신 8.70.0 동일), `ts-jest`가 `<7`(최신 29.4.12 동일). 계획대로 셋 다 보류. 사유·재시도 조건은 [skew 문서 §5](2026-09-05-dependency-skew.md) |
| W2 가지치기 | 완료 (2026-09-12) | [#145](https://github.com/dreamworker0/performance-management/pull/145) Lighthouse 제거 · [#146](https://github.com/dreamworker0/performance-management/pull/146) 문서 | 로컬 브랜치 47→1, worktree 3→1, 원격 56→9(머지된 46개 삭제, `deleteBranchOnMerge` 켬). 문서 드리프트는 계획의 12건 중 **실제 1건**뿐 — 나머지는 컴파일 산출물 경로·예시·이미 고쳐진 것이었다 |
| W3 결정 준비 | 완료 (2026-09-12) | [#149](https://github.com/dreamworker0/performance-management/pull/149) (읽기 전용) | 산출물 [next-feature-decision.md](2026-09-12-next-feature-decision.md). M5·M6·M7 설계 모델 11개 중 현존 1개(AuditLog, 범위 다름). **가장 큰 E2E 공백은 없는 테스트가 아니라 있는데 안 도는 테스트** — `authenticated-flows.spec.ts` 3건이 `E2E_API_BASE` 미설정으로 야간에서 skip된다 |
| W4 서비스 계층 (8개) | 완료 (2026-09-12) | #150·#151·#152·#153·#154·#155·#156·#157·#158 (9개, organizations는 둘로 쪼갬) | Prisma 직접 호출 **88회 → 0회**. 라우트 합계 2,144줄 → 1,097줄. 기존 라우트 테스트 전부 무수정 통과. 서비스 신규 8개. Deploy API 리비전 `-00070-rt2` |
| W5 훅 수렴 (파일럿) | 완료 (2026-09-12) | [#160](https://github.com/dreamworker0/performance-management/pull/160) 머지 `aec8d5d` | 조회 훅 14개 실측: 언마운트 가드 6개, **경쟁 응답 처리 0개, AbortController 0개**, 새로고침 이름 제각각. `useAsyncData` 신설(보장 3개 각각 계약 테스트 + 변이 검증). 계획에 없던 `setData`를 계약에 넣었다 — `useMyRecords.handleDelete`가 낙관적 삭제를 하는데 `refresh()`로 바꾸면 동작이 달라진다. 파일럿 3개 이관(108→100, 136→133, 137→134), **컴포넌트 diff 0줄**, 번들 168.6 KB 무변동 |
| W6 Firestore 조사 | 완료 (2026-09-12) | (이 PR, 읽기 전용) | 산출물 [firestore-exit-plan.md](2026-09-12-firestore-exit-plan.md). **계획의 전제 두 개가 틀렸다** — `firebase-db` 청크에는 `firebase/storage`가 같이 들어 있어 528KB가 통째로 빠지지 않고(실측 firestore 단독 raw 506 KB), 이관하면 초기 페이로드가 168.6 → 175~177 KB로 **나빠진다**(빌드 5회 실측). 도메인은 5개가 아니라 **4개 + 별도 트랙 1개**(기관 미러는 프론트 접점 0). 총 10 웨이브 |

전부 끝나면 CLAUDE.md에는 **바뀐 사실**만 반영한다(삭제된 워크플로, 바뀐 경로, 새 서비스 파일 관례). 점수·서술은 넣지 않는다.

### 7-1. 보안 감사 (계획 외, 2026-09-12)

웨이브가 아니다. W6까지 끝난 뒤 사용자가 "AI 해킹 우려"를 이유로 요청해 `/cso`를 돌렸다. 기계 리포트는 `.security-reports/2026-09-12-200503.json`인데 그 디렉토리는 `.gitignore`에 있어 **로컬에만 남는다** — 저장소에 남는 기록은 이 표다.

후보 19건 → 하드 제외 9 · 신뢰도 게이트 3 · 독립 검증 탈락 2 → **보고 5건**. 5건 전부 같은 날 별도 PR로 고쳐 운영에 반영했다.

| # | 심각도 | 발견 | PR · 커밋 | 검증 | 운영 반영 |
|---|---|---|---|---|---|
| 1 | **CRITICAL** | `mealServiceLogs` update가 들어오는 `organizationId`를 안 봐서, 소속 직원이 수정 한 번으로 자기 일지를 **타 기관 장부에 밀어 넣거나** 없는 기관으로 보내 고아로 만들 수 있었다. 세 분기가 전부 `resource`(기존 문서)만 검사했다 | [#172](https://github.com/dreamworker0/performance-management/pull/172) `92e7a2c` | 에뮬레이터로 변형 4개 재현 → 수정 후 전부 거부. 변이 테스트 | Rules 배포 |
| 2 | MEDIUM | 이용자 영구 삭제에 감사 로그가 없었다. 되돌릴 수 없는 행위인데 덜 위험한 내보내기·일괄 등록·병합은 다 남기고 있어 일관성도 안 맞았다 | [#173](https://github.com/dreamworker0/performance-management/pull/173) `da67b7f` | 라우트 테스트 추가, `auditLog.test.ts` 정적 검사 통과 | `migrate_only`([run](https://github.com/dreamworker0/performance-management/actions/runs/34691988117)) → `deploy_only`, 리비전 `-00073-srz` |
| 3 | MEDIUM | 피드백 AI 초안의 프롬프트 인젝션. **1차** 본문이 따옴표 안에 그대로 보간(비로그인 `/api/public-feedbacks`로 가능), **2차** 해결된 문의가 `pastExamples`로 재주입돼 **이후 다른 사용자의 초안에도 계속 남았다** | [#176](https://github.com/dreamworker0/performance-management/pull/176) `429eed4` | 프롬프트 조립을 순수 함수 4개로 분리, 신규 16건 + 변이 3건. api 748건 무회귀 | 리비전 `-00074-twm` |
| 4 | MEDIUM | 급식 사진을 같은 기관의 **아무 구성원이나 덮어쓸 수** 있었다. `allow write` 하나가 create·update·delete를 다 열었고 uid 스코프가 없었다 | [#175](https://github.com/dreamworker0/performance-management/pull/175) `dc6b187` | 에뮬레이터 테스트 2건 선작성 → 수정 전 덮어쓰기 통과(재현), 수정 후 15/15. 변이 2건 | `released rules storage.rules` |
| 5 | LOW | 미가입자 명단(`preRegistered`)을 기관 전원이 읽었다. 정작 앱은 직원 관리 화면에서만 보여주고 그 화면은 `FULL_ACCESS_ONLY_PAGES`다 — **규칙이 앱 의도보다 넓었다** | [#174](https://github.com/dreamworker0/performance-management/pull/174) `ea380f2` | 에뮬레이터 규칙 테스트 | Rules 배포 |

**발견 4의 서술을 하나 바로잡았다.** 리포트는 "덮어쓰기·**삭제**"라고 적었는데, 에뮬레이터로 보니 삭제는 당시에도 거부됐다 — 규칙이 막아서가 아니라 delete 요청에 `request.resource`가 없어 `request.resource.size`가 `Null value error`를 냈기 때문이다. 실제로 열려 있던 것은 덮어쓰기뿐이다. 조건 순서만 바뀌어도 열리는 우연이라 삭제도 명시적으로 닫았다.

**같은 건에서 비자명한 사실 하나.** `allow update`를 닫는 것만으로는 덮어쓰기가 안 막힌다 — **Storage는 기존 파일 위로 올리는 업로드도 `create`로 평가한다.** `resource == null`이 있어야 한다. 첫 시도가 그대로 통과해서 알았다.

**권고를 그대로 따르지 않은 곳이 한 군데 있다.** 발견 4의 권고는 경로에 uid를 넣는 것(`mealServicePhotos/{orgId}/{uid}/{file}`)이었지만, 앱이 사진을 덮어쓰지도 지우지도 않는 것을 확인하고(저장할 때마다 `Date.now()`로 새 경로, 화면의 사진 제거는 `photoUrls`만 비움) `create`만 남기는 쪽을 골랐다. 경로를 바꿨다면 **이미 올라간 사진의 이전**이 따라왔을 텐데, 이 방식은 기존 파일을 그대로 두고 구멍만 닫는다.

**PR [#171](https://github.com/dreamworker0/performance-management/pull/171)은 발견의 조치가 아니다.** `3db258f`(19:17)로 리포트 생성(20:05)보다 앞선다 — W2 문서 드리프트 작업의 연장이었다. 다만 그 PR이 `/cso` 스킬의 Auth 체크리스트가 2026-07-06에 삭제된 `setCustomClaims` 함수를 가리키던 것을 고쳤고, 그 덕에 이번 감사가 실재하는 `setCustomUserClaims` 호출부 8곳을 제대로 훑었다.

**남은 사용자 확인 2건** (4절·5절에 더해):
- **AI 초안 품질** — 과거 사례에서 질문을 뺐으므로 AI가 참고하는 것은 답변의 말투·톤뿐이다. 실제 초안 몇 건을 보고 판단한다. 나빠졌으면 되돌리는 게 아니라 사례 형식을 다듬는다.
- **급식 사진 업로드** — 영양사 계정으로 신규 저장 한 번, 수정 중 사진 교체 한 번. 앱이 매번 새 경로를 쓰므로 통과해야 정상이다.

`/cso`는 읽기 전용이다. 리포트를 낸 뒤의 수정은 사용자 지시로 별도 진행했고, 감사 문서의 점수·서술은 위 한 건의 사실 정정 외에 건드리지 않았다.

---

## 8. 마스터 실행 프롬프트 (에이전트에게 붙여넣는 것)

```
docs/plans/2026-09-12-round3-execution-prompt.md 를 처음부터 끝까지 읽는다.
0절의 "하지 않는 것"과 "이미 끝난 것"을 먼저 확인하고, 1절 공통 서문을 모든 웨이브 앞에 붙인다.
2절 순서(W0 → W1a → W1b → W1c → W1d → W2 → W3 → W4 → W5 → W6)로 실행한다.

웨이브마다 새 브랜치 → PR → CI 초록 확인 → 3절 형식으로 보고 → 멈춘다.
사용자 확인 전에 다음 웨이브로 가지 않고, 머지도 하지 않는다.
4절의 결정이 필요한 지점에서는 추천안과 함께 묻고 멈춘다.
6절의 금지 목록을 어기지 않는다.

지금 W0부터 시작한다.
```
