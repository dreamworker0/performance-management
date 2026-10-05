-- 기관 영구 삭제(데이터 파기)를 감사 대상에 추가한다 (CLAUDE.md 절대 규칙 9).
--
-- 2026-10-05 전까지 기관 영구 삭제는 purgedAt 표시만 하고 이용자·실적·상담 데이터를
-- 남겼다. 이제 실제로 파기하므로(organizationPurgeService) 되돌릴 수 없는 행위가 된다 —
-- 누가 언제 어느 기관을 파기했고 표별로 몇 건이 사라졌는지 남긴다.
--
-- 멱등하게 쓴다 (절대 규칙 8) — ALTER TYPE ... ADD VALUE 는 IF NOT EXISTS 를 지원한다(PG 12+).
-- 값을 추가만 하고 같은 트랜잭션에서 쓰지 않으므로 트랜잭션 안에서 안전하다.
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'ORGANIZATION_PURGE';
