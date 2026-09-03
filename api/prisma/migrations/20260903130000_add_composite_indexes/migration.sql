-- 복합 인덱스 추가 + 중복 인덱스 제거 (additive).
--
-- 배경 (2026-09-03 전수 감사, 쿼리 성능 5.0/10)
--   상시로 걸리는 필터 조합에 인덱스가 없어 순차 스캔으로 떨어지는 경로가 있었고,
--   반대로 @@unique가 이미 만드는 선행 인덱스를 @@index로 또 선언한 곳이 6개 있었다.
--   중복 인덱스는 조회를 빠르게 하지 않고 쓰기마다 갱신 비용만 더한다.
--
-- 순서 주의
--   이 마이그레이션은 20260903120000_baseline_drift_repair 뒤에 와야 한다.
--   users.status가 거기서 만들어지기 때문이다. 감사 문서는 20260903000000을
--   제안했지만 그러면 빈 DB에서 users.status가 없는 시점에 실행된다.
--
-- CONCURRENTLY를 쓰지 못하는 이유
--   Prisma 마이그레이션은 한 트랜잭션 안에서 실행되고, CREATE INDEX CONCURRENTLY는
--   트랜잭션 블록 안에서 쓸 수 없다. 대상 테이블 규모(수십만 행 이하)에서 잠금
--   재생성이 수 초 내에 끝나므로 그대로 간다. 규모가 커지면 이 마이그레이션을
--   쪼개 psql에서 CONCURRENTLY로 직접 만들고 여기서는 resolve만 하는 방식으로 바꾼다.
--   (20260822000000_perf_unique_exclude_soft_deleted와 같은 판단)
--
-- 배포 순서: additive → migrate_only 먼저, 이후 deploy_only. (CLAUDE.md 절대 규칙 2)

-- ── 1) 누락 복합 인덱스 ─────────────────────────────────────────

-- 통계·목록이 recordType으로 상시 거른다
-- (statisticsPerformanceService, performanceRecordService).
CREATE INDEX IF NOT EXISTS "performance_records_organizationId_recordType_date_idx"
  ON "performance_records" ("organizationId", "recordType", "date");

-- 이용자별 통계(statisticsClientService)가 org+client로 좁힌 뒤 기간을 훑는다.
-- 지금까지 clientId 단일 인덱스뿐이라 기관 전체의 그 이용자 행을 다 읽고 걸렀다.
CREATE INDEX IF NOT EXISTS "performance_records_organizationId_clientId_date_idx"
  ON "performance_records" ("organizationId", "clientId", "date");

-- routes/users.ts의 직원 목록이 status='active'를 상시 필터.
CREATE INDEX IF NOT EXISTS "users_organizationId_status_idx"
  ON "users" ("organizationId", "status");

-- 의견 목록은 status로 거르고 createdAt desc로 정렬한다(routes/feedbacks.ts).
CREATE INDEX IF NOT EXISTS "feedbacks_organizationId_status_createdAt_idx"
  ON "feedbacks" ("organizationId", "status", "createdAt");

-- 담당 사업 스코프(middleware/auth.ts scopeCategoriesForRole)는 String[]을
-- { has: uid }로 검사한다. 배열 포함 검사는 B-tree로 탈 수 없어 GIN이 필요하다.
-- 이 인덱스가 없으면 기관의 모든 사업 행을 읽어 배열을 하나씩 뒤진다.
CREATE INDEX IF NOT EXISTS "categories_assignedUserIds_idx"
  ON "categories" USING GIN ("assignedUserIds" array_ops);
CREATE INDEX IF NOT EXISTS "categories_instructorUserIds_idx"
  ON "categories" USING GIN ("instructorUserIds" array_ops);
CREATE INDEX IF NOT EXISTS "categories_assignedTeamIds_idx"
  ON "categories" USING GIN ("assignedTeamIds" array_ops);

-- ── 2) 중복 인덱스 제거 ─────────────────────────────────────────
-- 아래는 모두 같은 테이블의 UNIQUE 제약(또는 더 넓은 복합 인덱스)이 이미 만드는
-- 선행 컬럼 인덱스와 겹친다. PostgreSQL은 복합 인덱스의 선행 접두로 조회할 수 있으므로
-- 단독 인덱스가 따로 있을 이유가 없다.

-- @@unique([organizationId, fiscalYear]) 가 덮는다
DROP INDEX IF EXISTS "category_year_policies_organizationId_idx";
-- @@unique([organizationId, name]) 가 덮는다
DROP INDEX IF EXISTS "teams_organizationId_idx";
DROP INDEX IF EXISTS "admin_districts_organizationId_idx";
DROP INDEX IF EXISTS "income_brackets_organizationId_idx";
DROP INDEX IF EXISTS "partner_types_organizationId_idx";
-- @@unique([organizationId, fiscalYear, path]) 와
-- @@index([organizationId, fiscalYear, isLeaf]) 가 둘 다 덮는다
DROP INDEX IF EXISTS "categories_organizationId_fiscalYear_idx";
-- 위에서 만든 (organizationId, status) 복합이 덮는다
DROP INDEX IF EXISTS "users_organizationId_idx";
-- 위에서 만든 (organizationId, status, createdAt) 복합이 덮는다
DROP INDEX IF EXISTS "feedbacks_organizationId_idx";
