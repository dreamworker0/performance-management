-- 실적(PerformanceRecord) soft delete: deletedAt 컬럼 + 필터용 인덱스.
-- 비파괴(nullable 컬럼 추가) — 기존 데이터/쿼리 영향 없음.
-- ⚠️ 배포 순서: 이 마이그레이션을 운영에 먼저 적용한 뒤 API 코드(deletedAt 참조)를 배포해야 한다.

-- AlterTable
ALTER TABLE "performance_records" ADD COLUMN "deletedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "performance_records_organizationId_deletedAt_idx" ON "performance_records"("organizationId", "deletedAt");
