-- CreateEnum
CREATE TYPE "RecordType" AS ENUM ('INDIVIDUAL', 'ATTENDANCE', 'AGGREGATE', 'PARTNER', 'STAFF');

-- CreateTable
CREATE TABLE "performance_records" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "session" INTEGER NOT NULL DEFAULT 1,
    "recordType" "RecordType" NOT NULL,
    "clientId" TEXT,
    "participantUserId" TEXT,
    "partnerId" TEXT,
    "headCount" INTEGER,
    "freeMaleCount" INTEGER,
    "freeFemaleCount" INTEGER,
    "paidMaleCount" INTEGER,
    "paidFemaleCount" INTEGER,
    "extraValues" JSONB,
    "isPaid" BOOLEAN,
    "note" VARCHAR(500),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "performance_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "program_enrollments" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "defaultIsPaid" BOOLEAN,
    "note" VARCHAR(200),
    "registeredById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "program_enrollments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "performance_records_organizationId_categoryId_date_idx" ON "performance_records"("organizationId", "categoryId", "date");

-- CreateIndex
CREATE INDEX "performance_records_organizationId_date_idx" ON "performance_records"("organizationId", "date");

-- CreateIndex
CREATE INDEX "performance_records_clientId_idx" ON "performance_records"("clientId");

-- CreateIndex
CREATE INDEX "performance_records_partnerId_idx" ON "performance_records"("partnerId");

-- CreateIndex
CREATE INDEX "performance_records_participantUserId_idx" ON "performance_records"("participantUserId");

-- CreateIndex
CREATE INDEX "performance_records_createdById_idx" ON "performance_records"("createdById");

-- CreateIndex
CREATE INDEX "program_enrollments_categoryId_idx" ON "program_enrollments"("categoryId");

-- CreateIndex
CREATE INDEX "program_enrollments_clientId_idx" ON "program_enrollments"("clientId");

-- CreateIndex
CREATE INDEX "program_enrollments_organizationId_idx" ON "program_enrollments"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "program_enrollments_categoryId_clientId_key" ON "program_enrollments"("categoryId", "clientId");

-- AddForeignKey
ALTER TABLE "performance_records" ADD CONSTRAINT "performance_records_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_records" ADD CONSTRAINT "performance_records_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_records" ADD CONSTRAINT "performance_records_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_records" ADD CONSTRAINT "performance_records_participantUserId_fkey" FOREIGN KEY ("participantUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_records" ADD CONSTRAINT "performance_records_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "partner_organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_records" ADD CONSTRAINT "performance_records_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "program_enrollments" ADD CONSTRAINT "program_enrollments_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "program_enrollments" ADD CONSTRAINT "program_enrollments_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "program_enrollments" ADD CONSTRAINT "program_enrollments_registeredById_fkey" FOREIGN KEY ("registeredById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ────────────────────────────────────────────────────────────────
-- M2 수동 SQL: 부분 UNIQUE 인덱스 + CHECK 제약 (플랜 의사결정)
-- ────────────────────────────────────────────────────────────────

-- INDIVIDUAL/ATTENDANCE: 같은 (이용자, 사업, 날짜, 회차)에 중복 금지
CREATE UNIQUE INDEX "perf_individual_unique"
  ON "performance_records" ("clientId", "categoryId", "date", "session")
  WHERE "recordType" IN ('INDIVIDUAL', 'ATTENDANCE');

-- PARTNER: 같은 (단체, 사업, 날짜, 회차)에 중복 금지
CREATE UNIQUE INDEX "perf_partner_unique"
  ON "performance_records" ("partnerId", "categoryId", "date", "session")
  WHERE "recordType" = 'PARTNER';

-- STAFF: 같은 (참여직원, 사업, 날짜, 회차)에 중복 금지
CREATE UNIQUE INDEX "perf_staff_unique"
  ON "performance_records" ("participantUserId", "categoryId", "date", "session")
  WHERE "recordType" = 'STAFF';

-- AGGREGATE는 UNIQUE 없음: (사업, 날짜)당 자유 행 수. 행 자체가 "그날 진행 회수".

-- 유형별 필수 필드 검증
ALTER TABLE "performance_records" ADD CONSTRAINT "perf_type_fields_check" CHECK (
  ("recordType" IN ('INDIVIDUAL', 'ATTENDANCE') AND "clientId" IS NOT NULL AND "participantUserId" IS NULL AND "partnerId" IS NULL) OR
  ("recordType" = 'AGGREGATE' AND "clientId" IS NULL AND "participantUserId" IS NULL AND "partnerId" IS NULL) OR
  ("recordType" = 'PARTNER' AND "partnerId" IS NOT NULL AND "headCount" IS NOT NULL AND "clientId" IS NULL AND "participantUserId" IS NULL) OR
  ("recordType" = 'STAFF' AND "participantUserId" IS NOT NULL AND "clientId" IS NULL AND "partnerId" IS NULL)
);
