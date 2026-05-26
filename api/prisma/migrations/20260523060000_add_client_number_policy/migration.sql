-- CreateEnum
CREATE TYPE "ClientNumberPolicy" AS ENUM ('AUTO', 'MANUAL', 'HYBRID', 'HIDDEN');

-- AlterTable
ALTER TABLE "organizations" ADD COLUMN "clientNumberPolicy" "ClientNumberPolicy" NOT NULL DEFAULT 'AUTO';
