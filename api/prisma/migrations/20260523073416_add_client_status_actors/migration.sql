-- AlterTable
ALTER TABLE "clients" ADD COLUMN     "closedByUserId" TEXT,
ADD COLUMN     "reactivatedAt" TIMESTAMP(3),
ADD COLUMN     "reactivatedByUserId" TEXT;

-- AddForeignKey
ALTER TABLE "clients" ADD CONSTRAINT "clients_closedByUserId_fkey" FOREIGN KEY ("closedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clients" ADD CONSTRAINT "clients_reactivatedByUserId_fkey" FOREIGN KEY ("reactivatedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
