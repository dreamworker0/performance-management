-- 담당 팀(assignedTeamIds) 필드 추가 + allowNonAssigneeInput 제거
-- "담당자(개인/팀) 미지정 = 해당 기관 instructor 전원 입력 허용"으로 정책 변경

ALTER TABLE "categories" ADD COLUMN "assignedTeamIds" TEXT[] NOT NULL DEFAULT '{}';

ALTER TABLE "categories" DROP COLUMN IF EXISTS "allowNonAssigneeInput";
