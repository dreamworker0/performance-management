-- ── 이용자 상태 변경 이력 (M1) ─────────────────────────────────────
-- 종결·재활성화를 시계열로 누적 기록한다. 기존 Client.closedByUserId 등 마지막-actor 컬럼은
-- 이력 테이블이 대체하므로 데이터를 옮긴 뒤 drop 한다.

-- 1) Enum
CREATE TYPE "ClientStatusAction" AS ENUM ('close', 'reactivate');

-- 2) Table
CREATE TABLE "client_status_changes" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "action" "ClientStatusAction" NOT NULL,
    "reason" VARCHAR(200),
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "client_status_changes_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "client_status_changes_clientId_createdAt_idx"
  ON "client_status_changes"("clientId", "createdAt");
CREATE INDEX "client_status_changes_organizationId_createdAt_idx"
  ON "client_status_changes"("organizationId", "createdAt");

-- 3) FKs
ALTER TABLE "client_status_changes"
  ADD CONSTRAINT "client_status_changes_clientId_fkey"
  FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "client_status_changes"
  ADD CONSTRAINT "client_status_changes_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "client_status_changes"
  ADD CONSTRAINT "client_status_changes_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 4) Backfill — 기존 closedAt/closureReason/closedByUserId 행을 이력으로 옮긴다.
--    pgcrypto.gen_random_uuid()로 PK 생성. cuid 형식은 아니지만 String 컬럼이라 무관.
INSERT INTO "client_status_changes" ("id", "clientId", "organizationId", "action", "reason", "userId", "createdAt")
SELECT
  'cmig_' || replace(gen_random_uuid()::text, '-', ''),
  c."id",
  c."organizationId",
  'close'::"ClientStatusAction",
  c."closureReason",
  c."closedByUserId",
  c."closedAt"
FROM "clients" c
WHERE c."closedAt" IS NOT NULL;

INSERT INTO "client_status_changes" ("id", "clientId", "organizationId", "action", "reason", "userId", "createdAt")
SELECT
  'cmig_' || replace(gen_random_uuid()::text, '-', ''),
  c."id",
  c."organizationId",
  'reactivate'::"ClientStatusAction",
  NULL,
  c."reactivatedByUserId",
  c."reactivatedAt"
FROM "clients" c
WHERE c."reactivatedAt" IS NOT NULL;

-- 5) 기존 actor FK·컬럼 제거
ALTER TABLE "clients" DROP CONSTRAINT IF EXISTS "clients_closedByUserId_fkey";
ALTER TABLE "clients" DROP CONSTRAINT IF EXISTS "clients_reactivatedByUserId_fkey";

ALTER TABLE "clients" DROP COLUMN IF EXISTS "closedByUserId";
ALTER TABLE "clients" DROP COLUMN IF EXISTS "reactivatedAt";
ALTER TABLE "clients" DROP COLUMN IF EXISTS "reactivatedByUserId";
