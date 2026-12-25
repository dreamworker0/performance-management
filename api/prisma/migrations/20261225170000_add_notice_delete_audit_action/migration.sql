-- 보낸 공지 삭제를 감사 대상에 추가한다(2026-12-25 사용자 요청).
-- 모든 직원의 공지 목록·알림에서 사라지고 되돌릴 수 없어, 누가 지웠는지 남긴다.
--
-- 멱등하게 쓴다 (절대 규칙 8) — ALTER TYPE ... ADD VALUE 는 IF NOT EXISTS 를 지원한다(PG 12+).
-- 값을 추가만 하고 같은 트랜잭션에서 쓰지 않으므로 트랜잭션 안에서 안전하다.
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'NOTICE_DELETE';
