-- 폐기된 차량 예약 승인 설정 제거.
-- 과거 add_org_workflow_fields 마이그레이션은 적용 이력 보존을 위해 수정하지 않는다.
ALTER TABLE "organizations"
  DROP COLUMN IF EXISTS "requireReservationApproval";
