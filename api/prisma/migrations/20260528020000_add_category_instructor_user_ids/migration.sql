-- AlterTable
ALTER TABLE "categories" ADD COLUMN IF NOT EXISTS "instructorUserIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
