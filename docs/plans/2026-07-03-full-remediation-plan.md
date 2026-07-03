# 실적관리 프로그램 전면 개선 실행 계획서

작성일: 2026-07-03
대상: 사회복지관 실적관리 PWA(`performance-management`)
기준 평가: 종합 7.9/10 (2026-07-03 전영역 코드 리뷰 — 프론트 8.1 / API 8.2 / 인프라 8.4 / 테스트 5.7)
선행 문서: [2026-06-17-quality-improvement-plan.md](2026-06-17-quality-improvement-plan.md) — 당시 P0(instructorUserIds 입력 경로 권한)은 반영 완료 확인. 이번 계획은 그 후속으로 남은 경계 구멍과 구조 부채를 다룬다.

## 1. 목적

리뷰에서 확인된 결함을 전량 해소한다. 우선순위는 (1) 기관 내부 역할 경계 봉합, (2) 조용한 실패 제거(백업 경보), (3) 테스트 안전망을 CI가 실제로 지켜주는 상태로 복원, (4) 구조 부채(서버 상태·soft delete·배포 파이프라인) 순이다. 기능 추가는 없다.

## 2. 원칙

1. 보안·데이터 보호 수정은 **재현 테스트를 먼저 작성**한 뒤 고친다.
2. 단계(P) 하나 = PR 하나. 서로 다른 성격의 변경을 한 커밋에 섞지 않는다.
3. 커밋은 한국어 Conventional Commits (`fix:`, `chore:`, `test:`, `feat:`, `refactor:`).
4. 스키마 변경은 반드시 `schema.prisma → npm run api:db:migrate → 배포` 순서를 지킨다.
5. 배포 경로 구분: Hosting/Functions/Rules는 `git push origin master` 자동 배포, **Cloud Run API는 수동 `gcloud run deploy`** (P6 완료 전까지). Cloud Run 배포 전 `api` 로컬 빌드 선행(Dockerfile이 로컬 dist 복사).
6. 각 단계 완료 후 검증: `npm run type-check && npm run lint && npm test && (cd api && npx vitest run)`.

## 3. 단계 요약

| 단계 | 내용 | 규모 | 배포 필요 | 의존성 |
|---|---|---|---|---|
| P0 | 저장소 위생 | 반나절 | 없음 | — |
| P1 | 기관 내 역할 경계 봉합 | 1~2일 | **Cloud Run** | — |
| P2 | 백업 실패 경보 + Functions 보강 | 1일 | Functions | — |
| P3 | 테스트 안전망 복원 (CI·커버리지·rules·E2E) | 1~2주 | 없음(CI만) | P1 이후 권장 |
| P4 | 서버 상태 관리 정리 | 3~5일 | Hosting | — |
| P5 | soft delete + recordType CHECK 제약 | 1주 | Cloud Run + 마이그레이션 | P1 |
| P6 | 배포 파이프라인 (Cloud Run CI·롤백 문서·Docker) | 2~3일 | — | P5와 병행 가능 |
| P7 | 프론트 개선 (모달 접근성·ErrorBoundary·가상화) | 1~2주 | Hosting | P4 이후 권장 |
| P8 | 백엔드 마무리 (로거·rate limit·rules 보강) | 1주 | Cloud Run + Rules | — |

P0 → P1 → P2는 즉시 순차 진행. P3부터는 P4~P8과 부분 병행 가능하나, 회귀 방어를 먼저 세우는 것이 안전하므로 P3를 P4~P7보다 앞세운다.

---

## P0. 저장소 위생 (chore)

| 작업 | 상세 | 완료 기준 |
|---|---|---|
| 추적 잔재 해제 | `git rm --cached out.txt test_audit.txt walkthrough.md eslint_out.json scratch/refactor.js`. `tailwind_v4_refactor.js`도 일회성 스크립트면 함께 처리(내용 확인 후 `scripts/` 이동 또는 제거). | `git ls-files`에 잔재 없음, gitignore와 추적 상태 일치 |
| `users.json` 제거 | 실명·이메일 포함 Firebase Auth export. 커밋 이력에는 없음(확인 완료). 워킹트리에서 삭제하거나 프로젝트 밖으로 이동. | 워킹트리에 PII 파일 없음 |
| api 의존성 취약점 | `cd api && npm audit fix` — `@opentelemetry/core`·uuid 전이 취약점 27건(moderate). **확인 결과 전량 `firebase-admin`(13) 트리 소속으로, 비강제 fix로는 해결 불가**. `--force`는 firebase-admin 13→14 + @sentry/node 10 메이저 브레이킹을 유발. Auth 토큰 검증 핵심 의존성이라 hygiene 커밋에 섞지 않고 **별도 PR로 분리**(에뮬레이터 실토큰 통합 테스트 동반, P3와 연계). | 결정 문서화 완료. 별도 upgrade PR을 백로그로 이관 |
| walkthrough.md 등 보존 여부 | 내용이 유효하면 `docs/`로 이동, 아니면 삭제. | 루트에 산출물성 파일 없음 |

커밋 예: `chore: 추적 잔재 파일 정리 및 api 의존성 취약점 해소`

## P1. 보안 — 기관 내부 역할 경계 봉합 (fix) 🔴 최우선

목표: org 경계는 유지되나 org **내부** 역할 경계가 뚫린 2개 엔드포인트를 막는다. 강사(instructor)/팀장(teamLeader)이 담당 밖 이용자의 실명·연락처·주소에 접근하는 경로다.

| 작업 | 상세 | 완료 기준 |
|---|---|---|
| 재현 테스트 선행 | `api/src/__tests__/exports.routes.test.ts`에 instructor가 담당 외 카테고리 실적을 내보내는 케이스, `statistics.routes.test.ts`에 instructor가 팀 스코프 밖 이용자를 `/by-client/:clientId` 조회하는 케이스 추가. **먼저 실패 확인.** | 신규 테스트가 현재 코드에서 실패 |
| CSV 내보내기 스코프 | `api/src/routes/exports.ts:42-74` — `getPerformanceRecordsList`(`performanceRecordService.ts:95-107`)와 동일하게 `scopeCategoriesForRole` 적용. 로직 재사용, 중복 구현 금지. | instructor는 담당 카테고리 실적만 내보내짐, 테스트 통과 |
| 이용자별 통계 스코프 | `api/src/services/statisticsClientService.ts:17` — `isClientInTeamScope` 검증 추가(기존 클라이언트 상세 API와 동일 규칙). 스코프 밖이면 403. | 테스트 통과 |
| `/members` 통계 역할 검토 | `statistics.ts:144-157` — 집계·익명이라 저위험. admin 이상으로 제한할지 판단 후 최소 주석으로 정책 명시. | 정책이 코드에 명시됨 |
| 체험 모드 GET 감사 로그 | `middleware/auth.ts:96` — `x-sa-test-role` 감사 로그를 GET 포함 전 메서드로 확장. | GET 조회도 `jsonPayload.event`로 추적 가능 |
| Cloud Run 배포 | api 빌드 → `gcloud run deploy`. **주의: 머지만 되고 미배포 상태인 form-data HIGH 수정이 이번 배포에 함께 반영됨** (의도된 것, 배포 후 메모 갱신). | 운영에서 instructor 계정으로 담당 외 내보내기 403/빈 결과 확인 |

커밋 예: `fix: 실적 내보내기·이용자 통계에 역할 스코프 적용 (기관 내 권한 경계)`

## P2. 백업 실패 경보 + Functions 보강 (fix)

목표: 재해 복구의 전제인 백업이 조용히 실패하는 경로를 제거한다.

| 작업 | 상세 | 완료 기준 |
|---|---|---|
| 백업 실패 경보 | `functions/src/backupFirestore.ts:36-38` — 실패 시 `console.error`만 하고 종료. Sentry capture + Discord 웹훅 경보(기존 알림 유틸 재사용) 추가하고 에러를 재던져 함수 실패로 기록. | 실패 시 경보 발송 테스트 통과 |
| 버킷명 검증 | `backupFirestore.ts:18` — `${projectId}.appspot.com` 하드코딩. 실제 백업 버킷명을 확인하고 env/param화. 최초 1회 수동 실행으로 백업 파일 생성 확인. | 운영 버킷에 백업 산출물 존재 확인 |
| 데드 임포트 제거 | `backupFirestore.ts:4`의 미사용 `getFirestore`. | lint 통과 |
| 배포 | `git push origin master` 자동 배포 경로(Functions 포함). | 다음 스케줄 실행 정상 로그 확인 |

커밋 예: `fix: Firestore 백업 실패 시 경보 발송 및 버킷명 검증`

## P3. 테스트 안전망 복원 🟠 최대 투자 대비 효과

목표: "잘 만든 테스트가 파이프라인 밖에 있는" 상태를 끝낸다. 4개 하위 작업은 독립적이므로 PR을 나눈다.

### P3a. functions 테스트 CI 편입 (반나절)

| 작업 | 상세 | 완료 기준 |
|---|---|---|
| CI 스텝 추가 | `.github/workflows/ci.yml`에 `cd functions && npm test` (Jest, 에뮬레이터 불필요 단위 테스트 우선). 에뮬레이터 기반(`test:emulator`)은 `firebase emulators:exec`로 감싸 별도 스텝 또는 후속. | CI에서 functions 96케이스 실행·통과 |

### P3b. 커버리지 게이트 실질화 (1일)

| 작업 | 상세 | 완료 기준 |
|---|---|---|
| CI 커버리지 수집 | `ci.yml:80`의 `npx vitest run` → `npx vitest run --coverage`. api에도 `@vitest/coverage-v8` 설정 추가. | CI 로그에 커버리지 리포트 출력 |
| 임계값 현실화 | `vitest.config.js:32-38`의 lines 5% → 실측 후 "현재값 - 1%p"로 시작해 락킹(ratchet). 분기별 +10%p 상향, 목표 40~50%. api는 측정 후 동일 방식. | 커버리지 하락 시 CI 실패 |
| 낡은 산출물 정리 | `coverage/`가 gitignore 대상인지 확인, 추적 중이면 P0에 편입. | — |

### P3c. Firestore 규칙 테스트 (1~2일)

| 작업 | 상세 | 완료 기준 |
|---|---|---|
| rules 유닛 테스트 | 이미 설치된 `@firebase/rules-unit-testing`(현재 사용처 0건)으로 `firestore.rules` 검증: 타 기관 문서 read/write 거부, 역할 게이트(orgAdmin/superAdmin), users create 시 role 자가 주입 거부, notifications 생성 제한. `assertFails`/`assertSucceeds` 기반, `firebase emulators:exec`로 실행. | 격리·역할 핵심 규칙이 자동 검증됨, CI 편입 |

### P3d. E2E 핵심 여정 활성화 (1주, 이 단계의 본체)

전제: 로컬 `api/.env`가 운영 DB를 가리켜 인증 후 E2E를 켤 수 없는 상태(`e2e/core-workflows.spec.ts:6-13` 주석). 테스트 전용 스택을 만든다.

| 작업 | 상세 | 완료 기준 |
|---|---|---|
| 테스트 DB 분리 | Neon 브랜치 기능으로 `e2e` 전용 브랜치 생성. `api/.env.test`에 해당 `DATABASE_URL` + 테스트용 `PII_ENCRYPTION_KEY`. CI에서는 GitHub Secrets로 주입. | 운영 DB와 완전 분리된 테스트 DB |
| 시드 스크립트 | `scripts/seed-e2e.ts`(tsx 실행): 테스트 기관 1, admin/instructor 계정, 카테고리 트리, 이용자 수 명, 등록 명단. 실행 시 기존 데이터 초기화 후 재시드(멱등). | 반복 실행 가능한 시드 |
| Auth 에뮬레이터 연동 | Playwright 전역 setup에서 `VITE_USE_EMULATOR=true` + Auth 에뮬레이터(9099) 계정 생성, API는 에뮬레이터 발급 토큰 검증 모드로 기동. | 로그인 후 세션으로 E2E 진행 가능 |
| fixme 4건 해제 | `core-workflows.spec.ts:18-43` — ① 개별 실적 입력→조회, ② 출석부 일괄 입력, ③ 통계 집계 일치, ④ 엑셀 내보내기. 오프라인 PWA 2건(`offline-pwa.spec.ts`)과 `error-recovery.spec.ts:34`는 후속(선택). | 핵심 여정 4개가 CI에서 실행·통과 |

### P3e. 에뮬레이터 테스트 로직 복제 제거 (반나절)

| 작업 | 상세 | 완료 기준 |
|---|---|---|
| 실제 함수 import | `functions/src/__tests__/joinOrganization.emulator.test.ts:21-120`이 비즈니스 로직을 테스트 파일에 복제(`executeJoinOrganization`). 핸들러 로직을 순수 함수로 추출해 프로덕션 코드와 테스트가 같은 구현을 쓰도록 리팩터. | 테스트가 실제 구현을 검증 |

커밋 예: `test: functions 테스트 CI 편입`, `test: 커버리지 게이트 실질화`, `test: Firestore 규칙 유닛 테스트 추가`, `test: E2E 핵심 업무 여정 활성화`

## P4. 서버 상태 관리 정리 (refactor)

목표: "수제 SWR + 아무도 구독하지 않는 갱신 이벤트"(`src/lib/api/client.ts:85`의 `api-cache-updated` dispatch, 리스너 0건) 상태를 끝낸다.

**권고: TanStack Query 도입** (2단계 진행). in-flight 중복 제거·자동 재검증·화면 간 캐시 공유·낙관적 업데이트를 표준으로 확보한다. 수제 캐시에 소비 훅만 붙이는 경량안도 가능하나, 이미 매니저 훅마다 `useState+useEffect+fetchData` 수동 패턴이 흩어져 있어 근본 해소가 안 된다.

| 작업 | 상세 | 완료 기준 |
|---|---|---|
| 1단계: 도입 + 파일럿 | `@tanstack/react-query` 설치, `QueryClientProvider`를 `appEntry.tsx`에 배치. 파일럿 도메인 1개(직원 관리 `useEmployeeManager`)를 `useQuery`/`useMutation`으로 전환. `apiFetch` 래퍼는 그대로 queryFn으로 사용(절대 규칙 6 유지). | 파일럿 화면 동작 동일 + 중복 요청 제거 확인 |
| 2단계: 점진 전환 | 이용자→카테고리→실적 순으로 매니저 훅 전환. 전환된 도메인은 `client.ts` 수제 캐시 경유 제거. | 신규 도메인 조회가 전부 React Query 경유 |
| 이벤트 정리 | 전환 완료 도메인부터 `api-cache-updated` dispatch 제거. 전체 전환 후 수제 SWR 캐시 코드 삭제. | 사장 코드 0 |
| 번들 확인 | `manualChunks`에 react-query 청크 추가, postbuild 크기 검사 통과. | 번들 예산 내 |

커밋 예: `refactor: TanStack Query 도입 및 직원 관리 도메인 전환`

## P5. DB 구조 — soft delete + 무결성 제약 (feat/fix)

목표: 감사·복구 요구가 큰 도메인에서 하드 삭제를 없애고, 5유형 단일 테이블의 무결성을 DB 레벨로 내린다. **절대 규칙 2(스키마→마이그레이션→배포) 엄수.**

| 작업 | 상세 | 완료 기준 |
|---|---|---|
| 유니크 제약 드리프트 확인 | `PerformanceRecord`의 중복 방지 유니크 인덱스가 `schema.prisma`에 없는데 서비스는 P2002를 처리(`performanceRecordService.ts:229`). `npx prisma migrate diff`로 스키마-DB 정합 확인, 드리프트면 스키마에 명시. | `prisma migrate diff` 클린 |
| soft delete 도입 | `PerformanceRecord`, `Client`, `Category`에 `deletedAt DateTime?` 추가. DELETE 라우트를 `deletedAt` 세팅으로 전환, 모든 조회에 `deletedAt: null` 필터(서비스 공통 헬퍼로 강제). 복구 엔드포인트는 admin 전용. 기존 하드 삭제와의 호환은 마이그레이션에서 처리할 것 없음(신규 컬럼 nullable). | 삭제→목록 미노출→복구 왕복 테스트 통과 |
| recordType CHECK 제약 | 마이그레이션 raw SQL로 Postgres CHECK 추가: INDIVIDUAL/ATTENDANCE→`clientId IS NOT NULL`, PARTNER→`partnerId IS NOT NULL AND headCount IS NOT NULL`, STAFF→`participantUserId IS NOT NULL`, AGGREGATE→카운트 필드 NOT NULL. 기존 데이터 위반 여부를 사전 점검 쿼리로 확인 후 적용. | 위반 insert가 DB에서 거부됨 |
| 통계·내보내기 필터 반영 | 통계 3종·CSV가 `deletedAt: null`을 타는지 테스트로 고정. | 테스트 통과 |
| 배포 | 마이그레이션 적용 → api 빌드 → Cloud Run 배포. | 운영 정상 |

커밋 예: `feat: 실적·이용자·사업 soft delete 도입`, `fix: 실적 유형별 무결성 CHECK 제약 추가`

## P6. 배포 파이프라인 (chore)

| 작업 | 상세 | 완료 기준 |
|---|---|---|
| Cloud Run 배포 워크플로 | `.github/workflows/deploy-api.yml` 신설: `api/**` 변경 시 트리거 → api 테스트 → `prisma migrate deploy`(게이트) → 빌드 → `gcloud run deploy`. 서비스 계정은 기존 deploy.yml 방식(임시 파일) 재사용. 수동 승인(environment protection) 옵션 검토. | push만으로 API 배포 가능, "CI 통과=배포됨" 성립 |
| ROLLBACK.md 보강 | Cloud Run 리비전 트래픽 전환 절차(`gcloud run services update-traffic`) 추가. 마이그레이션 롤백 주의사항(파괴적 마이그레이션은 롤포워드 원칙) 명시. | 문서만 보고 API 롤백 가능 |
| Docker 하드닝 | `api/Dockerfile`: `USER node` 추가, `--only=production` → `--omit=dev`. | 컨테이너 비루트 실행 |
| deploy.yml concurrency | `concurrency: { group: deploy-prod, cancel-in-progress: false }` 추가로 연속 push 경합 방지. | 동시 배포 런 없음 |
| 문서 드리프트 수정 | `OPERATIONS.md`·`ROLLBACK.md`의 `ocrDashboard`→`ocrDocument`, 존재하지 않는 `archiveDriveLogs` 제거(실제는 `dailyNightlyBatch`), "EmailJS 401"→nodemailer/Gmail 기준으로 갱신. | 문서와 `functions/src/index.ts` 일치 |

커밋 예: `chore(ci): Cloud Run API 배포 워크플로 추가`, `docs: 운영 문서 함수명 드리프트 수정 및 Cloud Run 롤백 절차 추가`

## P7. 프론트 개선 (refactor)

| 작업 | 상세 | 완료 기준 |
|---|---|---|
| 공용 Modal 프리미티브 | `ConfirmModal` 수준(포커스 트랩·`role="dialog"`·`aria-modal`·Escape·배경 클릭)을 가진 `src/components/common/Modal.tsx` 신설. `RecordBulkRegisterModal`, `EmployeeAddModal`, `TeamManageModal` 등 기존 모달을 순차 적용(모달당 1커밋). | 모든 모달 키보드 조작 가능, axe E2E 통과 |
| 라우트 ErrorBoundary | `AdminLayout`·`EmployeeLayout`의 lazy 페이지를 개별 `<ErrorBoundary>`로 래핑 — 한 페이지 크래시가 전체 화면을 대체하지 않도록. | 페이지 단위 격리 확인 |
| RecordBulkRegisterModal 분해 | 붙여넣기 파싱·정규화(`makeEmptyRow`, `normalizeDate`, `handlePaste` 등 `:49-257`)를 순수 함수로 `lib/` 추출 + `useBulkRecordTable` 훅. 기존 `recordBulkParse.test.ts`에 추출 함수 테스트 추가. | 574줄 → 뷰/훅/lib 분리, 테스트 통과 |
| 리스트 가상화 | 이용자·실적 목록에 `@tanstack/react-virtual` 적용(임계 규모 조건부). P4의 react-query와 같은 벤더라 번들 시너지. | 1천 행 이상에서 스크롤 부드러움 |
| DTO 매퍼 | `as unknown as User[]` 이중 캐스팅(`useEmployeeManager.ts:52,76,90`)을 zod 파서 기반 매퍼로 대체. P4 전환과 함께 진행하면 중복 작업 방지. | `as unknown as` 캐스팅 0건 |

## P8. 백엔드 마무리 (fix/chore)

| 작업 | 상세 | 완료 기준 |
|---|---|---|
| 구조화 로거 | pino 도입, `console.log/error` + `[태그]` 패턴을 레벨·JSON 로깅으로 전환. 요청 상관관계(request id) 포함. Cloud Logging `jsonPayload` 필터 가능. | 주요 경로 로그가 구조화됨 |
| 백그라운드 실패 관측 | `feedbacks.ts:209, 316, 364`의 fire-and-forget(AI 초안·FCM·이메일) 실패를 Sentry로 전송. Cloud Run 스케일다운으로 인한 중단 리스크는 주석으로 명시(작업 큐 도입은 범위 외). | 조용한 실패 0 |
| 엔드포인트별 rate limit | AI 초안 생성·CSV 내보내기·통계에 전역 300/min과 별개의 강한 제한 추가. | 고비용 경로 폭주 차단 |
| 이메일 HTML 이스케이프 | `feedbacks.ts:340-360`의 `replyText`·`authorName` 보간을 이스케이프 헬퍼 경유로. | 저장형 HTML 주입 불가 테스트 통과 |
| firestore.rules 보강 | `firestore.rules:67-68` orgAdmin update에 `affectedKeys()`로 `organizationId`·`role`·`status` 변경 봉쇄. P3c의 rules 테스트로 검증. | rules 테스트 통과 후 배포 |
| orgGuard 전용 테스트 | `middleware/orgGuard.ts` 교차기관 차단 단위 테스트 추가(현재 부재). | 격리 핵심 로직 명시 테스트 |
| type-aware lint 검토 | `recommendedTypeChecked` + `no-floating-promises` 도입 시 위반 규모를 측정하고 단계 적용 판단. | 판단 결과 기록 |

## 4. 보류(범위 외) 항목

- Firestore→API 마이그레이션 완결(organizations·notifications 등) — 별도 도메인 이관 계획으로 분리.
- 작업 큐(Cloud Tasks) 도입 — P8의 fire-and-forget 관측 강화로 우선 대응.
- E2E 오프라인 PWA 시나리오 2건 — P3d 완료 후 후속.

## 4-1. 실행 현황 (2026-07-03 세션)

로컬 스택 브랜치로 순차 구현·검증. push·PR·배포는 사용자 판단(로컬 브랜치만).

| 단계 | 상태 | 브랜치 | 검증 |
|---|---|---|---|
| 계획서 | ✅ | `docs/full-remediation-plan` | — |
| P0 위생 | ✅ | `chore/remediation-p0-hygiene` | 추적 잔재 0 확인 |
| P1 역할 경계 | ✅ | `fix/remediation-p1-role-scope` | 재현 테스트 5건 → api 285 통과 |
| P2 백업 경보 | ✅ | `fix/remediation-p2-backup-alert` | functions 90 통과 |
| P3a/b CI·커버리지 | ✅ | `chore/remediation-p3-test-safety` | 프론트/ api 커버리지 게이트 통과 |
| P3c 규칙 테스트 | ✅ | (P3 브랜치) | 에뮬레이터 규칙 23건 통과 |
| P3e 에뮬 복제 제거 | ✅ | `refactor/…p3e…`(P3 스택) | 에뮬 5 + 단위 90 통과 |
| P6 배포 파이프라인 | ✅ | `chore/remediation-p6-deploy-pipeline` | 워크플로 YAML 파싱·문서 검증 |
| P8 백엔드 하드닝 | ✅ | `fix/remediation-p8-backend-hardening` | api 296 + 규칙 23 통과 |
| P7 라우트 ErrorBoundary | ✅ | `refactor/remediation-p7-route-error-boundary` | type-check·build 통과 |
| P7 공용 Modal 프리미티브 | ✅(부분) | `refactor/remediation-p7-modal-primitive` | Modal 신규 + 모달 2종 이관, build 통과 |
| P4 TanStack Query 파일럿 | ✅(파일럿) | (P7-modal 스택) | 도입 + useMyOrganization 전환, 192 테스트·build 통과 |
| **P3d E2E 핵심 여정** | ⏸ 보류 | — | 인프라 필요(아래) |
| **P4 나머지 도메인** | ⏳ 점진 | — | 직원·이용자·카테고리·실적 훅 이관(런타임 검증 동반) |
| **P5 soft delete** | ⏸ 미착수 | — | 라이브 DB 마이그레이션 필요 |
| **P7 나머지 모달·가상화** | ⏳ 점진 | — | 남은 모달 Modal 이관·리스트 가상화·DTO 매퍼 |

### 남은 작업 핸드오프

**P3d (E2E 핵심 여정)** — 자율 실행 불가(외부 인프라). 필요한 준비:
1. Neon `e2e` 브랜치 생성 → 접속 문자열 확보.
2. GitHub Secrets: `E2E_DATABASE_URL`, 테스트용 `PII_ENCRYPTION_KEY`.
3. `scripts/seed-e2e.ts`(기관1·admin/instructor·카테고리·이용자·명단) 작성 후 CI에서 Auth 에뮬레이터 + 시드로 `core-workflows.spec.ts` fixme 4건 해제.
   준비되면 이 부분은 반나절 내 활성화 가능(설계는 계획 P3d 참조).

**P5 (soft delete + CHECK)** — 스키마·마이그레이션·쿼리 필터가 모든 조회 경로를 빠짐없이
덮어야 하고(누락 시 삭제 레코드 노출), `prisma migrate`가 라이브/섀도 DB를 요구한다.
자율 세션에서 실DB 검증이 불가하여 미착수. 착수 시: 전 서비스의 findMany/findFirst에
`deletedAt: null` 강제 헬퍼를 먼저 만들고, 마이그레이션은 P6의 `deploy-api.yml`
`run_migration` 게이트로 적용.

**P4 나머지 도메인** — 기반(QueryClientProvider·queryClient)과 파일럿(useMyOrganization)은
완료. 남은 매니저 훅을 useQuery/useMutation으로 점진 전환: 이용자 → 카테고리 → 직원(복잡,
낙관적 업데이트 있음) → 실적 순. `apiFetch`는 queryFn으로 유지. 각 전환은 해당 화면을
실제로 클릭해 런타임 검증(자동 테스트만으로 부족). 전환 완료 도메인부터 `client.ts`의
미소비 `api-cache-updated` dispatch 제거, 최종적으로 수제 SWR 캐시 삭제.

**P7 나머지** — 공용 `<Modal>`은 완료(ClientCreateModal·PartnerCreateModal 이관). 남은
모달(RecordBulkRegisterModal·EmployeeManagerModals·Client/Category 일괄 등록 등)을 동일
패턴으로 순차 이관, `RecordBulkRegisterModal` 파싱 로직 lib 추출, 임계 규모 리스트 가상화,
DTO zod 매퍼.

## 5. 진행 관리

- 각 단계 완료 시 이 문서의 해당 표에 체크 표시 대신 CHANGELOG.md에 기록한다.
- P1·P5처럼 Cloud Run 배포가 필요한 단계는 배포 직후 운영 스모크(로그인→실적 입력→통계)를 수행한다.
- 순서 재조정 기준: 보안(P1)과 안전망(P3)이 완료되기 전에는 P5(스키마 변경) 같은 파괴 가능성 있는 작업을 시작하지 않는다.
