-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('superAdmin', 'admin', 'teamLeader', 'employee', 'instructor');

-- CreateEnum
CREATE TYPE "ClientStatus" AS ENUM ('active', 'closed');

-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('male', 'female', 'other');

-- CreateEnum
CREATE TYPE "ProgramCategory" AS ENUM ('EDUCATION', 'LEISURE', 'REHABILITATION', 'COUNSELING_GROUP', 'OTHER');

-- CreateEnum
CREATE TYPE "CounselingType" AS ENUM ('INDIVIDUAL', 'FAMILY', 'GROUP', 'CRISIS');

-- CreateEnum
CREATE TYPE "CounselingMethod" AS ENUM ('FACE_TO_FACE', 'PHONE', 'ONLINE', 'VISIT');

-- CreateEnum
CREATE TYPE "MealType" AS ENUM ('DINING_HALL', 'HOME_DELIVERY', 'EMERGENCY');

-- CreateEnum
CREATE TYPE "VisitServiceType" AS ENUM ('HOME_CARE', 'HOME_VISIT', 'EMERGENCY_VISIT', 'WELFARE_VISIT');

-- CreateTable
CREATE TABLE "organizations" (
    "id" TEXT NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "address" VARCHAR(200),
    "phone" VARCHAR(20),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "organizations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "name" VARCHAR(50) NOT NULL,
    "role" "UserRole" NOT NULL,
    "organizationId" TEXT,
    "theme" VARCHAR(10) DEFAULT 'light',
    "teamId" TEXT,
    "phone" VARCHAR(20),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "teams" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" VARCHAR(50) NOT NULL,
    "leaderId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "teams_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_districts" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" VARCHAR(50) NOT NULL,

    CONSTRAINT "admin_districts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "disability_types" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" VARCHAR(50) NOT NULL,

    CONSTRAINT "disability_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "income_brackets" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" VARCHAR(50) NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "income_brackets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "partner_types" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" VARCHAR(50) NOT NULL,

    CONSTRAINT "partner_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "partner_organizations" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "partnerTypeId" TEXT NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "contactName" VARCHAR(50),
    "phone" VARCHAR(20),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "partner_organizations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "categories" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "parentId" TEXT,
    "level" INTEGER NOT NULL,
    "path" VARCHAR(500) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "isLeaf" BOOLEAN NOT NULL DEFAULT false,
    "isInternal" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "targetCount" INTEGER,
    "targetUniquePeople" INTEGER,
    "targetTotalPeople" INTEGER,
    "isPaid" BOOLEAN,
    "assignedUserIds" TEXT[],
    "sessionLabels" TEXT[],
    "extraFieldsDef" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clients" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "clientNumber" VARCHAR(20) NOT NULL,
    "name" VARCHAR(50) NOT NULL,
    "status" "ClientStatus" NOT NULL DEFAULT 'active',
    "closedAt" TIMESTAMP(3),
    "closureReason" VARCHAR(200),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "client_profiles" (
    "clientId" TEXT NOT NULL,
    "gender" "Gender",
    "birthDate" DATE,
    "phone" VARCHAR(20),
    "address" VARCHAR(200),
    "adminDistrictId" TEXT,
    "incomeBracketId" TEXT,
    "hasDisability" BOOLEAN NOT NULL DEFAULT false,
    "note" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "client_profiles_pkey" PRIMARY KEY ("clientId")
);

-- CreateTable
CREATE TABLE "client_disabilities" (
    "clientId" TEXT NOT NULL,
    "disabilityTypeId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "client_disabilities_pkey" PRIMARY KEY ("clientId","disabilityTypeId")
);

-- CreateTable
CREATE TABLE "programs" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "category" "ProgramCategory" NOT NULL,
    "targetGroup" VARCHAR(100),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "programs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "program_records" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "programId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "participantCount" INTEGER NOT NULL,
    "sessionCount" INTEGER NOT NULL DEFAULT 1,
    "note" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "program_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "counseling_records" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "type" "CounselingType" NOT NULL,
    "method" "CounselingMethod" NOT NULL,
    "clientCode" VARCHAR(50),
    "durationMinutes" INTEGER,
    "content" VARCHAR(1000),
    "followUpRequired" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "counseling_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meal_records" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "type" "MealType" NOT NULL,
    "count" INTEGER NOT NULL,
    "note" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "meal_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "visit_records" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "serviceType" "VisitServiceType" NOT NULL,
    "clientCount" INTEGER NOT NULL DEFAULT 1,
    "visitCount" INTEGER NOT NULL DEFAULT 1,
    "durationMinutes" INTEGER,
    "note" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "visit_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "organizations_code_key" ON "organizations"("code");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_organizationId_idx" ON "users"("organizationId");

-- CreateIndex
CREATE INDEX "users_teamId_idx" ON "users"("teamId");

-- CreateIndex
CREATE UNIQUE INDEX "teams_leaderId_key" ON "teams"("leaderId");

-- CreateIndex
CREATE INDEX "teams_organizationId_idx" ON "teams"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "teams_organizationId_name_key" ON "teams"("organizationId", "name");

-- CreateIndex
CREATE INDEX "admin_districts_organizationId_idx" ON "admin_districts"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "admin_districts_organizationId_name_key" ON "admin_districts"("organizationId", "name");

-- CreateIndex
CREATE INDEX "disability_types_organizationId_idx" ON "disability_types"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "disability_types_organizationId_name_key" ON "disability_types"("organizationId", "name");

-- CreateIndex
CREATE INDEX "income_brackets_organizationId_idx" ON "income_brackets"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "income_brackets_organizationId_name_key" ON "income_brackets"("organizationId", "name");

-- CreateIndex
CREATE INDEX "partner_types_organizationId_idx" ON "partner_types"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "partner_types_organizationId_name_key" ON "partner_types"("organizationId", "name");

-- CreateIndex
CREATE INDEX "partner_organizations_organizationId_isActive_idx" ON "partner_organizations"("organizationId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "partner_organizations_organizationId_name_key" ON "partner_organizations"("organizationId", "name");

-- CreateIndex
CREATE INDEX "categories_organizationId_isLeaf_idx" ON "categories"("organizationId", "isLeaf");

-- CreateIndex
CREATE INDEX "categories_parentId_idx" ON "categories"("parentId");

-- CreateIndex
CREATE UNIQUE INDEX "categories_organizationId_path_key" ON "categories"("organizationId", "path");

-- CreateIndex
CREATE INDEX "clients_organizationId_status_idx" ON "clients"("organizationId", "status");

-- CreateIndex
CREATE INDEX "clients_organizationId_name_idx" ON "clients"("organizationId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "clients_organizationId_clientNumber_key" ON "clients"("organizationId", "clientNumber");

-- CreateIndex
CREATE INDEX "client_profiles_adminDistrictId_idx" ON "client_profiles"("adminDistrictId");

-- CreateIndex
CREATE INDEX "client_profiles_incomeBracketId_idx" ON "client_profiles"("incomeBracketId");

-- CreateIndex
CREATE INDEX "client_disabilities_disabilityTypeId_idx" ON "client_disabilities"("disabilityTypeId");

-- CreateIndex
CREATE INDEX "programs_organizationId_isActive_idx" ON "programs"("organizationId", "isActive");

-- CreateIndex
CREATE INDEX "program_records_organizationId_date_idx" ON "program_records"("organizationId", "date");

-- CreateIndex
CREATE INDEX "program_records_programId_date_idx" ON "program_records"("programId", "date");

-- CreateIndex
CREATE INDEX "program_records_userId_date_idx" ON "program_records"("userId", "date");

-- CreateIndex
CREATE INDEX "counseling_records_organizationId_date_idx" ON "counseling_records"("organizationId", "date");

-- CreateIndex
CREATE INDEX "counseling_records_userId_date_idx" ON "counseling_records"("userId", "date");

-- CreateIndex
CREATE INDEX "meal_records_organizationId_date_idx" ON "meal_records"("organizationId", "date");

-- CreateIndex
CREATE INDEX "meal_records_organizationId_type_date_idx" ON "meal_records"("organizationId", "type", "date");

-- CreateIndex
CREATE INDEX "visit_records_organizationId_date_idx" ON "visit_records"("organizationId", "date");

-- CreateIndex
CREATE INDEX "visit_records_userId_date_idx" ON "visit_records"("userId", "date");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "teams"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teams" ADD CONSTRAINT "teams_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teams" ADD CONSTRAINT "teams_leaderId_fkey" FOREIGN KEY ("leaderId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_districts" ADD CONSTRAINT "admin_districts_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disability_types" ADD CONSTRAINT "disability_types_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "income_brackets" ADD CONSTRAINT "income_brackets_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_types" ADD CONSTRAINT "partner_types_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_organizations" ADD CONSTRAINT "partner_organizations_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_organizations" ADD CONSTRAINT "partner_organizations_partnerTypeId_fkey" FOREIGN KEY ("partnerTypeId") REFERENCES "partner_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "categories" ADD CONSTRAINT "categories_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "categories" ADD CONSTRAINT "categories_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clients" ADD CONSTRAINT "clients_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_profiles" ADD CONSTRAINT "client_profiles_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_profiles" ADD CONSTRAINT "client_profiles_adminDistrictId_fkey" FOREIGN KEY ("adminDistrictId") REFERENCES "admin_districts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_profiles" ADD CONSTRAINT "client_profiles_incomeBracketId_fkey" FOREIGN KEY ("incomeBracketId") REFERENCES "income_brackets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_disabilities" ADD CONSTRAINT "client_disabilities_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_disabilities" ADD CONSTRAINT "client_disabilities_disabilityTypeId_fkey" FOREIGN KEY ("disabilityTypeId") REFERENCES "disability_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "programs" ADD CONSTRAINT "programs_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "program_records" ADD CONSTRAINT "program_records_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "program_records" ADD CONSTRAINT "program_records_programId_fkey" FOREIGN KEY ("programId") REFERENCES "programs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "program_records" ADD CONSTRAINT "program_records_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "counseling_records" ADD CONSTRAINT "counseling_records_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "counseling_records" ADD CONSTRAINT "counseling_records_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meal_records" ADD CONSTRAINT "meal_records_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meal_records" ADD CONSTRAINT "meal_records_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visit_records" ADD CONSTRAINT "visit_records_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visit_records" ADD CONSTRAINT "visit_records_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
