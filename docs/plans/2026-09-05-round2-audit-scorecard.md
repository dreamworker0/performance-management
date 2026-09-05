# 2차 전수 점검 — 점수표와 개선 프롬프트 (2026-09-05)

기준 커밋 `80c6dde` (master, PR #105 머지 직후). 1차 감사([2026-09-03-program-audit-scorecard.md](2026-09-03-program-audit-scorecard.md))의 W1~W12가 전부 머지된 뒤의 새 기준선이다.

1차와 다른 점 셋 — **하네스 엔지니어링을 독립 축으로 넣었고**, **성능을 실측 기반으로 바꿨고**, **배포 파이프라인 관측을 0단계로 강제했다.**

이 문서의 모든 수치는 이 저장소에서 실제로 실행한 명령의 출력이다. 실행하지 않은 항목은 "미실시"로 표시하고 이유를 적었다. 추정으로 점수를 매긴 칸은 없다.

측정 환경: Windows 11 / Node v22.23.2 / npm 10.9.8 / 로컬 워크트리 `D:\apps\실적관리프로그램`.

---

## 0. 배포 파이프라인 관측 (0단계 결과)

마지막 master 머지(PR #105, `80c6dde`)의 사슬 셋이 전부 초록이다.

| 워크플로 | 결론 | 소요 | run |
|---|---|---|---|
| CI — 린트·테스트·빌드 | success | 8m18s | [33923596212](https://github.com/dreamworker0/performance-management/actions/runs/33923596212) |
| Deploy — 프로덕션 배포 | success | 6m27s | [33924217036](https://github.com/dreamworker0/performance-management/actions/runs/33924217036) |
| Deploy API — Cloud Run | success | 25s | [33924217153](https://github.com/dreamworker0/performance-management/actions/runs/33924217153) |

CI 7잡(정적 검사 · 프론트엔드 · API · Functions · 보안 감사 · 보안 규칙 · 브라우저) 전부 success.

### ⚠️ 자동 배포 경로는 아직 한 번도 완주하지 않았다

Deploy API의 25초는 완주가 아니라 스킵이다. 잡 결과 원문:

```
migration-guard | success
migrate-api     | skipped
deploy-api      | skipped
```

가드 로그 원문:
```
운영 리비전 커밋: cd1f2efd3303fc04df46cd5d35d7a6005ffb2d19
api/ 변경 없음 — 자동 배포를 건너뜁니다.
```

`deploy-api.yml`을 `workflow_run` 기반으로 재설계한 뒤(PR #102, W11) 자동 경로로 실행된 run은 4건이고 **네 건 모두 `deploy-api` 잡이 skipped다.**

| run | 시각 | 이벤트 | deploy-api |
|---|---|---|---|
| 33924217153 | 2026-09-04T22:08Z | workflow_run | skipped |
| 33884084911 | 2026-09-04T14:30Z | workflow_run | skipped |
| 33882787114 | 2026-09-04T14:16Z | workflow_run | skipped |
| 33879423393 | 2026-09-04T13:40Z | workflow_run | skipped |
| 33810411330 | 2026-09-03T21:54Z | **workflow_dispatch(수동)** | **success** |

즉 **CI 성공 → 이미지 빌드 → Cloud Run 배포 → `/health/ready`·트래픽 100% 검증**의 자동 사슬이 끝까지 도는 것을 아무도 본 적이 없다. 스킵 자체는 정상 동작이다(`git diff --name-only cd1f2ef origin/master -- api` 가 비어 있음 — 운영 API 코드는 master와 일치). 하지만 이것은 관측된 사실이 아니라 "될 것이다"이고, 1차 감사가 정확히 이 지점에서 하루를 잃었다.

**→ W0으로 처리한다.** `api/` 를 건드리는 첫 웨이브 직전에 `api/` 안의 무해한 커밋 하나를 PR로 머지해 완주를 실제로 본다.

### 마이그레이션 이력 — 운영은 최신, 드리프트는 개발 브랜치에만

**결론 먼저: 운영 DB는 27개 마이그레이션이 전부 적용된 상태다. 조치할 것이 없다.** 1차 W12가 남긴 `npx prisma migrate resolve --applied 20260903120000_baseline_drift_repair`도 **이미 실행됐다.**

이 절은 그 결론에 이르는 과정을 남긴다. 중간에 "운영에 드리프트 5건"으로 오인한 구간이 있었고, 원인은 `api/.env`가 운영이 아니라 개발 브랜치를 가리킨다는 것이었다. 같은 함정을 다시 밟지 않도록 경위를 적는다.

#### 운영 DB 실측 (읽기 전용 진단, 사용자 실행)

| 검사 | 결과 |
|---|---|
| organizations / users / **performance_records** | 14 / 50 / **4,293** |
| prisma 이력: 완료 | **27** (= 저장소의 마이그레이션 27개 전부) |
| 진짜 잠금(`rolled_back_at` 없는 미완료) | **없음 → 잠기지 않음** |
| `organizations.requireReservationApproval` | 없음 (적용됨) |
| `perf_*_unique` 인덱스 3개 | 있음 + `deletedAt` 조건 (적용됨) |
| `organizations.clientSearchFields` | 있음 (적용됨) |
| baseline_drift_repair 객체 6개 | 전부 있음 |
| 복합 인덱스 7개 / 중복 인덱스 제거 2개 | 전부 있음 / 전부 제거됨 |

#### ⚠️ 그러나 — 운영에서 마이그레이션이 5번 실패한 기록이 있다

`_prisma_migrations`에 `finished_at IS NULL`인 행이 **5건**이다. 전부 `rolled_back_at`이 채워져 있어 **지금 아무것도 막고 있지 않다.** 하지만 이것은 **운영에서 마이그레이션이 다섯 번 실패해 사람이 수동으로 복구했다는 기록**이다.

개발 브랜치에서 확보한 실패 로그 원문(같은 계열의 사건):
```
Migration name: 20260703120000_add_performance_record_soft_delete
Database error code: 42701
A migration failed to apply. New migrations cannot be applied before the error is recovered from.
```

**42701 = `duplicate_column`.** `api/prisma/migrations/20260828000000_add_client_search_fields/migration.sql`은 지금도 가드 없는 `ALTER TABLE ... ADD COLUMN`이고, 이런 DDL을 막는 CI 검사는 없다. **운영이 지금 깨끗한 것과, 다음번에 또 깨지지 않는 것은 별개다.**

#### 개발 브랜치는 5개 뒤처져 있다 (저위험)

`api/.env`가 가리키는 DB는 운영이 아니다 — 엔드포인트가 다르고(`ep-broad-sea-…` vs 운영 `ep-summer-sun-…`), organizations 1 · users 3 · **performance_records 0**이다.

`cd api; npx prisma migrate status` 출력 원문 (개발 브랜치):
```
Datasource "db": PostgreSQL database "neondb", schema "public"
  at "ep-broad-sea-ao5aimqm.c-2.ap-southeast-1.aws.neon.tech"

27 migrations found in prisma/migrations
Following migrations have not yet been applied:
20260731000000_drop_require_reservation_approval
20260822000000_perf_unique_exclude_soft_deleted
20260828000000_add_client_search_fields
20260903120000_baseline_drift_repair
20260903130000_add_composite_indexes
```

#### 개발 브랜치 객체 상태 (진단 결과)

| 마이그레이션 | 객체 상태 | 판정 |
|---|---|---|
| `drop_require_reservation_approval` | `requireReservationApproval` **있음** | 진짜 미적용 |
| `perf_unique_exclude_soft_deleted` | 인덱스 3개 **구버전**(deletedAt 조건 없음) | 진짜 미적용 |
| `add_client_search_fields` | `clientSearchFields` **없음** | 진짜 미적용 (여기선 안전) |
| `baseline_drift_repair` | enum·컬럼·payments 테이블 **6개 전부 있음** | db push 유산 — W12가 예상한 그대로 |
| `add_composite_indexes` | 신규 인덱스 7개 **전부 없음**, 제거 대상 2개 **아직 있음** | 진짜 미적용 |

`baseline_drift_repair`의 DDL은 전부 `IF NOT EXISTS`/`DO` 블록이므로 이 브랜치에서는 `migrate deploy`가 그대로 통과한다(무해한 no-op). 즉 **개발 브랜치는 `npx prisma migrate deploy` 한 번으로 정리된다.**

개발 브랜치에도 `finished_at IS NULL` 행이 1건 있으나 `rolled_back_at`이 채워져 있다(2026-07-06 10:50 실패 → 10:52 `resolve --rolled-back`). 잠금 아님.

#### 5개 DDL의 재실행 안전성 (저장소 SQL 원문 분석)

| 마이그레이션 | DDL 성격 | 이미 적용된 DB에 재실행하면 |
|---|---|---|
| `drop_require_reservation_approval` | `DROP COLUMN **IF EXISTS**` | 안전 |
| `perf_unique_exclude_soft_deleted` | `DROP INDEX IF EXISTS` → `CREATE UNIQUE INDEX` | 안전 (드롭 후 재생성, 새 조건이 구버전보다 느슨해 데이터 위반 위험 없음) |
| **`add_client_search_fields`** | **`ALTER TABLE ... ADD COLUMN` — 가드 없음** | **💥 실패 (`column already exists`)** |
| `baseline_drift_repair` | 전부 `IF NOT EXISTS` (W12 설계 의도) | 안전 |
| `add_composite_indexes` | 전부 `CREATE/DROP INDEX IF NOT EXISTS` | 안전 |

**위험의 실체.** Prisma는 순서대로 적용하다 실패하면 멈추고 그 마이그레이션을 **failed로 기록한다. 그러면 `resolve`로 풀기 전까지 이후 모든 마이그레이션이 영구히 막힌다.** 운영에서 이미 5번 일어났고 그때마다 사람이 수동으로 복구했다.

**→ 프롬프트 M-1로 처리한다. 운영 조치는 없고, 재발 방지 CI 검사와 개발 브랜치 정리만 남았다.**

### 이 절이 남긴 교훈 (하네스)

운영 상태를 확인하려던 명령이 **말없이 개발 브랜치를 읽었다.** 두 DB는 같은 Neon `ap-southeast-1`에 있어 호스트만으로는 구별되지 않는다. 한동안 개발 브랜치의 드리프트를 운영 사고로 오인했다.

일반화하면 — **"어느 DB를 보고 있는지"를 명령이 스스로 말하지 않는다.** 진단 스크립트가 행 수를 먼저 찍게 한 것이 결국 판별 신호였다. 운영을 다루는 절차 문서(`.agent/workflows/db-seed.md`, `cloud-run-deploy.md`)에 "`api/.env`는 개발 브랜치다 — 운영을 보려면 `DATABASE_URL`을 덮어써라"를 명시할 것을 프롬프트 M-1에 넣었다.

### 운영 확인 완료

- ~~DB 정체~~ — **해소.** `api/.env`는 개발 브랜치(`ep-broad-sea-…`), 운영은 `ep-summer-sun-…`.
- ~~운영 마이그레이션 상태~~ — **해소. 27개 전부 적용, 잠금 없음. 조치 불필요.**
- ~~W12 `migrate resolve`~~ — **해소. 이미 실행됐다.**
- **운영 데이터 규모 — 확인됨.** 실측 **4,293행**(사용자 답변 "1만 행 미만"과 일치). A축 통계 SQL 이관 우선순위에 반영했다(아래 A-4).

### ⚠️ 이 진단 과정에서 생긴 조치 사항 — 운영 DB 자격증명 노출

진단 중 `gcloud secrets versions access latest --secret=DATABASE_URL`의 출력이 터미널에 평문으로 찍혔고, 그 내용이 작업 대화에 붙여졌다. **운영 `neondb_owner` 자격증명을 회전할 것을 권한다.**

1. Neon 콘솔에서 `neondb_owner` 롤 비밀번호 재설정
2. Secret Manager `DATABASE_URL`에 새 버전 추가
3. Cloud Run 재배포 — 시크릿 참조가 `latest`여도 **기존 인스턴스는 옛 값을 들고 있다.** 새 리비전이 떠야 교체된다
4. `pg-backup.yml` 등 같은 시크릿을 쓰는 워크플로가 새 버전을 받는지 확인

앞으로 운영 DB를 진단할 때는 값을 화면에 띄우지 않고 바로 환경변수에 넣는다:
```
$env:DATABASE_URL = (gcloud secrets versions access latest --secret=DATABASE_URL --project=performance-management-e52ed)
... ; Remove-Item Env:\DATABASE_URL
```
이 절차를 프롬프트 M-1 4단계의 문서화 대상에 포함했다.

---

## 1. 점수표

### 1-A. 1차 30개 영역 재채점

점수를 올리기 위해 기준을 낮추지 않았다. 변동 없는 항목은 "코드가 그대로"임을 확인한 결과다.

| 영역 | 1차 | 2차 | 변동 근거 |
|---|:---:|:---:|---|
| 멀티테넌트 격리 (organizationId) | 9.0 | **9.0** | 코드 변동 없음. 다만 기계 검사가 여전히 0 — 아래 하네스 B-2에서 별도 감점 |
| 인증·인가 | 6.0 | **8.5** | 4개 라우터 전부 게이트 적용 확인: `performanceRecords.ts` `requirePagePermission('records')`, `counseling.ts` 동일, `statistics.ts:requirePagePermission('progress','read')`, `exports.ts:14 requireAnyPagePermission([...])`. 회귀 방어 테스트 `api/src/__tests__/pagePermissions.test.ts` 존재, api 테스트 전반 403 단언 178건 |
| PII 암호화 | 7.0 | **7.0** | 상담 내용·직원 연락처 평문 그대로. 키 회전은 `.agent/rules/pii-encryption.md:40`이 "미지원(v1 단일 키)"로 명시 — 인지는 하되 절차·스크립트 없음 |
| 입력 검증 | 6.0 | **7.0** | 상한 상수화 확인(`api/src/lib/statsGuard.ts:22 MAX_STATS_RECORDS=300_000`, `:31 MAX_EXPORT_RECORDS=50_000`). 프론트 응답 검증은 여전히 `src/lib/api/client.ts` 한 파일뿐(21개 클라이언트 중) |
| 시크릿·로깅 | 8.0 | **8.0** | `npm run audit` 게이트 통과. 로깅 구조는 변동 없음 |
| Firestore·Storage 규칙 | 8.0 | **8.0** | 규칙 11개 컬렉션 중 `preRegistered`만 테스트 없음(아래 C-5). 나머지 10개는 `firestore-tests/rules.test.ts`가 커버 |
| Cloud Functions | 7.0 | **7.5** | App Check는 7개 callable 전부 `enforceAppCheck: false`로 여전히 미적용. 다만 `askAI.ts:66 checkRateLimitByUid("askAI", uid, 5, 60)`, `ocrDocument.ts:82` 동일 — 비용 남용 경로에 uid별 rate limit이 실제로 걸려 있어 1차 평가보다 위험이 낮다 |
| DB 스키마 | 7.0 | **7.0** | 변동 없음 |
| 마이그레이션 | 8.0 | **7.0** | 운영 실측 결과 **27개 전부 적용·잠금 없음** — 1차가 남긴 W12 `resolve`도 이미 됐다. 이력 파일도 27개 선형에 의도 주석이 충실하다. 감점은 두 가지: ① `add_client_search_fields`가 가드 없는 `ADD COLUMN`이고 그런 DDL을 막는 CI 검사가 없다 ② **운영 `_prisma_migrations`에 롤백 처리된 실패가 5건** — 마이그레이션이 다섯 번 깨져 사람이 수동 복구했고, 그중 하나가 42701(duplicate_column)이다. 지금 깨끗한 것과 다음에 안 깨지는 것은 별개다 |
| 쿼리 성능 | 5.0 | **6.5** | `findMany` 66개 중 `take` 근접 6개로 비율은 그대로지만, **운영 규모가 1만 행 미만**이라 실제 위험이 1차 평가보다 크게 낮다. 상한 30만 대비 30배 여유 |
| API 설계 일관성 | 5.0 | **5.0** | 변동 없음 |
| API 계층·에러 처리 | 6.0 | **6.0** | 변동 없음 |
| API 운영 (health·shutdown·rate limit) | 7.0 | **7.0** | 변동 없음 |
| 프론트 규칙 준수 | 9.0 | **9.0** | ESLint가 `window.confirm/alert/prompt`(GUARD), `axios`(GUARD-3), `firebase/firestore` 직접 import(GUARD-4)를 강제 |
| 프론트 컴포넌트 크기·책임 | 5.0 | **7.0** | 400줄+ **19개 → 14개**. 최대 624줄(`EmployeeManager.tsx`), 800줄 초과 0 |
| 프론트 상태·캐시 | 6.0 | **6.0** | `AbortController` 0건 → 2건. 미미 |
| 프론트 중복 코드 | 5.0 | **6.0** | 모달 5개 이관(PR #103). 토스트 2종 병존은 그대로 — `react-hot-toast` 59파일 vs Zustand `useToast` 19파일(인프라 3 제외 실사용 16) |
| 라우팅·코드 스플리팅 | 8.0 | **8.0** | 변동 없음 |
| 프론트 에러 처리 | 6.0 | **6.5** | W5에서 일부 표면화 |
| 타입 안전성 | 6.0 | **6.0** | 응답 zod 검증이 `client.ts` 한 파일에 머묾. 타입 이원화 그대로 |
| 접근성·다크모드 | 5.0 | **6.0** | CI에 아이콘 라벨 게이트(`scripts/check-a11y-labels.ts`) 상주 |
| 단위 테스트 | 6.5 | **7.5** | 루트 커버리지 실측 41.78/40.68/32.88/32.38(래칫 40/39/31/31), api 59.73/57.97/65.45/50.78(래칫 58/56/64/49). 래칫 간격 전부 ~2%p로 조여져 있음 |
| E2E | 3.0 | **4.5** | 인증 픽스처 도입(W6). 여전히 커버 범위 좁음 |
| CI/CD | 9.0 | **8.0** | **감점.** 게이트 자체는 완비됐으나 자동 배포 사슬이 완주 미관측(0단계), 문서 링크 게이트가 로컬에서 항상 빨강(B-3) |
| 코드 품질 도구 | 7.5 | **7.5** | tsconfig 얕음·prettier 부재 그대로 |
| 문서 | 7.0 | **5.5** | **감점.** `FUNCTIONS_REFERENCE.md`에 코드에 없는 **유령 함수 14개**. `API_FALLBACK.md`와 함께 코드 대비 35일 낙후 |
| 성능·PWA | 8.0 | **7.0** | **감점.** JS 예산 여유가 **1.7%(51.9KB)**뿐. 폰트 CDN 렌더 블로킹 1차 지적 미처리(`index.html:15`) |
| 관측성 (Sentry·로깅) | 5.5 | **7.0** | web-vitals가 실제로 수집돼 Sentry로 전송됨(`src/lib/sentry.ts:183-193` — onCLS/onFCP/onLCP/onTTFB/onINP). Sentry release 주입(W1) |
| 저장소 위생 | 9.0 | **8.5** | `.claude/worktrees/`가 `.gitignore`가 아니라 `.git/info/exclude`에만 있음 — 로컬 전용이라 다른 사람·에이전트에게 이식되지 않음 |
| 의존성 | 6.0 | **6.0** | 메이저 스큐 4건 그대로(아래 C-2). `npm audit` critical 0 · high 0 · moderate 49 |

**1차 종합 6.7 → 2차 종합 7.0.** 보안(인증·인가 6.0→8.5)과 컴포넌트 크기(5.0→7.0)가 크게 올랐다. 가장 크게 내린 것은 **문서(7.0→5.5)** — `FUNCTIONS_REFERENCE.md`의 유령 함수 14개 때문이다. 성능·PWA(8.0→7.0), CI/CD(9.0→8.0), 마이그레이션(8.0→7.0)이 뒤를 잇는다.

이번 라운드가 새로 드러낸 것의 공통점은 **"검사가 있다고 믿었지만 실제로는 그 경로를 안 보고 있었다"** 이다:

- 가드 훅은 `Bash`만 봤다 — PowerShell 도구로는 시크릿이 그대로 통과한다.
- 문서 링크 게이트는 파일 경로만 봤다 — 심볼 드리프트 14건이 그대로 남았다.
- `migration-guard`는 배포 SHA **이후**만 본다 — 그 이전의 드리프트는 구조적으로 못 본다.
- 자동 배포 사슬은 아무도 끝까지 본 적이 없다 — 4번 실행돼 4번 다 스킵이었다.
- `migrate status`는 어느 DB를 읽는지 말하지 않는다 — 개발 브랜치를 운영으로 오인하게 만들었다.

마지막 항목은 이번 감사 자체가 걸려 넘어진 것이라 4절 뒤 "이 절이 남긴 교훈"에 경위를 남겼다.

### 1-B. 신규 영역 — 성능 실측 (A축)

| # | 영역 | 점수 | 실측 근거 |
|---|---|:---:|---|
| A-1 | 번들 예산 여유 | **4.0** | `npm run build` 실측: JS 총량 **2948.1 / 3000.0 KB — 여유 51.9KB(1.7%)**. CSS 182.3/250 KB. 초기 페이로드 gzip **168.6 / 180 KB — 여유 11.4KB(6.3%)**. 총 3130.4KB. 게이트는 통과하나 다음 중형 라이브러리 하나로 터진다 |
| A-2 | 상위 청크 구성 | **5.0** | firebase-db **527.4KB**(최대) · recharts 363.3KB · react-vendor 328.4KB · xlsx 253.7KB · firebase-auth 126.8KB. 최대 청크가 **레거시 전용 Firestore SDK**인 것이 구조적 문제 — 신규 도메인은 전부 PG인데 번들 1위가 Firestore |
| A-3 | 서비스워커 캐시 안전성 | **9.0** | `src/sw.ts:52-85` — Google Fonts(CacheFirst) · Firebase Storage(SWR) · OSM 타일(SWR)만 등록. **`/api/*` 매처 없음 → 실적·이용자 응답은 캐시되지 않음 → stale 위험 없음** |
| A-4 | 통계 집계 부하 | **8.0** | `MAX_STATS_RECORDS = 300_000`(`statsGuard.ts:22`) vs 운영 실적 **1만 행 미만**(사용자 확인) → **여유 30배**. 1차가 우려한 "30만 건 JS 집계"는 현재 규모에서 발생하지 않는다. **2단계 SQL 이관은 후순위로 내린다** |
| A-5 | Cloud Run 런타임 설정 | **5.5** | `gcloud run services describe` 출력(사용자 실행): maxScale 20 · containerConcurrency 80 · cpu 1000m · memory 512Mi · timeoutSeconds 300 · startup-cpu-boost **true** · **`minScale` 주석 없음 = min-instances 0**. 트래픽이 하루 ~1,185건 중 대부분 19시 KST 단일 버스트인 프로파일에서 **버스트마다 콜드스타트를 문다** |
| A-6 | 목록 렌더 성능 | **4.0** | 가상화 라이브러리 **0건**(`react-window`·`@tanstack/react-virtual` 미설치). 이용자·실적·출석·통계 목록이 전량 DOM 렌더 |

### 1-C. 신규 영역 — 하네스 엔지니어링 (B축)

| # | 영역 | 점수 | 실측 근거 |
|---|---|:---:|---|
| B-1 | 가드 훅의 실제 강제력 | **4.5** | 훅 테스트는 **존재한다**(`src/__tests__/lib/claudeHooks.test.ts`, 18케이스). 프롬프트가 지목한 우회 4종(따옴표·환경변수 접두·여러 줄·`npx -y firebase-tools@latest deploy`)은 **전부 올바르게 차단**. 그러나 **PowerShell 도구 경로가 가드를 통째로 우회**(실측 확인, 아래 B-1 상세) + 새 우회 5종 발견 |
| B-2 | D7~D21 기계 강제율 | **4.0** | 21개 중 기계 검사가 있는 것은 **D1~D6(ESLint) · D9 일부(ESLint GUARD-3/4) · D20(CI 800줄)** 뿐. 최상위 🔴 등급인 **D10(organizationId)이 "문서만"** — 검사 0 |
| B-3 | CI 게이트의 로컬 재현성 | **5.0** | God Component 게이트는 재현 성공(801줄 프로브 → 감지). **문서 링크 게이트는 로컬에서 항상 빨강** — 위반 6건 전부 `.claude/worktrees/` 사본이고 저장소 본체 0건. CI엔 worktree가 없어 통과 → 로컬·CI 결과 불일치 |
| B-4 | 문서 드리프트 | **3.5** | `FUNCTIONS_REFERENCE.md`에 코드에 없는 함수 **14개**(joinOrganization, setCustomClaims, autoVerifyDocument, disableUser, restoreUser, onUserDelete, notifyRoleChange, sendAdminNotice, generateFeedbackDraft, regenerateFeedbackDraft, sendFeedbackReply, submitOrgApplication, submitPublicFeedback, trackFirstEmployee). CLAUDE.md 함수 목록에 `sendInactiveOrgAlimtalkScheduled` 누락. 링크 자체는 21개 전부 생존 |
| B-5 | 에이전트 작업 루프 속도 | **8.0** | 3회 실측 중앙값 — type-check **10.8초** / lint **21.0초** / vitest 루트 **40.8초** / vitest api **15.7초** / build **5.0초**. 전부 rc=0, 60초 초과 없음. 콜드 1회차는 각각 25.1 / 50.3 / 72.1 / 49.1 / 28.6초 |
| B-6 | 세션 준비 문서화 | **3.0** | `.claude/hooks/session-start.sh`는 `CLAUDE_CODE_REMOTE=true`에서만 동작하고 **루트만** 설치한다(api·functions 제외). **로컬 워크트리 준비 절차(node_modules 3곳·빌드용 .env·Playwright 브라우저)는 저장소 어디에도 문서가 없다** |
| B-7 | SSOT 구조 준수 | **9.0** | `.claude/commands/*.md` 8개 전부 정확히 5줄(사본 없음) ✓. `.claude/skills/` 4개가 agents.md §0 기재와 일치 ✓. `.agent/skills/` 24개 · `workflows/` 24개 |

---

## 2. 개선 프롬프트

### 공통 서문 (모든 프롬프트 앞에 붙인다)

```
저장소 D:\apps\실적관리프로그램. 응답·커밋·주석은 한국어.
CLAUDE.md 절대 규칙 7개와 .agent/agents.md §1 금지 목록을 지킨다.
- 관측한 것만 사실로 쓴다. 실행 결과·grep 결과·파일:라인을 붙인다.
- 버그·보안 수정은 재현 테스트를 먼저 쓰고 실패를 확인한 뒤 고친다.
- 요청한 변경만 한다. 주변 정리·리팩토링을 끼워 넣지 않는다.
- 커밋은 한국어 Conventional Commits. 항목이 독립적이면 커밋을 쪼갠다.
- 푸시·PR·배포·운영 migration은 사용자가 지시할 때만.
- .env / .env.local / DATABASE_URL 을 열거나 출력하지 않는다.
- 검증: npm run type-check / npm run lint / npx vitest run,
  cd api && npx vitest run, 규칙·Functions 변경 시 npm run test:rules
  npm run test:rules:storage, cd functions && npm test. 출력은 원문 그대로.
```

---

### 프롬프트 M-1 — 마이그레이션 실패의 재발을 막는다

**목표.** 운영은 이미 최신이다(조치 없음). 남은 것은 ① 가드 없는 DDL을 CI가 잡게 하고 ② 어느 DB를 보고 있는지 절차가 스스로 말하게 하고 ③ 개발 브랜치를 최신으로 맞추는 것이다.

**근거.** 0절 참조 — 운영 실측표(27개 전부 적용, 잠금 없음), 운영 `_prisma_migrations`의 **롤백 처리된 실패 5건**, 42701 로그 원문, `add_client_search_fields`의 가드 없는 `ADD COLUMN`.

**작업 순서.**
1. **CI 검사를 먼저 실패하게 만든다.** `scripts/check-migration-ddl.ts` — `api/prisma/migrations/**/migration.sql`에서 `ADD COLUMN`·`CREATE TABLE`·`CREATE TYPE`·`CREATE INDEX`가 `IF NOT EXISTS`(또는 `DO $$` 블록) 없이 쓰인 것을 잡는다. 현재 상태에서 `add_client_search_fields`를 검출하는 것을 먼저 확인한다.
2. **기존 27개를 예외 목록으로 동결한다.** 파일명을 명시 목록에 넣고 "적용 이력 보존을 위해 과거 마이그레이션은 수정하지 않는다"를 주석으로 남긴다. **신규 마이그레이션만 검사 대상**이 된다.
3. `.github/workflows/ci.yml`의 `api` 잡에 스텝을 추가한다.
4. **절차 문서에 DB 판별을 명시한다.** `.agent/workflows/db-seed.md`와 `.agent/workflows/cloud-run-deploy.md`에 한 문단: `api/.env`의 `DATABASE_URL`은 **개발 브랜치**(`ep-broad-sea-…`)이고 운영은 별도 엔드포인트(`ep-summer-sun-…`)다. 둘 다 Neon `ap-southeast-1`이라 호스트만으로 구별되지 않는다. 운영을 보려면 그 세션에서만 덮어쓴다:
   ```
   $env:DATABASE_URL = (gcloud secrets versions access latest --secret=DATABASE_URL --project=performance-management-e52ed)
   ... ; Remove-Item Env:\DATABASE_URL
   ```
   판별 신호는 `performance_records` 행 수다(운영 4,293 / 개발 0).
5. **개발 브랜치 정리 (사용자 실행, 저위험).** 5개가 뒤처져 있고 `baseline_drift_repair`는 전부 `IF NOT EXISTS`라 그대로 통과한다:
   ```
   cd api; npx prisma migrate deploy
   ```
6. **`migration-guard` 보강 여부를 결정 사항으로 올린다.** 지금 가드는 배포 SHA 기준 diff만 보므로 그보다 오래된 드리프트를 구조적으로 못 본다. 이번엔 운영이 깨끗해 문제가 안 됐지만 그건 운이었다. `migrate status`를 직접 조회하는 방식이 정확하나 워크플로에 DB 접근이 는다 — 트레이드오프를 적고 사용자가 고른다.

**완료 기준.** 새 CI 검사가 초록이고, 가드 없는 DDL을 담은 새 마이그레이션 파일을 만들면 빨강. 절차 문서 두 곳에 DB 판별 문단이 있다.

**하지 말 것.**
- **운영 DB에 어떤 명령도 실행하지 않는다.** 운영은 조치 대상이 아니다.
- 과거 마이그레이션 SQL을 수정하지 않는다(적용 이력 보존).
- 예외 목록에 신규 마이그레이션을 추가해 검사를 통과시키지 않는다.

---

### 프롬프트 B-1 — 가드 훅의 도구 커버리지 구멍을 막는다 ⭐

**목표.** `.claude/settings.json`의 훅 matcher가 `Bash`만 덮어 다른 셸 도구로 가드가 통째로 우회되는 것을 막는다.

**근거 (실측).** 같은 내용을 두 경로로 보낸 결과:

- Bash 도구 → `block-secrets`가 차단. 출력 원문:
  `자격증명이 포함된 Postgres 연결 문자열 평문 감지. Secret Manager/process.env로 처리하세요.`
- PowerShell 도구 → **통과**. 같은 문자열이 파일에 그대로 기록됨.

`.claude/settings.json`의 matcher는 `"Write|Edit|Bash"`(block-secrets)와 `"Bash"`(deploy-gate)뿐이다. 이 세션에 `PowerShell` 도구가 실재하며 어느 matcher에도 걸리지 않는다. **`deploy-gate`도 같은 구멍이다 — PowerShell로 `firebase deploy`를 실행하면 pre-deploy-check 게이트를 통과하지 않는다.**

추가로 `deploy-gate.mjs`의 우회 경로 5종을 실측했다(전부 "통과"):

| 입력 | 결과 |
|---|---|
| `bash -c "firebase deploy"` | 통과 ← 따옴표 스트리핑이 역효과 |
| `./node_modules/.bin/firebase deploy` | 통과 ← 경로 접두 |
| `npm exec -- firebase deploy` | 통과 |
| `D=deploy; firebase $D` | 통과 |
| `sh -c 'firebase deploy'` | 통과 |

반면 프롬프트가 의심한 4종은 전부 정상 차단됐다: `firebase deploy` · `gcloud run deploy` · `npx -y firebase-tools@latest deploy` · `FOO=1 firebase deploy` · `cd api && firebase deploy` · 여러 줄 명령.

**작업 순서.**
1. `src/__tests__/lib/claudeHooks.test.ts`에 위 5종 우회 케이스를 **실패하는 테스트로 먼저** 추가한다.
2. `deploy-gate.mjs`의 `DIRECT_DEPLOY` 정규식을 고친다 — 따옴표 스트리핑 전 원문에서도 배포 머리를 찾고, 경로 접두(`[\w./-]*`)를 허용한다. 오탐 방지 테스트(커밋 메시지 `git commit -m "... deploy ..."`)가 계속 통과해야 한다.
3. `.claude/settings.json`의 두 matcher를 `PowerShell`을 포함하도록 넓힌다.
4. 넓힌 matcher가 실제로 발동하는지 PowerShell 경로로 한 번 확인한다(프로브 파일은 스크래치패드에 만들고 지운다).

**완료 기준.** 우회 5종이 전부 차단으로 바뀌고, 기존 18케이스가 전부 통과하며, PowerShell 경로 프로브가 차단된다.

**하지 말 것.** 훅 로직을 재작성하지 않는다 — 정규식과 matcher만 고친다. 오탐 방지 테스트를 지우지 않는다.

---

### 프롬프트 B-3 — 문서 링크 게이트를 로컬에서 재현 가능하게 만든다

**목표.** 로컬에서 항상 빨간 게이트를 초록으로 되돌려, 에이전트가 "이 게이트는 원래 빨갛다"고 학습하지 않게 한다.

**근거 (실측).** `npx tsx scripts/check-doc-links.ts` → `exit=1`, 위반 6건. 저장소 본체 위반은 **0건**이고 6건 전부 `.claude/worktrees/` 안의 사본이다. 예:
```
.claude\worktrees\jolly-northcutt-b20901\docs\plans\2026-05-22-domain-expansion.md:900  →  api/src/routes/programs.ts
```
CI 러너에는 worktree가 없어 이 게이트는 CI에서 통과한다. 즉 **로컬과 CI가 다른 답을 낸다.**

**작업 순서.**
1. 게이트가 worktree 경로를 무시하도록 하는 테스트를 먼저 쓴다(또는 스크립트에 무시 목록이 반영됐는지 확인하는 최소 검증).
2. `scripts/check-doc-links.ts`의 스캔 제외 목록에 `.claude/worktrees`를 추가한다. `node_modules`·`dist`가 이미 제외돼 있으면 같은 자리에 넣는다.
3. `.claude/worktrees/`를 `.git/info/exclude`가 아니라 `.gitignore`로 옮긴다 — 지금은 이 머신에만 적용돼 다른 사람·에이전트에게 이식되지 않는다.

**완료 기준.** `npx tsx scripts/check-doc-links.ts` → `exit=0`. 일부러 깨뜨린 링크는 여전히 `exit=1`.

**하지 말 것.** 위반을 없애려고 worktree를 삭제하지 않는다.

---

### 프롬프트 B-4 — 문서 드리프트를 CI가 잡게 만든다

**목표.** `FUNCTIONS_REFERENCE.md`의 유령 함수 14개를 정리하고, 같은 드리프트가 다시 쌓이지 않도록 기계 검사를 붙인다.

**근거 (실측).** `functions/src/index.ts`의 실제 export는 14개다. 문서가 표제로 다루는 함수 중 **코드에 없는 것이 14개**:

```
joinOrganization, disableUser, restoreUser, sendAdminNotice,
regenerateFeedbackDraft, sendFeedbackReply, submitOrgApplication,
submitPublicFeedback, generateFeedbackDraft, trackFirstEmployee,
autoVerifyDocument, setCustomClaims, notifyRoleChange, onUserDelete
```

반대로 실제 export 14개는 문서에 전부 있다. 즉 **삭제된 함수가 문서에 남은 한 방향 드리프트**다. `docs/FUNCTIONS_REFERENCE.md` 마지막 커밋 2026-07-31 vs `functions/src` 2026-09-04 — **35일 낙후**. `docs/API_FALLBACK.md`도 같은 날짜다.

기존 `scripts/check-doc-links.ts`는 **파일 경로만** 검사하므로 심볼 드리프트를 구조적으로 못 잡는다.

**작업 순서.**
1. `scripts/check-function-docs.ts`를 새로 만든다 — `functions/src/index.ts`의 `export { X } from` 목록과 `docs/FUNCTIONS_REFERENCE.md`의 함수 표제를 양방향 대조해 불일치 시 exit 1.
2. 그 스크립트가 **현재 상태에서 실패하는 것을 먼저 확인**한다(14건 검출).
3. `FUNCTIONS_REFERENCE.md`에서 유령 14개를 제거한다. 이관·폐기된 것은 "PG 이관(2026-07-06)" 같은 한 줄 이력만 남긴다.
4. `CLAUDE.md` Functions 목록에 `sendInactiveOrgAlimtalkScheduled`를 추가한다.
5. `.github/workflows/ci.yml`의 `static` 잡, 문서 링크 검사 바로 뒤에 스텝을 추가한다.
6. `docs/API_FALLBACK.md`를 현재 라우트와 대조해 갱신한다.

**완료 기준.** 새 스크립트가 exit 0. 일부러 유령 함수를 하나 추가하면 exit 1. CI `static` 잡에 스텝이 보인다.

**하지 말 것.** 문서를 통째로 다시 쓰지 않는다 — 유령 항목 제거와 누락 항목 추가만.

---

### 프롬프트 B-2 — D10(organizationId)을 기계 검사로 바꾼다

**목표.** 21개 금지 항목 중 최상위 🔴 등급인 D10이 "문서만"인 상태를 끝낸다.

**근거.** `.agent/agents.md` D7~D21 각 항목의 실제 강제 지점을 대조한 결과:

| 항목 | ESLint | CI 잡 | hook | 문서만 |
|---|:---:|:---:|:---:|:---:|
| D1~D3 (confirm/alert/prompt) | ✅ `no-restricted-globals` | | | |
| D4~D6 (any·미사용·클래스) | ✅ | | | |
| D7 Tailwind 기본 색상 | | | | ⚠️ |
| D8 `dark:` 페어링 누락 | | | | ⚠️ |
| D9 컴포넌트 직접 호출 | ✅ 일부(`axios` GUARD-3, `firebase/firestore` GUARD-4) | | ✅ fetch-in-components | |
| **D10 organizationId 누락** | | | | **⚠️ 🔴** |
| D11~D16, D18, D19, D21 | | | | ⚠️ |
| D20 800줄 | | ✅ God Component | | |

ESLint 근거: `eslint.config.js:119`(no-restricted-globals), `:128`(GUARD-3 axios), `:147`(GUARD-4 firestore import). CI 근거: `.github/workflows/ci.yml:80`.

**작업 순서.**
1. `api/src/__tests__/` 에 **실패하는 테스트를 먼저** 쓴다 — `api/src` 전체를 정적 스캔해 `prisma.<model>.findMany/updateMany/deleteMany` 호출 중 `where`에 `organizationId`가 없는 것을 찾고, 알려진 예외(superAdmin 전용 라우터·마스터 데이터)를 명시 목록으로 허용한다.
2. 현재 위반 목록을 뽑는다. **위반이 0이면 그대로 게이트로 굳히고, 있으면 목록을 보고한 뒤 멈춘다**(수정은 별도 웨이브 — 격리 위반은 리뷰 없이 고칠 것이 아니다).
3. 예외 목록은 파일 상단에 사유를 한 줄씩 적는다.

**완료 기준.** 테스트가 CI api 잡에서 돈다. 일부러 `organizationId`를 뺀 쿼리를 추가하면 빨강.

**하지 말 것.** 예외 목록을 넓혀 통과시키지 않는다. 위반이 나오면 고치지 말고 보고한다.

---

### 프롬프트 B-6 — 로컬 세션 준비 절차를 문서화한다

**목표.** 새 세션·새 워크트리가 첫 명령을 치기까지 필요한 것을 한 곳에 적는다.

**근거.** `.claude/hooks/session-start.sh:6` — `CLAUDE_CODE_REMOTE != true`면 즉시 `exit 0`. 그리고 원격에서도 루트 `npm install`만 한다(api·functions 제외). `grep -rln "worktree\|워크트리" docs/ .agent/` 결과는 이 감사 프롬프트 문서 하나뿐 — **준비 절차 문서가 없다.**

실제로 필요한 것(이번 세션에서 확인): node_modules 3곳(root·api·functions) · 빌드용 `.env` 주입 · Node 22 · Playwright 브라우저.

**작업 순서.**
1. `.agent/workflows/setup.md`에 "로컬 워크트리 준비" 절을 추가한다(새 파일을 만들지 않는다 — 기존 setup 워크플로가 있다).
2. `CLAUDE.md` 명령어 표 아래 한 줄로 링크한다.
3. `session-start.sh`가 api·functions도 설치할지는 **결정 사항으로 올린다**(설치 시간 vs 편의).

**완료 기준.** 문서만 보고 빈 워크트리에서 `npm run type-check`·`cd api && npx vitest run`이 도는 데 필요한 것이 전부 적혀 있다.

---

### 프롬프트 A-1 — 번들 예산 여유 1.7%를 되찾는다

**목표.** JS 총량 여유 51.9KB(1.7%)를 늘려 게이트가 다시 의미를 갖게 한다.

**근거 (실측, `npm run build`).**
```
2948.1 KB  Total JS      ✅ 예산 이내 (2948.1 / 3000.0 KB)   ← 여유 51.9KB (1.7%)
 182.3 KB  Total CSS     ✅ 예산 이내 (182.3 / 250.0 KB)
 168.6 KB  초기 gzip     ✅ 예산 이내 (168.6 / 180.0 KB)     ← 여유 11.4KB (6.3%)
 3130.4 KB 총 번들
```
상위 5개 청크:
```
527.4 KB  firebase-db      ← 최대. 레거시 Firestore 전용
363.3 KB  recharts
328.4 KB  react-vendor
253.7 KB  xlsx
126.8 KB  firebase-auth
```
**구조적 문제**: 신규 도메인은 전부 PG인데 번들 1위가 Firestore SDK다. `docs/FIRESTORE_BOUNDARY.md`가 남긴 레거시 컬렉션(공휴일 캐시·알림·FCM 토큰·급식 운영일지·직원 사전 등록)만을 위해 527KB를 싣는다.

**작업 순서.**
1. `firebase-db` 청크를 어느 화면이 끌어오는지 특정한다 — `src/lib/firestore/` 각 모듈의 import 경로를 역추적한다.
2. Firestore를 쓰는 화면이 전부 lazy 경계 뒤에 있는지 확인한다. 초기 페이로드 5개(react-vendor·firebase-auth·index.css·index·rolldown-runtime)에 firebase-db가 **없는 것은 확인됨** — 즉 초기 로드에는 안 실린다.
3. `firebase/firestore`의 모듈러 import가 실제로 트리셰이킹되는지 본다. `getFirestore`·`collection`·`query` 단위로 쓰는지, 배럴 import가 섞였는지.
4. 개선 전후 `npm run build` 출력을 원문으로 붙인다.

**완료 기준.** 전후 청크 표와 여유 %. 개선이 불가능하면 **"불가능"과 이유**를 적고 예산 상향을 결정 사항으로 올린다(예산을 말없이 올리지 않는다).

**하지 말 것.** 예산 숫자를 먼저 올려 게이트를 통과시키지 않는다.

---

### 프롬프트 A-5 — Cloud Run 콜드스타트를 트래픽 프로파일에 맞춘다

**목표.** 버스트 트래픽에서 콜드스타트를 무는 현재 설정을 재검토한다.

**근거 (사용자 실행 `gcloud run services describe`).**

| 항목 | 현재 값 |
|---|---|
| maxScale | 20 |
| **minScale** | **주석 없음 = 0** |
| containerConcurrency | 80 |
| cpu | 1000m |
| memory | 512Mi |
| timeoutSeconds | 300 |
| startup-cpu-boost | true |

트래픽 프로파일: 하루 ~1,185건, 대부분 **19시 KST 단일 버스트**.

min-instances 0이면 버스트가 시작될 때마다 컨테이너 기동 + Prisma 클라이언트 초기화 + Neon 연결 수립을 처음부터 한다. `startup-cpu-boost: true`는 그 비용을 줄이지만 없애지 못한다.

**작업 순서.**
1. 콜드스타트 실측 수단을 먼저 만든다 — `/health/ready` 응답 시간을 콜드·웜 각각 측정하는 방법을 적는다. **측정 명령은 적기만 하고 사용자가 실행한다**(운영 접근 금지).
2. 실측 없이 설정을 바꾸지 않는다. 측정 결과를 받은 뒤 min-instances 1의 비용 대비 효과를 표로 낸다.
3. `deploy-api.yml`의 `gcloud run deploy`에는 현재 `--min-instances`가 없다 — 설정을 바꾸기로 하면 **워크플로에 명시**해 콘솔 수동 변경이 다음 배포에 덮이지 않게 한다.

**완료 기준.** 콜드/웜 응답시간 실측 표, 비용 추정, 결정 사항.

**하지 말 것.** `gcloud run deploy`·`gcloud run services update`를 직접 실행하지 않는다.

---

### 프롬프트 C-2 — 의존성 메이저 스큐 4건의 업그레이드 비용을 코드로 찍는다

> **완료 (W7)** — 결과는 [2026-09-05-dependency-skew.md](2026-09-05-dependency-skew.md).
> 요약: 암시적 m:n **0건**이라 Prisma 대표 breaking 은 해당 없음. zod 는 접점이 **1곳**뿐
> (`errorHandler.ts:34`의 `.flatten()`). Sentry 는 v9 에서 제거된 `Handlers` 미사용이라 표면이 좁다.
> firebase-admin 13→14 는 **보류** — `firebase-functions@6` 의 peer 가 `^13` 까지만 받는다(방치가 아니라 제약).

**목표.** 업그레이드를 하는 것이 아니라, 각각이 무엇을 깨뜨리는지 코드에서 특정해 별도 프롬프트로 만든다.

**근거 (실측).**

| 패키지 | root | api | functions |
|---|---|---|---|
| zod | ^4.5.4 | **^3.24.0** | — |
| @prisma/client · prisma | — | **^5.22.0** | — |
| @sentry/node | — | **^8.45.0** | **^10.70.0** |
| @sentry/react | ^10.72.0 | — | — |
| firebase-admin | ^14.3.0 | ^14.2.0 | **^13.0.0** |
| typescript | ^6.0.3 | ^6.0.3 | ^6.0.3 (일치 ✓) |

`npm run audit` 결과 (root·functions·api 셋 다 스캔 — `scripts/security-audit.ts:223-224`):
```
프론트엔드   Moderate 7
Cloud Functions  Moderate 16
Cloud Run API    Moderate 26
⚠️  Moderate 취약점 49개 — 백로그로 관리 (게이트 통과)
```
critical 0 · high 0.

**작업 순서 (읽기 전용, 업그레이드 금지).**
1. **Prisma 5→6/7**: `api/prisma/schema.prisma`에서 암시적 m:n 관계를 찾는다. `$extends` 사용처(`api/src/lib/pii.ts`가 Prisma 확장으로 PII를 투명 처리한다)가 6/7에서 바뀌는 부분을 특정한다.
2. **zod 3→4 (api)**: `api/src` 에서 `.errors` · `.format()` · `ZodError` 형태에 의존하는 에러 핸들러를 찾는다. 4는 이슈 형태가 다르다.
3. **@sentry/node 8→10 (api)**: `api/src/lib/sentry.ts`의 초기화·`captureException` 호출부가 10 API와 맞는지.
4. **firebase-admin 13→14 (functions)**: api·root가 이미 14다. functions만 13인 이유가 코드에 있는지.
5. 각각에 대해 **"깨지는 파일:라인 목록 + 예상 작업량"**을 낸다. 업그레이드는 하지 않는다.

**완료 기준.** 4건 각각의 breaking 지점 표. 각 건이 독립 프롬프트가 될 만큼 구체적일 것.

**하지 말 것.** `npm install`로 버전을 올리지 않는다. package.json을 수정하지 않는다.

---

### 프롬프트 C-1 — CSP를 조인다

**목표.** `script-src`의 `'unsafe-inline'`과 누락된 지시자를 정리한다.

**근거.** `firebase.json:33` 현재 CSP:
- `script-src 'self' 'unsafe-inline' https://*.firebaseio.com ... https://js.tosspayments.com` ← **`'unsafe-inline'` 허용**
- `'unsafe-eval'` **없음** ✓
- `base-uri` **없음** ← `<base>` 주입 가능
- `form-action` **없음**
- `frame-ancestors` **없음** (`X-Frame-Options: DENY`가 커버하나 CSP L2 권장)
- `object-src` 없음 → `default-src 'self'` 상속 ✓
- `img-src`에 `https://unpkg.com` — 이미지 소스로 unpkg가 필요한지 확인 대상
- Kakao 도메인은 `connect-src`에 없음 ✓ (알림톡은 Functions 서버사이드)

다른 헤더는 양호: HSTS `max-age=63072000; includeSubDomains; preload`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, COOP `same-origin-allow-popups`.

**작업 순서.**
1. `base-uri 'self'` · `form-action 'self'` · `frame-ancestors 'none'`을 먼저 추가한다 — 기능 영향이 없는 순수 강화다.
2. `img-src`의 `https://unpkg.com`이 실제로 쓰이는지 grep으로 확인하고, 안 쓰이면 뺀다.
3. `script-src 'unsafe-inline'` 제거는 **별도 작업**으로 남긴다 — Vite 빌드 산출물과 Firebase SDK가 인라인 스크립트를 쓰는지 먼저 확인해야 하고, nonce/hash 도입은 Hosting 정적 서빙에서 비용이 크다. 확인 결과를 결정 사항으로 올린다.
4. 배포 전 프리뷰 채널에서 콘솔 CSP 위반이 없는지 본다.

**완료 기준.** 추가된 지시자 3개, 브라우저 콘솔 CSP violation 0건.

**하지 말 것.** `'unsafe-inline'`을 확인 없이 빼서 앱을 깨뜨리지 않는다.

---

### 프롬프트 C-5 — `preRegistered` 규칙 테스트를 채운다

**목표.** 규칙은 있는데 테스트가 없는 유일한 컬렉션을 덮는다.

**근거 (실측).** `firestore.rules`가 정의한 컬렉션 11개 중 테스트 커버리지:
```
✓ customHolidays  ✓ feedbacks   ✓ mealServiceLogs  ✓ notifications
✓ orgApplications ✓ organizations ✓ stats  ✓ system  ✓ users  ✓ databases
✗ preRegistered  ← 테스트 없음
```
`preRegistered`는 직원 사전 등록 — 가입 전 사용자의 개인정보가 들어간다.

**작업 순서.**
1. `firestore.rules`의 `match /preRegistered` 블록을 읽고 의도된 권한을 정리한다.
2. `firestore-tests/rules.test.ts`에 케이스를 추가한다 — 타 기관 읽기 거부, 미인증 읽기 거부, 자기 기관 관리자 읽기 허용, 클라이언트 직접 쓰기 거부.
3. `npm run test:rules` 출력을 원문으로 붙인다.

**완료 기준.** `preRegistered` 케이스가 통과하고, 규칙을 일부러 느슨하게 바꾸면 빨강.

---

### 프롬프트 C-6 — 고위험 행위 감사 로그 (최소 범위)

**목표.** "누가 언제 무엇을" 이 남지 않는 고위험 행위에 최소 감사 로그를 넣는다.

**근거.** `api/prisma/schema.prisma`에 감사 로그 모델이 **없다**(`grep "model (Audit|.*Log)"` → 0건).

**⚠️ 이 프롬프트는 마이그레이션을 추가한다. 0단계 5항(W12 `migrate resolve` 실행 여부)의 답을 받기 전에는 실행하지 않는다.**

**작업 순서.**
1. 대상 5개 이벤트를 확정한다: 실적 일괄 삭제 · 이용자 PII 내보내기 · 사용자 권한 변경 · 기관 승인/거절 · 이용자 일괄 등록.
2. `AuditLog` 모델 1개를 additive로 추가한다(`organizationId`, `actorUserId`, `action`, `targetType`, `targetId`, `metadata Json?`, `createdAt`). **`organizationId` 인덱스 필수**(절대 규칙 1).
3. 서비스 계층에서 기록한다. 라우트에 흩지 않는다.
4. 마이그레이션은 additive이므로 CLAUDE.md 절대 규칙 2에 따라 `migrate_only` → `deploy_only` 순서. **실행은 사용자 지시 후.**

**완료 기준.** 5개 이벤트 각각에 기록 테스트. `organizationId` 격리 테스트.

**하지 말 것.** 이벤트를 5개 넘게 늘리지 않는다. 운영 migration을 직접 실행하지 않는다.

---

### 프롬프트 D-1 — 800줄 게이트를 700줄로 조인다

**목표.** 여유가 커진 래칫을 실측에 맞춰 당긴다.

**근거 (실측).** 400줄 이상 `.tsx` **14개**(1차 19개). 상위:
```
624  src/components/admin/EmployeeManager.tsx
572  src/components/admin/RecordDetailPanel.tsx
563  src/components/admin/statistics/GraphStatsTab.tsx
532  src/components/icons/index.tsx
504  src/components/admin/RecordEntryPage.tsx
```
800줄 초과는 0건. **700줄로 조여도 지금 즉시 전부 통과한다.** 600줄로 조이면 `EmployeeManager.tsx`(624줄) 하나만 걸린다.

**작업 순서.**
1. `.github/workflows/ci.yml:80`의 God Component 게이트 임계를 800 → **700**으로 바꾼다.
2. 게이트 주석에 근거를 남긴다("실측 2026-09-05 최대 624줄").
3. `.agent/agents.md` D20 문구를 700줄로 맞춘다.
4. 로컬에서 게이트를 재현한다(701줄 프로브 → 감지, 삭제).

**완료 기준.** 게이트 임계 700, 현재 코드 통과, 701줄 프로브가 빨강.

**하지 말 것.** 600줄로 한 번에 가지 않는다 — `EmployeeManager` 분해가 선행돼야 하고 그건 별도 작업이다.

---

### 프롬프트 D-2 — 1차가 "남긴 것" 처리 결정

> **완료 (W9)** — 재집계 결과 **추천 두 개가 뒤집혔다.** 아래 원안 뒤에 실측을 붙였다.
>
> | 항목 | 원래 추천 | 재집계 후 |
> |---|---|---|
> | 검색 디바운스 2곳 | 그대로 둔다 | **유지** — 계약이 실제로 다르다 |
> | 라벨 2곳 | 디자인 작업으로 분리 | **유지** |
> | 미이관 모달 | 다시 센다 | **16개 확정** (14파일 · 오버레이 16). PR #103 수치가 정확했고 그 뒤 변동 없음 |
> | W12 후속 pg_dump 대조 | 대조 스크립트 준비 | **스크립트를 만들지 않았다** — `prisma migrate diff` 가 이미 한다. 절차를 `cloud-run-deploy.md §6` 에 적었다 |
> | 토스트 2종 | 통합하지 않는다 | **뒤집힘 → 통합 대상이다.** 아래 참조 |
>
> **토스트 — 추천을 철회한다.** "액션 버튼이 필요한 알림 전용"이라는 CLAUDE.md 의 근거로 유지를 추천했으나,
> 실측하니 **16곳 중 액션을 쓰는 것은 `useRetry.ts:104` 하나뿐**이다. 나머지 15곳은 그냥 이관되지 않은
> 레거시다. 즉 두 토스트의 경계는 용도가 아니라 **이관 시점**이었다. CLAUDE.md 의 그 문장을 사실에 맞게 고쳤다.
> 15곳 이관은 별도 작업으로 남긴다(`useRetry` 만 `toast.custom` 이 필요하다 — 현재 `toast.custom` 사용 0건).
>
> **모달 16개 — 이관 프롬프트의 근거.** `common/Modal.tsx` 만 제대로 된 dialog 시맨틱을 갖는다
> (`role="dialog"`·`aria-modal` 3건, Escape 처리 9건). 나머지 13개 파일은 **`role="dialog"` 도 Esc 처리도 없다** —
> 접근성 문제이지 단순 중복이 아니다. `AdminLayout`·`SuperAdminLayout` 의 `fixed inset-0` 는 모바일 사이드바
> 배경이라 모달이 아니다(집계에서 제외).

**결정이 필요한 항목이라 구현 전에 사용자 확인을 받는다.**

1. **검색 디바운스 잔여 2곳** — `EnrollmentPanels.tsx:90`(`setTimeout(..., 200)`, 페이지네이션+등록자 필터), `RecordCreatePanel.tsx:100`(이용자·단체 동시 검색). 1차는 "계약이 달라" 남겼다.
   - 추천: **그대로 둔다.** 공용 훅에 옵션을 넣으면 훅이 두 계약을 모두 아는 형태가 되어 오히려 나빠진다. 1차 판단이 옳았다.
2. **IndividualForm·EmployeeManager 라벨** — 1차는 "라벨 신설은 접근성 수정이 아니라 디자인 변경"이라 남겼다.
   - 추천: **`/plan-design-review` 스킬 경유 디자인 작업으로 분리한다.** 접근성 웨이브에 섞지 않는다.
3. **미이관 모달 16개** (PR #103 본문) — 현재 남은 수를 다시 세고 이관 프롬프트를 만든다.
4. **W12 후속** — 운영 `pg_dump --schema-only`와 `20260903120000_baseline_drift_repair`가 만드는 정의를 대조하는 스크립트를 준비한다. **덤프는 사용자가 제공한다.**
5. **토스트 2종 병존** — `react-hot-toast` 59파일 vs Zustand `useToast` 19파일(인프라 3 제외 실사용 16). CLAUDE.md는 "액션 버튼이 필요한 알림 전용"으로 용도를 나눠 뒀다.
   - 추천: **통합하지 않는다.** 용도 분리가 문서화돼 있고 실사용 16개가 그 용도에 맞는지만 확인한다.

---

## 3. 실행 순서

리스크 0·효과 최대(관측·측정·문서)를 앞에, 정책 변경·마이그레이션을 뒤에 둔다.

| 웨이브 | 내용 | 배포 | 비고 |
|---|---|---|---|
| **W0** | `api/` 무해 커밋 1개로 Deploy API 자동 경로 완주 관측 | 배포 필요 | **api/ 를 건드리는 모든 웨이브의 선행 조건.** 운영 마이그레이션이 최신이라 지금 바로 가능 |
| **M** | 프롬프트 M-1 (마이그레이션 DDL 가드 + DB 판별 문서) | CI 전용 | 운영 조치 없음. 개발 브랜치 `migrate deploy`만 사용자 실행 |
| **W1** | 프롬프트 B-1 (가드 도구 커버리지) · B-3 (문서 링크 게이트) | CI 전용 | 하네스. 코드 PR과 섞지 않는다 |
| **W2** | 프롬프트 B-4 (문서 드리프트 + CI 검사) | CI 전용 | 하네스 |
| **W3** | 프롬프트 D-1 (700줄 래칫) · B-6 (세션 준비 문서) | CI 전용 | 하네스 |
| **W4** | 프롬프트 B-2 (D10 기계 검사) | CI 전용 | **위반이 나오면 보고 후 정지** |
| **W5** | 프롬프트 C-1 (CSP) · C-5 (preRegistered 규칙 테스트) | 배포 필요 | Hosting 헤더 + Rules |
| **W6** | 프롬프트 A-1 (번들) | 배포 필요 | 전후 실측 필수 |
| **W7** | 프롬프트 C-2 (의존성 스큐 조사) | 없음 | 읽기 전용 산출물 |
| **W8** | 프롬프트 A-5 (Cloud Run 콜드스타트) | 배포 없음 | ✅ 실측 완료 — **설정 변경 없음**(min-instances 0 유지). 4절 참조 |
| **W9** | 프롬프트 D-2 (남긴 것 결정 반영) | 상황별 | 사용자 결정 선행 |
| **W10** | 프롬프트 C-6 (감사 로그) | **migration 수동** | **M 웨이브 선행** — 새 마이그레이션이 DDL 가드 검사를 통과해야 한다 |

**하네스 웨이브(W1~W4)를 앞에 둔 이유** — 게이트를 바꾼 PR이 초록인 것을 본 뒤에 그 게이트에 의존하는 내용 PR을 낸다. 1차의 교훈을 순서로 옮긴 것이다.

---

## 4. 마스터 실행 프롬프트

```
docs/plans/2026-09-05-round2-audit-scorecard.md 3절 순서로 웨이브를 실행한다.
2절의 해당 프롬프트를 그대로 따르고, 공통 서문을 앞에 붙인다.

웨이브마다:
- 새 브랜치. 커밋은 한국어 Conventional Commits. 항목이 독립적이면 쪼갠다.
- 끝나면 아래 형식으로 보고하고 멈춘다. 사용자 확인 전에 다음 웨이브로 가지 않는다.
- 하네스 변경(CLAUDE.md·hooks·CI 게이트)은 코드 변경과 같은 PR에 섞지 않는다.

전부 끝나면 이 문서 4절에 진행 표를 채우고, CLAUDE.md 에 바뀐 사실
(새 명령·새 게이트·새 규칙)만 반영한다. 점수·서술은 고치지 않는다.
```

### 웨이브 보고 형식 (1차 승계)

- 변경 파일과 커밋 목록
- 신규/수정 테스트와 통과 결과 **원문**
- 프롬프트의 "완료 기준"이 요구한 표·수치 (성능은 전후 실측)
- 결정 사항 — 각 항목에 추천안을 함께
- 다음 웨이브 착수 전 확인이 필요한 것

### 하지 말 것 (1차 승계)

- 웨이브를 건너뛰거나 합치지 않는다.
- 실측 없이 성능 수치를 적지 않는다. 측정 불가면 "측정 불가"와 그 이유.
- 운영 DB 마이그레이션 실행, `firebase deploy`, `gcloud run deploy`, master 직접 푸시 — 전부 금지. W0 관측 커밋도 PR 경유.
- `.env` / `.env.local` / `DATABASE_URL` 열기·출력 금지. Secret Manager 값 조회 금지.
- 1차 감사 문서(2026-09-03)의 점수·서술을 고치지 않는다.

### 진행 상황 (2026-09-05 — 웨이브 11개 전부 완료)

| 웨이브 | 상태 | PR | 남긴 것 |
|---|---|---|---|
| **W0** 배포 사슬 완주 관측 | ✅ | [#106](https://github.com/dreamworker0/performance-management/pull/106) | 리비전 `00049-bbm`. 자동 경로 첫 완주를 실제로 봤다 |
| **M** 마이그레이션 DDL 가드 | ✅ | [#107](https://github.com/dreamworker0/performance-management/pull/107) | 운영은 이미 최신이라 조치 없음. 개발 브랜치만 `migrate deploy` |
| **W1** 가드 커버리지·링크 게이트 | ✅ | [#108](https://github.com/dreamworker0/performance-management/pull/108) | 훅 테스트 18 → 40건 |
| **W2** 문서 드리프트 | ✅ | [#109](https://github.com/dreamworker0/performance-management/pull/109) | 유령 함수 14개 제거 |
| **W3** 래칫·준비 문서 | ✅ | [#110](https://github.com/dreamworker0/performance-management/pull/110) | 800 → 700줄. 600은 `EmployeeManager` 분해 후 |
| **W4** D10 격리 검사 | ✅ | [#111](https://github.com/dreamworker0/performance-management/pull/111) | 위반 0건. 37건 후보를 전수 조사해 전부 정당함을 확인 |
| **W5** CSP·규칙 테스트 | ✅ | [#112](https://github.com/dreamworker0/performance-management/pull/112) | `'unsafe-inline'` 은 유지 — 결정 사항 |
| **W6** 번들 | ✅ | [#113](https://github.com/dreamworker0/performance-management/pull/113) | **총량 축소 불가 확인.** 예산 상향은 결정 사항 |
| **W7** 의존성 스큐 조사 | ✅ | [#114](https://github.com/dreamworker0/performance-management/pull/114) | [dependency-skew.md](2026-09-05-dependency-skew.md) |
| **W8** Cloud Run 콜드스타트 | ✅ 실측·결정 | — | **min-instances 0 유지.** 설정 변경 없음 — 아래 참조 |
| **W9** 잔여 재집계 | ✅ | [#115](https://github.com/dreamworker0/performance-management/pull/115) | 추천 2개가 뒤집혔다 |
| **W10** 감사 로그 | ✅ | [#116](https://github.com/dreamworker0/performance-management/pull/116) | **운영 반영 완료** — 리비전 `00051-wv6` |

#### 이 라운드가 CI에 남긴 게이트 5개

전부 **"일부러 위반하면 빨강"을 실제로 확인**했다. 통과만 보고 넘긴 것은 없다.

| 게이트 | 위치 | 재현 확인 |
|---|---|---|
| 마이그레이션 DDL 멱등성 | `scripts/check-migration-ddl.ts` | 가드 없는 새 파일 → 3건 검출 |
| Functions 문서 동기화 | `scripts/check-function-docs.ts` | 유령 함수 1개 추가 → 검출 |
| 훅 배선 계약 | `src/__tests__/lib/claudeHooks.test.ts` | matcher 에서 도구 빠지면 실패 |
| D10 조직 격리 | `api/src/__tests__/orgIsolation.test.ts` | `clients.ts:28` 로 지목 |
| 감사 로그 PII 유출 | `api/src/__tests__/auditLog.test.ts` | `metadata` 에 `phone` → 파일 지목 |

그 밖에 God Component 래칫이 800 → **700줄**로 조여졌다.

#### W8 콜드스타트 실측 — min-instances 0 유지

| 상태 | 값 | 출처 |
|---|---|---|
| 웜 (연속 요청) | **426 ms** (중앙값, 385~448) | 클라이언트 측정 5회, 07:32 |
| 웜 (4분 유휴 후) | 606 ms | 07:36 — **콜드 아님**, 아래 참조 |
| **부팅 직후 첫 요청** | **1,361 ms** | Cloud Run 로그 `durationMs`, 07:23:12 |

`/health/ready` 는 DB·Auth 를 실제로 ping 하므로(`api/src/lib/health.ts:61,69`) 위 값에는 서울(Cloud Run) ↔ 싱가포르(Neon `ap-southeast-1`) 왕복이 들어 있다. 사용자가 첫 요청에서 겪는 것과 같은 성질이다.

**결정: `min-instances 0` 을 유지한다.** 콜드-웜 차이가 약 **0.9초**다. 트래픽이 하루 ~1,185건에 대부분 19시 KST 단일 버스트이므로, 이 0.9초를 겪는 것은 **버스트의 첫 사용자 한 명**이고 그 뒤로는 426ms 다. `startup-cpu-boost: true` 가 이미 켜져 있어 이 정도로 끝난다. 월 $10~15 를 아끼는 대가로 하루 한 번 한 사람이 0.9초를 더 기다리는 거래이므로 바꿀 이유가 약하다.

바꾸기로 한다면 **`deploy-api.yml` 의 `gcloud run deploy` 에 `--min-instances` 를 명시**한다. 콘솔에서 손으로 바꾸면 다음 배포에 덮인다.

##### ⚠️ 측정이 한 번 빗나갔다 — 방법을 남긴다

"콜드"로 잰 606ms 는 **콜드가 아니었다.** Cloud Run 로그를 보니 웜 측정(07:32)과 4분밖에 차이가 없었고, 그 사이 컨테이너 기동 로그가 없다. Cloud Run 은 유휴 인스턴스를 15분 안팎 유지한다.

로그로 확인하지 않았으면 "콜드스타트 180ms, 문제없음"으로 결론 낼 뻔했다. **숫자가 나왔다고 재려던 것을 잰 것은 아니다.**

다음에 다시 잰다면 **20분 이상** 유휴 후에 재고, 진짜 콜드였는지 기동 로그로 검증한다:

```
gcloud logging read 'resource.type="cloud_run_revision" AND resource.labels.service_name="performance-management-api" AND jsonPayload.message:"서버 시작"' --project=performance-management-e52ed --limit=3 --format="value(timestamp)" --freshness=30m
```

방금 시각의 항목이 나오면 진짜 콜드다. 안 나오면 인스턴스가 살아 있었던 것이다.

위 1,361ms 는 배포 직후 부팅이라 순수 콜드스타트와 완전히 같지는 않다(이미지 pull 이 끝난 상태). **근사치임을 밝혀 둔다** — 그래도 컨테이너 기동·Prisma 초기화·Neon 연결을 모두 포함하므로 판단 근거로 충분하다.

#### 🔴 실행 대기 — 결정이 아니라 해야 할 일

둘 다 콘솔·시크릿 작업이라 에이전트가 못 한다.

##### 1. 운영 DB 자격증명 회전

 이 라운드의 진단 과정에서 `gcloud secrets versions access latest --secret=DATABASE_URL` 출력이 터미널에 평문으로 찍혔다. 되돌릴 수 없으므로 회전한다.

1. Neon 콘솔 → `neondb_owner` **Reset password** → 새 연결 문자열을 바로 복사(옛 것은 이 시점에 죽는다)
2. `gcloud secrets versions add DATABASE_URL --project=performance-management-e52ed --data-file=-` (붙여넣고 Ctrl+Z, Enter — 히스토리에 안 남는다)
3. `gh secret set DATABASE_URL` — **GitHub 시크릿도 따로 있다.** `deploy-api.yml` 의 `migrate_only` 와 `pg-backup.yml`(주간 덤프)이 이걸 쓴다
4. `gh workflow run deploy-api.yml -f operation=deploy_only` — **시크릿 참조가 `latest` 여도 떠 있는 인스턴스는 옛 값을 계속 쓴다.** 새 리비전이 떠야 교체된다
5. `gh workflow run pg-backup.yml` 로 백업 경로도 확인

`deploy_only` 는 끝에 `/health/ready` 를 검증하고 그것이 DB 를 ping 하므로, **새 자격증명이 틀리면 배포가 스스로 실패한다.** 이 회전의 안전망이다.

> ⚠️ 같은 화면에서 `PII_ENCRYPTION_KEY` 는 건드리지 않는다 — 분실하면 이용자 연락처·주소 암호문을 영영 못 푼다.

##### 2. `DISCORD_WEBHOOK_URL` 저장소 시크릿 설정

```bash
gh secret set DISCORD_WEBHOOK_URL
```

**지금 알림 코드가 두 곳에서 조용히 건너뛰고 있다.** `gh secret list` 에 이 이름이 없다(2026-09-05 확인).

| 워크플로 | 실패하면 | 지금 |
|---|---|---|
| `nightly.yml` | E2E·Lighthouse 회귀 | GitHub 예약 실패 메일만 간다 |
| `pg-backup.yml` | **주간 PostgreSQL 백업 실패** | **아무 데도 안 간다** — 예약 실패 메일은 가지만 Discord 알림 단계가 `exit 0` 으로 빠진다 |

두 워크플로 다 `[ -z "$DISCORD_WEBHOOK_URL" ] && { echo "미설정 — 알림 생략"; exit 0; }` 로 **fail-open** 이다. 알림이 없다고 워크플로가 실패하지는 않으니, 설정 전까지는 "알림 코드가 있다"와 "알림이 온다"가 다르다.

E2E 를 매 커밋에서 야간으로 옮긴 대가가 "회귀를 최대 하루 늦게 발견한다"인데, 그 전제는 **실패를 누군가 안다**는 것이다. 메일이 그 역할을 하고 있으나 Discord 가 붙어야 이 라운드가 의도한 모양이 된다.

#### 결정 1·2 — 처리 완료 (2026-09-05)

| # | 항목 | 결정 | 반영 |
|---|---|---|---|
| 1 | **번들 JS 총량 예산** | **3000 → 3400KB 상향** | [scripts/check-bundle-size.ts](../../scripts/check-bundle-size.ts) `BUDGETS.js` |
| 2 | **`commitlint subject-case`** | **끈다** (`[0]`) | [commitlint.config.js](../../commitlint.config.js) |

**1 의 근거는 "여유가 좁다"가 아니라 "좁혀도 할 수 있는 게 없다"이다.** W6 에서 총량 축소를 실제로 시도해 **불가**로 끝났다 — 1위 청크가 레거시 전용 Firestore SDK(527KB)이고 그건 Firestore 경계를 걷어내야 사라진다. 개발자가 대응할 수 없는 게이트는 무시되거나 매번 숫자만 올리게 된다. 대신 **초기 페이로드(180KB, 여유 6.3%)는 그대로 조여 뒀다** — 체감 회귀를 잡는 건 이쪽이다. 총량은 폭주 감지용, 초기 페이로드는 UX 감시용으로 역할을 갈랐다.

**2 는 이 라운드에서 네 번 막혔다** — `Cloud Run …`, `God Component …`, `CSP …`, `W8 …`. 넷 다 고쳐야 할 제목이 아니라 그렇게 부르는 게 정확한 이름이었고, 매번 낱말 순서를 비틀어 통과시켰다. 규칙 자체가 **영어 문장을 전제로 만들어졌다** — 한국어 제목의 문장 형태는 애초에 검사하지 못하고, 첫 낱말이 영문·숫자일 때만 우연히 걸린다. 커밋 품질을 올린 적은 없고 제목을 부정확하게 만든 적만 있다. 나머지 `config-conventional` 규칙(`type-enum`·`subject-empty`·`header-max-length`)은 그대로다 — 절대 규칙 4 의 강제는 그쪽이 한다.

#### 덤으로 나온 하네스 개선 — 문서 변경에서 E2E 를 거른다 (2026-09-05)

감사 항목에 없던 것인데, **"개선할 때마다 CI 를 돌려야 하나"는 질문에서 나왔다.** 확인해 보니 두 가지가 드러났다.

**하나 — PR 은 강제가 아니었다.** `master` 에 브랜치 보호가 **아예 걸려 있지 않다**. private + 무료 플랜이라 기능 자체를 못 쓴다.

```
gh api .../branches/master/protection
→ 403 "Upgrade to GitHub Pro or make this repository public"
```

이 라운드가 PR 14개였던 건 감사 프롬프트가 웨이브마다 브랜치를 요구했기 때문이지 저장소가 요구해서가 아니다. 다만 **CI 자체는 못 뺀다** — `deploy.yml` 이 `workflow_run` 으로 CI 성공을 기다리므로, master 직행이어도 CI 는 돈다. 줄어드는 건 CI 가 아니라 PR 왕복이다.

**둘 — 문서만 바꾼 PR 도 전체 7분을 다 돌았다.** CI 에 `paths` 필터가 하나도 없었다. #118 은 `.md` 한 파일인데:

```
브라우저 (E2E·Lighthouse)   391s   ← 문서 커밋에
프론트엔드 (단위·빌드·번들)   154s
정적 검사 / API             94s / 94s
```

이 라운드만 해도 문서 전용 PR 이 대여섯 건이라 E2E 만 30분 넘게 헛돌았다.

**고친 방식** ([#120](https://github.com/dreamworker0/performance-management/pull/120), `6cb12df`) — `changes` 잡이 `docs-only` 를 내고 **브라우저 잡만** 그걸 본다. 판별은 **허용 목록**(`.md` · `docs/` · `LICENSE`)이고 **fail-open** 이다. 기준 커밋을 못 찾거나 애매하면 검증을 돈다 — 건너뛰는 쪽으로 실수하면 회귀가 조용히 새어 나간다. 이 라운드가 내내 다룬 실패 유형("검사가 도는 줄 알았는데 안 돌고 있었다")을 새로 만들지 않으려는 것이다.

**워크플로 통째로 `paths-ignore` 를 걸지 않았다.** 그러면 master push 에서 **CI run 자체가 생성되지 않아** `deploy.yml` 이 트리거되지 않는다 — 배포가 조용히 사라진다. 잡 단위 스킵은 실패가 아니라서 conclusion 이 `success` 로 남고 사슬이 그대로다.

**관측** — 판별식을 과거 커밋 넷(문서 2 · 코드 2)에 걸어 전부 정확히 갈렸고, fail-open 여섯 경로(`before` 없음 / `0000…` / 없는 커밋 / 변경 없음 / 문서 전용 / PR 코드 포함)도 셸로 직접 돌렸다. #120 의 실제 CI 로그가 코드 경로를 확인해 줬다:

```
── 변경 파일 ──
.github/workflows/ci.yml
→ 문서 밖 변경이 섞였다. 브라우저 검증을 돈다      (브라우저 잡 6m34s 실행)
```

건너뛰는 경로는 **이 문서를 고치는 커밋 자체가 증거**다 — 문서 전용이므로 브라우저 잡이 스킵돼야 한다.

#### 결정 5 — 처리 완료 (2026-09-05)

토스트·모달 둘 다 옮겼다. 원래 "별도 라운드"로 미뤄 뒀던 것인데, W9 재집계에서 **둘 다 근거가 바뀌어** 있었다.

**토스트 단일화** (`6009d75`) — 16개 파일 92곳을 `react-hot-toast` 로 옮기고 자체 Zustand 구현(`useToast`·`useToastStore`·`ToastProvider`) 3개 파일을 삭제했다. 번들 2948.1 → 2945.6 KB.

> **접근성 하나는 개선하려다 접었고 그 사실을 남긴다.** 삭제된 `ToastProvider` 는 live region 을 항상 띄워 뒀지만 `react-hot-toast` 는 토스트마다 만든다(실측: 토스트 전 0개 → 후 1개). 옮기려 했으나 ①자체 region 을 더하면 같은 문장을 두 번 읽고 ②`toastOptions.ariaProps` 로는 못 끈다 — 라이브러리 병합이 `{...옵션, ...옵션[종류], ...토스트}` 라 토스트 자신의 값이 항상 이긴다 ③`aria-hidden` 우회는 재시도 버튼이 포커스 가능해서 더 나쁜 위반이 된다. 이관 전 59개 파일이 이미 이 동작이라 **나빠진 것은 없으나 더 좋게 만들 기회를 못 잡았다.** 근거를 `AppToaster` 주석과 테스트에 못 박았다.

**모달 접근성** (`c0338fc`) — 13개 파일 16개 오버레이에 `role="dialog"`·`aria-modal`·Escape·포커스 트랩·포커스 복원·배경 스크롤 잠금을 넣었다. `Modal` 안에만 있던 동작을 [useDialog](../../src/hooks/useDialog.ts) 훅으로 빼내고 `Modal` 자신도 그 위에 다시 얹었다.

**마크업은 그대로 뒀다** — 13개는 배경 색·z-index·애니메이션이 제각각이라 프리미티브로 갈아끼우면 눈에 보이는 디자인이 바뀐다. 요청은 접근성이지 디자인 통일이 아니다.

두 작업 모두 **재발 방지 계약 테스트**를 심고 일부러 위반시켜 빨강을 확인했다. 모달 쪽 두 번째 단언은 처음에 `toContain('useDialog')` 라 `useDialogXX` 도 통과시켰다 — 검증하지 않았으면 그대로 새어 나갔을 것이다.

#### 배포에도 문서 필터 (2026-09-05)

CI 만 걸러 두고 배포는 그대로 두었더니, 문서 한 줄 고친 커밋도 Hosting·Functions·Rules 를 매번 다 배포했다(회당 6~7분, 하루 68분).

`deploy.yml` 에 판정 잡을 붙였다. **기준 커밋을 무엇으로 잡느냐가 이 변경의 전부다.**

`HEAD^` 는 쓰지 않는다 — 여러 커밋을 한 번에 push 하면 마지막 하나만 본다. 앞 커밋이 코드였는데 마지막이 문서면 "문서 전용"으로 오판해 **고친 것이 운영에 안 나간 채 초록으로 끝난다.** `deploy-api.yml` 의 `migration-guard` 가 이미 같은 함정을 겪고 기준을 옮겨 놨기에, 그 원칙을 그대로 따랐다 — **실제로 배포된 것**을 기준으로 삼는다. 여기서는 마지막으로 성공한 `deploy.yml` run 의 커밋이다.

건너뛴 커밋이 기준이 되어도 안전하다: **문서 전용일 때만 건너뛰므로** 그 사이 구간에 코드 변경이 있을 수 없다. 배포가 **실패**했을 때는 그 run 이 성공 목록에 없어 기준이 앞에 머물고, 못 나간 코드가 다음 판정 범위에 그대로 들어온다.

**관측** — 판정 여덟 경로를 실제 커밋 이력에 걸어 확인했다(문서 1개 / 문서 연속 / 코드+문서 누적 / 변경 없음 / 기준 없음 / 없는 커밋 / 조상 아님 / 수동 배포). 계약 테스트는 세 방향(`actions: read` 누락 · 기준을 `HEAD^` 로 변경 · 게이트 제거)으로 일부러 위반시켜 빨강을 확인했다.

운영 로그로 코드 경로도 확인했다:

```
마지막 배포 성공 커밋: 7df04106…
→ 문서 밖 변경이 섞였습니다. 배포합니다.      (changes success · deploy success)
```

`deploy-api.yml` 은 손대지 않았다 — 이미 `api_changed` 로 걸러지고 가드 잡 1분만 돈다.

##### 하루 사용량이 어디까지 내려왔나

| | 변경 1건당 |
|---|---|
| 아침 (PR + 머지, E2E 매 커밋) | 약 **49분** |
| master 직행 + E2E 야간 | 약 20분 |
| **+ 문서 커밋 배포 스킵** | 코드 **약 20분** · 문서 **약 4분** |

야간 E2E 6분이 하루 한 번 고정으로 붙는다.

#### 결정 3·4 — 현상 유지로 확정 (2026-09-05)

**코드 변경 없음.** 둘 다 "그대로 둔다"가 결론이라, 확정의 내용은 *아무것도 하지 않는 것*이다. 다만 다음에 이 자리를 다시 열 사람이 "왜 안 고쳤나"를 되짚지 않도록 근거를 남긴다.

| # | 항목 | 확정 | 근거 | 다시 볼 조건 |
|---|---|---|---|---|
| 3 | **`session-start.sh` 설치 범위** | 원격 세션에서 루트만 설치 — 유지 | 원격 세션이 `api/` 를 건드리는 비율이 낮다. 필요하면 `npm --prefix api install` 한 줄이고, W3 에서 문서가 생겨 막혀서 헤맬 일은 없어졌다 | 원격 세션에서 `api/` 작업이 흔해지면 |
| 4 | **`script-src 'unsafe-inline'`** | 허용 유지 | `index.html:28` 의 FOUC 방지 인라인이 실제로 쓴다. 외부 파일로 빼면 그 자체가 깜빡임을 만들어 목적이 사라진다 | 빌드 시 해시를 **자동 계산**하는 수단이 생기면 |

**4 를 해시(`'sha256-…'`)로 없애는 길이 있는데도 택하지 않은 이유**를 분명히 해 둔다. 자동 계산 없이 손으로 해시를 박으면 **새 드리프트 원천**이 된다 — 인라인을 고칠 때마다 해시가 어긋나고, 그 결과가 콘솔 오류가 아니라 *조용한 테마 깜빡임*이다. 이 라운드가 내내 다룬 실패 유형(검사가 아무도 보지 않는 채로 무너지는 것)을 CSP 에 새로 심는 셈이다. 지금의 `unsafe-inline` 은 알려진 채로 남는 위험이고, 해시는 **모르는 채로 깨지는** 위험이다.

**이로써 결정 다섯이 전부 닫혔다.**

#### 운영 반영 — 완료 (2026-09-05)

W10 감사 로그가 운영에 적용됐다. additive 라 `migrate_only` → `deploy_only` 순서를 지켰다(절대 규칙 2).

```
migrate_only  33952220938  success
  Applying migration `20260905120000_add_audit_log`
  All migrations have been successfully applied.

deploy_only   33952236359  success
  revision [performance-management-api-00051-wv6] ... serving 100 percent of traffic
  /health/ready → true   (status=="ready" && checks.auth=="ok" — DB ping 포함)
```

두 run 을 연달아 던져도 `concurrency: group: deploy-api` 가 직렬화한다 — 두 번째는 첫 번째가 끝날 때까지 pending 으로 대기했다.

#### 배포 사슬의 세 동작을 전부 관측했다

이 라운드의 0단계가 요구한 것은 "자동 배포가 완주하는가"였는데, 결과적으로 세 가지를 다 보게 됐다.

| 동작 | 언제 | 결과 |
|---|---|---|
| 자동 경로 **완주** | W0 머지 | `deploy-api` success, 리비전 `00049-bbm` |
| 자동 경로가 **멈춰야 할 때 멈춤** | W10 머지 | `migration-guard` failure — 새 마이그레이션 감지, `deploy-api` skipped |
| **수동 순서** 완주 | 운영 적용 | `migrate_only` → `deploy_only` 각각 success |

가운데 것이 빨간불이지만 고장이 아니라 안전장치가 일한 것이다. 셋을 다 보기 전에는 사슬을 안다고 할 수 없었다.

---

## 부록 — 이번 라운드에서 하지 않은 것

정직하게 남긴다. 아래는 **측정하지 않았으므로 점수를 매기지 않았다.**

| 항목 | 이유 |
|---|---|
| Prisma 쿼리 로그 기반 N+1 분석 (`DEBUG=prisma:query`) | 로컬 시드 DB를 세우지 않았다. `.agent/workflows/db-seed.md` 절차 선행 필요 |
| 인덱스 `EXPLAIN` 검증 | 같은 이유 |
| Functions 배치 함수 실제 소요·메모리 | 운영 로그 접근이 필요하다. `gcloud functions logs read` 명령을 사용자가 실행해야 한다 |
| web-vitals 실제 수치 | 수집·전송은 코드로 확인(`src/lib/sentry.ts:183-193`)했으나 Sentry 대시보드 값은 보지 못했다 |
| `/cso` 스킬 전체 수행 | 이번 라운드는 표면 대조까지만 했다. 별도 웨이브로 분리 권장 |
| 롤백 실제 수행 이력 | 저장소에 기록이 없다. 사용자 확인 필요 |
| pg-backup 덤프의 복원 검증 | 덤프 아티팩트에 PII 암호문이 들어가 보존 정책 결정이 선행돼야 한다 |
| CI 게이트 전수 재현 | God Component·문서 링크 2개만 로컬 재현했다. 나머지(a11y·번들·커버리지·규칙·audit)는 현재 상태 통과만 확인 |
