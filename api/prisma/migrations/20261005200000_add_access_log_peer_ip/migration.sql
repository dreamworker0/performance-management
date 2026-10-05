-- 감사 로그·실적 변경 이력에 peer IP (additive).
--
-- 배경 (2026-10-05): ipAddress 는 X-Forwarded-For 오른쪽 두 번째(Hosting 이 본 클라이언트)라
-- run.app 주소로 직접 부르면서 헤더를 위조하면 그 값이 남는다. Hosting rewrite 를 쓰는 한
-- run.app 직접 접근은 인프라로 막을 수 없다(기본 URL·ingress 제한 모두 Hosting 을 끊는다).
-- 맨 오른쪽 홉(peer)은 Cloud Run 앞단이 직접 덧붙여 위조할 수 없으므로 함께 남긴다 —
-- peerIp 가 구글 대역이면 Hosting 경유라 ipAddress 를 믿고, 아니면 peerIp 가 진짜 출처다.
-- 기존 행은 null 로 남는다(소급할 수 없다).
--
-- 멱등하게 쓴다 — scripts/check-migration-ddl.ts 가 강제한다.
-- 배포 순서: additive → migrate_only 먼저, 이후 deploy_only. (CLAUDE.md 절대 규칙 2)

ALTER TABLE "audit_logs" ADD COLUMN IF NOT EXISTS "peerIp" VARCHAR(45);
ALTER TABLE "performance_change_logs" ADD COLUMN IF NOT EXISTS "peerIp" VARCHAR(45);
