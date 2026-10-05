-- 감사 로그·실적 변경 이력에 접속 IP (additive).
--
-- 배경 (2026-10-05): 개인정보의 안전성 확보조치 기준 제8조는 접속기록에 접속지 정보(IP)를
-- 요구하는데, 두 로그 모두 IP가 없었다. 기존 행은 null 로 남는다(소급할 수 없다).
--
-- 멱등하게 쓴다 — scripts/check-migration-ddl.ts 가 강제한다.
-- 배포 순서: additive → migrate_only 먼저, 이후 deploy_only. (CLAUDE.md 절대 규칙 2)

ALTER TABLE "audit_logs" ADD COLUMN IF NOT EXISTS "ipAddress" VARCHAR(45);
ALTER TABLE "performance_change_logs" ADD COLUMN IF NOT EXISTS "ipAddress" VARCHAR(45);
