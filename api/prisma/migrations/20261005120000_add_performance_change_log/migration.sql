-- 실적 변경 이력 (additive).
--
-- 배경 (2026-10-05): 실적을 고치거나 지워도 "누가 언제"가 남지 않았다.
-- PerformanceRecord 에는 createdById·deletedAt 뿐이라 수정자·삭제자를 알 수 없다.
-- 감사 로그(audit_logs)는 고위험 행위만 좁게 담으므로 테이블을 따로 둔다.
--
-- 멱등하게 쓴다 — scripts/check-migration-ddl.ts 가 강제한다.
-- CREATE TYPE·ADD CONSTRAINT 는 IF NOT EXISTS 문법이 없어 DO 블록으로 감싼다.
--
-- 배포 순서: additive → migrate_only 먼저, 이후 deploy_only. (CLAUDE.md 절대 규칙 2)

DO $$ BEGIN
  CREATE TYPE "PerformanceChangeAction" AS ENUM ('CREATE', 'UPDATE', 'DELETE');
EXCEPTION WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS "performance_change_logs" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "action" "PerformanceChangeAction" NOT NULL,
    "source" VARCHAR(30) NOT NULL,
    "actorUid" VARCHAR(128) NOT NULL,
    "recordId" TEXT,
    "recordCount" INTEGER NOT NULL DEFAULT 1,
    "recordType" "RecordType",
    "categoryId" TEXT,
    "recordDate" DATE,
    "clientId" TEXT,
    "partnerId" TEXT,
    "participantUserId" TEXT,
    "changes" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "performance_change_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "performance_change_logs_organizationId_createdAt_idx"
  ON "performance_change_logs" ("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "performance_change_logs_organizationId_recordId_idx"
  ON "performance_change_logs" ("organizationId", "recordId");

-- 기관 행이 지워지면 그 기관의 실적 이력도 함께 사라진다. (현재 기관 파기는 purgedAt 표시라
-- 행이 남는다 — 이력의 정리는 보관 기간 3년 파기가 담당한다.)
DO $$ BEGIN
  ALTER TABLE "performance_change_logs"
    ADD CONSTRAINT "performance_change_logs_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organizations"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;
