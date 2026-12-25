-- 집계(AGGREGATE) 실적의 성별 미상 인원 칸.
-- 캠페인처럼 성별을 세지 못한 인원을 남·여에 억지로 나눠 적지 않도록 무료·유료별로 하나씩 둔다.
--
-- additive 변경이다(nullable 칸 둘, 기본값 없음 — 기존 행은 고치지 않는다).
-- 배포 순서는 migrate_only → deploy_only(절대 규칙 2). 멱등하게 쓴다(절대 규칙 8).

ALTER TABLE "performance_records" ADD COLUMN IF NOT EXISTS "freeUnknownCount" INTEGER;
ALTER TABLE "performance_records" ADD COLUMN IF NOT EXISTS "paidUnknownCount" INTEGER;
