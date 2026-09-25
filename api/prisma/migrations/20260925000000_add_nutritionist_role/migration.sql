-- UserRole 에 영양사(nutritionist)를 추가한다 — 마이그레이션 이력 누락 보정 (2026-09-25).
--
-- schema.prisma 의 UserRole 에는 nutritionist 가 있는데, 20260523040114_m1_domain_expansion 이
-- 5개 값으로 타입을 만든 뒤 이 값을 더하는 마이그레이션이 한 번도 없었다. 운영 DB 에는 이력 밖에서
-- 들어가 있어 동작했지만, 빈 DB 에 이력을 처음부터 적용하면(재해 복구·새 환경·야간 E2E 시드)
-- 영양사 계정을 만들 수 없다. 야간 E2E 를 실제 DB 로 돌리자마자 드러났다(22P02).
--
-- IF NOT EXISTS 라 값이 이미 있는 운영 DB 에서는 아무 일도 하지 않는다(멱등 — CLAUDE.md 절대 규칙 8).
ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'nutritionist';
