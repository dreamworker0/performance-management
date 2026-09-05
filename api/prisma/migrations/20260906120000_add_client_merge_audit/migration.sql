-- 이용자 병합을 감사 대상에 추가한다 (CLAUDE.md 절대 규칙 9).
-- 병합은 실적·상담·등록명단을 다른 이용자로 옮기고 원본을 종결하는 되돌리기 어려운 행위다.
--
-- 멱등하게 쓴다 (절대 규칙 8) — ALTER TYPE ... ADD VALUE 는 IF NOT EXISTS 를 지원한다(PG 12+).
-- 이 마이그레이션은 값을 추가만 하고 같은 트랜잭션에서 쓰지 않으므로 트랜잭션 안에서 안전하다.
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'CLIENT_MERGE';
