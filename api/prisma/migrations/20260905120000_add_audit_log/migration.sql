-- 고위험 행위 감사 로그 (additive).
--
-- 배경 (2026-09-05 2차 감사): 실적 일괄 삭제·이용자 PII 내보내기·권한 변경 같은
-- 되돌리기 어렵거나 개인정보가 밖으로 나가는 행위가 "누가 언제"로 남지 않았다.
-- 사고가 나도 경위를 재구성할 수 없다.
--
-- 멱등하게 쓴다 — scripts/check-migration-ddl.ts 가 강제한다.
-- CREATE TYPE 은 IF NOT EXISTS 문법이 없어 DO 블록으로 감싼다.
-- (운영 _prisma_migrations 에 42701 duplicate_column 을 포함한 롤백 실패가 5건 있다)
--
-- 배포 순서: additive → migrate_only 먼저, 이후 deploy_only. (CLAUDE.md 절대 규칙 2)

DO $$ BEGIN
  CREATE TYPE "AuditAction" AS ENUM (
    'PERFORMANCE_BULK_DELETE',
    'CLIENT_PII_EXPORT',
    'USER_ROLE_CHANGE',
    'ORGANIZATION_DECISION',
    'CLIENT_BULK_CREATE'
  );
EXCEPTION WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS "audit_logs" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT,
    "action" "AuditAction" NOT NULL,
    "actorUid" VARCHAR(128) NOT NULL,
    "actorName" VARCHAR(50),
    "actorEmail" VARCHAR(255),
    "targetType" VARCHAR(50),
    "targetId" TEXT,
    "targetCount" INTEGER,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- 조회는 "이 기관에서 최근에 무슨 일이 있었나"가 기본이다.
-- 단독 (organizationId)는 이 복합의 접두라 따로 두지 않는다.
CREATE INDEX IF NOT EXISTS "audit_logs_organizationId_createdAt_idx"
  ON "audit_logs" ("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "audit_logs_action_createdAt_idx"
  ON "audit_logs" ("action", "createdAt");
CREATE INDEX IF NOT EXISTS "audit_logs_actorUid_idx"
  ON "audit_logs" ("actorUid");

-- 기관 삭제 시 감사 기록까지 사라지면 안 되므로 ON DELETE SET NULL 이다
-- (Prisma 기본값과 같다 — 선택적 관계).
DO $$ BEGIN
  ALTER TABLE "audit_logs"
    ADD CONSTRAINT "audit_logs_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organizations"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;
