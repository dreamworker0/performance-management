-- 기관 신청·승인 워크플로 필드 추가 — Firestore organizations 워크플로의 PG 이관 (비파괴)
-- 기존 행은 전부 가입 가능한 기관이었으므로 status 기본값 approved.

CREATE TYPE "OrgStatus" AS ENUM ('pending', 'approved', 'rejected', 'deleted');

ALTER TABLE "organizations"
  ADD COLUMN "status" "OrgStatus" NOT NULL DEFAULT 'approved',
  ADD COLUMN "inviteCode" VARCHAR(20),
  ADD COLUMN "applicantUid" TEXT,
  ADD COLUMN "applicantEmail" VARCHAR(255),
  ADD COLUMN "applicantName" VARCHAR(50),
  ADD COLUMN "applicantPhone" VARCHAR(20),
  ADD COLUMN "message" VARCHAR(1000),
  ADD COLUMN "representativeName" VARCHAR(50),
  ADD COLUMN "adminEmail" VARCHAR(255),
  ADD COLUMN "approvalLine" JSONB,
  ADD COLUMN "hideApprovalLine" BOOLEAN,
  ADD COLUMN "requireReservationApproval" BOOLEAN,
  ADD COLUMN "uniqueNumber" VARCHAR(20),
  ADD COLUMN "uniqueNumberImageUrl" VARCHAR(500),
  ADD COLUMN "aiVerified" BOOLEAN,
  ADD COLUMN "aiVerifyDetail" JSONB,
  ADD COLUMN "rejectReason" VARCHAR(1000),
  ADD COLUMN "approvedAt" TIMESTAMP(3),
  ADD COLUMN "rejectedAt" TIMESTAMP(3),
  ADD COLUMN "deletedAt" TIMESTAMP(3),
  ADD COLUMN "purgedAt" TIMESTAMP(3),
  ADD COLUMN "firstEmployeeRegisteredAt" TIMESTAMP(3),
  ADD COLUMN "timeToFirstEmployeeDays" INTEGER,
  ADD COLUMN "lat" DOUBLE PRECISION,
  ADD COLUMN "lng" DOUBLE PRECISION;

CREATE UNIQUE INDEX "organizations_inviteCode_key" ON "organizations"("inviteCode");
