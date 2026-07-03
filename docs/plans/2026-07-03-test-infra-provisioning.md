# 테스트 인프라 프로비저닝 체크리스트 (P3d·P5·P4 잠금 해제)

작성일: 2026-07-03
목적: E2E 핵심 여정(P3d)·soft delete(P5)·매니저 훅 전환(P4) 검증을 막고 있는 **테스트 전용 DB** 를 갖춘다. 이 하나가 세 작업을 모두 열어준다.

> **배경**: 현재 로컬 `api/.env`의 `DATABASE_URL`이 운영 Neon DB를 가리킨다. 그래서 인증 후 E2E나 soft-delete 통합 테스트를 켜면 운영 데이터가 오염된다. 코드 준비는 끝났고(아래 "이미 준비된 것"), **Neon 테스트 브랜치 생성만 남았다.**

---

## 1. 사용자가 해야 할 것 (프로비저닝 — Neon 계정 접근 필요)

Claude는 Neon 계정 자격이 없어 이 단계를 대신 못 한다.

1. **Neon 테스트 브랜치 생성**
   - Neon 콘솔 → 프로젝트(ap-southeast-1) → Branches → `e2e` 브랜치 생성(운영 브랜치에서 분기).
   - 생성된 브랜치의 connection string 복사(운영과 다른 호스트/DB).
2. **GitHub Secret 등록** (CI에서 통합·E2E 테스트가 쓸 값)
   - `TEST_DATABASE_URL` = 위 `e2e` 브랜치 connection string
   - (필요 시) `TEST_PII_ENCRYPTION_KEY` = 테스트용 32바이트 키(운영 키 재사용 금지)
   - 등록: `gh secret set TEST_DATABASE_URL` (또는 리포지토리 Settings → Secrets).
3. **로컬 실행용** (E2E를 로컬에서 돌릴 때만)
   - `api/.env.test` 생성 → `DATABASE_URL=<e2e 브랜치>`, `PII_ENCRYPTION_KEY=<테스트키>`, `SEED_ADMIN_UID=<에뮬레이터 admin UID>`
   - `.gitignore`에 `api/.env.test` 포함 확인(시크릿 커밋 금지).

완료되면 Claude에게 "테스트 브랜치 준비됨"이라고 알리면 아래 2·3을 이어서 진행한다.

---

## 2. 이미 준비된 것 (Claude, 2026-07-03)

- **시드 스크립트** [api/src/lib/seed.ts](../../api/src/lib/seed.ts) — `npm run db:seed`로 실행. 승인 기관 1 + admin 1 + leaf 사업 1 + 이용자 2 + 등록 명단을 멱등 upsert. 운영 URL 감지 시 중단 가드 포함. `SEED_ADMIN_UID`를 Auth 에뮬레이터 admin UID와 일치시켜야 로그인 후 API가 이 기관에 매핑됨.
  - (이전엔 `db:seed`가 존재하지 않는 파일을 가리키는 끊긴 스크립트였음 — 이번에 실제 파일 작성.)

---

## 3. 브랜치 생성 후 Claude가 할 것 (turnkey)

### P3d — E2E 핵심 여정 활성화
1. Playwright `globalSetup` 추가: Auth 에뮬레이터(9099) 기동 확인 + admin 계정 생성(UID 고정) + `db:seed` 실행 + 로그인 `storageState` 저장.
2. `playwright.config.js`에 `VITE_USE_EMULATOR=true` 프로필 + 웹서버 기동 배선.
3. [e2e/core-workflows.spec.ts](../../e2e/core-workflows.spec.ts)의 `test.fixme` 4건(개별 실적 입력·출석부·통계 일치·엑셀)을 `test`로 전환·구현.
4. CI `ci.yml`에 `TEST_DATABASE_URL` 주입 + 이 스펙 실행 스텝(시크릿 있을 때만 조건 실행).

### P5 — soft delete (P3d 인프라 위에서 검증)
1. `deletedAt DateTime?`를 Client·Category·PerformanceRecord에 추가(마이그레이션 = nullable 컬럼, 비파괴).
2. **읽기 누출 차단**: `findUnique`(비고유 where 불가) 사용처 ~8곳을 `findFirst`로 전환 + `deletedAt: null` 필터. groupBy/count/aggregate(통계·platformStats)에도 필터.
3. 삭제 연산(`deleteClient`·`deleteCategoryNode`·`deletePerformanceRecords`)을 `deletedAt` 세팅으로 전환. 삭제 가드(실적 있으면 409) 정책 재확정.
4. **통합 테스트(실 테스트 DB)로 "삭제 후 어떤 조회/통계/내보내기에도 안 나옴" 검증** — 목킹 단위 테스트로는 못 잡는 누출을 여기서 잠근다.
5. recordType별 CHECK 제약: 적용 전 운영 데이터 위반 여부 점검 → 별도 마이그레이션.
6. 프로덕션 적용: **pg_dump 백업 → `prisma migrate deploy` → Cloud Run 배포** (승인 게이트).

**설계 결정 — 추천 기본값 (2026-07-03, 사용자 "추천대로 진행" 승인):**
- (a) **실적/상담 기록이 있는 이용자도 소프트 삭제 허용**한다. soft delete는 데이터 유실이 없으므로 기존 409 하드가드는 불필요. 단 이용자를 소프트 삭제해도 **그의 과거 실적 레코드는 보존**한다(감사·과거 통계 목적). 삭제된 이용자는 활성 목록·신규 출석부에서만 사라진다. (과거 통계 집계에 삭제 이용자의 실적을 포함할지는 통계별로 재확인.)
- (b) **복구 UI는 v1 범위 밖.** 데이터는 DB에 안전하므로, 우선은 admin 전용 복구 엔드포인트만 두고(또는 DB 수동), 화면 복구 버튼은 후속. 

### P4 — 매니저 훅 React Query 전환
- 이용자 관리 화면을 E2E로 검증할 수 있게 되면 `useClientManager`부터 전환(런타임 회귀를 P3d E2E가 잡아줌).

---

## 4. 왜 이 순서인가
- soft delete(P5)의 유일한 실패 모드는 "삭제된 레코드가 어딘가에 다시 노출"인데, 이건 **실 DB 통합 테스트로만** 확인된다(현재 API 테스트는 Prisma를 목킹해 필터 누락을 못 잡음).
- 그 통합 테스트에 필요한 테스트 DB = E2E(P3d)에 필요한 테스트 DB = 동일.
- 따라서 테스트 브랜치 1개가 P3d·P5·P4 검증을 모두 잠금 해제한다.
