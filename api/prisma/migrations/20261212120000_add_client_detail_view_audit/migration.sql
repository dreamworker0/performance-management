-- 비관리자의 이용자 상세 열람을 감사 대상에 추가한다 (CLAUDE.md 절대 규칙 9).
-- 휴대폰 직원 화면 "이용자 찾기" 탭(2026-12)으로 직원이 연락처·주소 원문을 여는 길이 넓어졌다.
--
-- 멱등하게 쓴다 (절대 규칙 8) — ALTER TYPE ... ADD VALUE 는 IF NOT EXISTS 를 지원한다(PG 12+).
-- 값을 추가만 하고 같은 트랜잭션에서 쓰지 않으므로 트랜잭션 안에서 안전하다.
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'CLIENT_DETAIL_VIEW';
