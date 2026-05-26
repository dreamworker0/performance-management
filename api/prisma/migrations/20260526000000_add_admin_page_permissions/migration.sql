-- AlterTable: 사용자 테이블에 관리자 화면 접근 권한 JSON 필드 추가
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "adminPagePermissions" JSONB;
