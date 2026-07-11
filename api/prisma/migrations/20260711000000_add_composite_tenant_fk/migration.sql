-- 복합 테넌트 FK 제약 (P2 6.1)
-- 자식 레코드의 (organizationId, clientId/partnerId)가 참조 대상의 (organizationId, id)와
-- 일치해야 하도록 강제한다. 타 기관 이용자/단체를 자기 기관 실적·상담·명단에 연결하는
-- 교차 기관 참조를 DB 레벨에서 차단(애플리케이션 검증의 심층 방어).
-- nullable 참조(외부인 상담·집계/직원 실적)는 Postgres MATCH SIMPLE로 FK 검사가 자동 통과된다.
-- onDelete: 기존 SET NULL → NO ACTION (복합 FK의 SET NULL은 NOT NULL organizationId까지
-- 널화하려다 실패하며, 참조 이용자/단체 삭제는 앱·CHECK 제약이 이미 차단하므로 안전).
-- program_enrollments만 CASCADE 유지(명단만 있는 이용자는 삭제 가능·명단 동반 삭제).

-- DropForeignKey
ALTER TABLE "counseling_records" DROP CONSTRAINT "counseling_records_clientId_fkey";

-- DropForeignKey
ALTER TABLE "performance_records" DROP CONSTRAINT "performance_records_clientId_fkey";

-- DropForeignKey
ALTER TABLE "performance_records" DROP CONSTRAINT "performance_records_partnerId_fkey";

-- DropForeignKey
ALTER TABLE "program_enrollments" DROP CONSTRAINT "program_enrollments_clientId_fkey";

-- CreateIndex
CREATE UNIQUE INDEX "clients_organizationId_id_key" ON "clients"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "partner_organizations_organizationId_id_key" ON "partner_organizations"("organizationId", "id");

-- AddForeignKey
ALTER TABLE "counseling_records" ADD CONSTRAINT "counseling_records_organizationId_clientId_fkey" FOREIGN KEY ("organizationId", "clientId") REFERENCES "clients"("organizationId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_records" ADD CONSTRAINT "performance_records_organizationId_clientId_fkey" FOREIGN KEY ("organizationId", "clientId") REFERENCES "clients"("organizationId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "performance_records" ADD CONSTRAINT "performance_records_organizationId_partnerId_fkey" FOREIGN KEY ("organizationId", "partnerId") REFERENCES "partner_organizations"("organizationId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "program_enrollments" ADD CONSTRAINT "program_enrollments_organizationId_clientId_fkey" FOREIGN KEY ("organizationId", "clientId") REFERENCES "clients"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
