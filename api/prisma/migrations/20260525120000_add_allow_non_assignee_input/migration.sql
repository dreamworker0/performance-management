-- 사업(leaf 포함)에 "담당자 외에도 실적 입력 허용" 옵션 추가.
-- true면 assignedUserIds에 포함되지 않은 instructor도 이 사업에 실적을 입력할 수 있다.
-- 기본값 false: 기존 동작(담당자만 입력 가능) 유지.
ALTER TABLE "categories" ADD COLUMN "allowNonAssigneeInput" BOOLEAN NOT NULL DEFAULT false;
