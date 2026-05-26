/*
  Warnings:

  - You are about to drop the column `clientCode` on the `counseling_records` table. All the data in the column will be lost.
  - You are about to drop the `meal_records` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `program_records` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `programs` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `visit_records` table. If the table is not empty, all the data it contains will be lost.

*/
-- DropForeignKey
ALTER TABLE "meal_records" DROP CONSTRAINT "meal_records_organizationId_fkey";

-- DropForeignKey
ALTER TABLE "meal_records" DROP CONSTRAINT "meal_records_userId_fkey";

-- DropForeignKey
ALTER TABLE "program_records" DROP CONSTRAINT "program_records_organizationId_fkey";

-- DropForeignKey
ALTER TABLE "program_records" DROP CONSTRAINT "program_records_programId_fkey";

-- DropForeignKey
ALTER TABLE "program_records" DROP CONSTRAINT "program_records_userId_fkey";

-- DropForeignKey
ALTER TABLE "programs" DROP CONSTRAINT "programs_organizationId_fkey";

-- DropForeignKey
ALTER TABLE "visit_records" DROP CONSTRAINT "visit_records_organizationId_fkey";

-- DropForeignKey
ALTER TABLE "visit_records" DROP CONSTRAINT "visit_records_userId_fkey";

-- AlterTable
ALTER TABLE "counseling_records" DROP COLUMN "clientCode",
ADD COLUMN     "clientId" TEXT;

-- DropTable
DROP TABLE "meal_records";

-- DropTable
DROP TABLE "program_records";

-- DropTable
DROP TABLE "programs";

-- DropTable
DROP TABLE "visit_records";

-- DropEnum
DROP TYPE "MealType";

-- DropEnum
DROP TYPE "ProgramCategory";

-- DropEnum
DROP TYPE "VisitServiceType";

-- CreateIndex
CREATE INDEX "counseling_records_clientId_idx" ON "counseling_records"("clientId");

-- AddForeignKey
ALTER TABLE "counseling_records" ADD CONSTRAINT "counseling_records_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;
