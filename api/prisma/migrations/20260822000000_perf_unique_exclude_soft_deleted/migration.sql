-- 실적 중복 방지 부분 UNIQUE 인덱스에서 soft delete된 행을 제외한다.
--
-- 배경: 부분 UNIQUE 인덱스 3개(M2, 20260523051522)는 recordType만 조건으로 걸려 있었고,
-- soft delete(deletedAt)는 그보다 나중(20260703120000)에 추가되면서 인덱스를 함께 손보지 않았다.
-- 그 결과 삭제된 행이 여전히 유일성을 점유해, 실적을 지우고 같은 (이용자·사업·날짜·회차)로
-- 다시 입력하면 P2002 → 409 "이미 등록되어 있습니다"로 막혔다. 화면에는 중복될 행이
-- 보이지 않으므로 사용자는 원인을 알 수 없다. 실수 정정이라는 가장 흔한 작업이 불가능했다.
--
-- 비파괴 변경(인덱스 재정의)이지만 소요 시간이 있으므로 CONCURRENTLY 없이 잠금 재생성한다.
-- 실적 테이블 규모(수십만 행 이하)에서 수 초 내 완료된다.
-- 배포 순서: additive → migrate_only 먼저, 이후 deploy_only. (CLAUDE.md 절대 규칙 2)

DROP INDEX IF EXISTS "perf_individual_unique";
DROP INDEX IF EXISTS "perf_partner_unique";
DROP INDEX IF EXISTS "perf_staff_unique";

-- INDIVIDUAL/ATTENDANCE: 같은 (이용자, 사업, 날짜, 회차)에 중복 금지 — 활성 행만
CREATE UNIQUE INDEX "perf_individual_unique"
  ON "performance_records" ("clientId", "categoryId", "date", "session")
  WHERE "recordType" IN ('INDIVIDUAL', 'ATTENDANCE') AND "deletedAt" IS NULL;

-- PARTNER: 같은 (단체, 사업, 날짜, 회차)에 중복 금지 — 활성 행만
CREATE UNIQUE INDEX "perf_partner_unique"
  ON "performance_records" ("partnerId", "categoryId", "date", "session")
  WHERE "recordType" = 'PARTNER' AND "deletedAt" IS NULL;

-- STAFF: 같은 (참여직원, 사업, 날짜, 회차)에 중복 금지 — 활성 행만
CREATE UNIQUE INDEX "perf_staff_unique"
  ON "performance_records" ("participantUserId", "categoryId", "date", "session")
  WHERE "recordType" = 'STAFF' AND "deletedAt" IS NULL;
