-- 실적 내보내기를 감사 대상에 추가한다 (CLAUDE.md 절대 규칙 9).
--
-- 실적 엑셀에는 이용자 이름·이용자번호가 줄줄이 들어간다. 이용자 개인정보 내보내기는
-- 진작 남기고 있었는데(CLIENT_PII_EXPORT) 실적 내보내기는 기록이 없었다.
-- 앞으로는 무엇 때문에 내려받았는지(사유)까지 함께 남긴다.
--
-- 멱등하게 쓴다 (절대 규칙 8) — ALTER TYPE ... ADD VALUE 는 IF NOT EXISTS 를 지원한다(PG 12+).
-- 값을 추가만 하고 같은 트랜잭션에서 쓰지 않으므로 트랜잭션 안에서 안전하다.
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'PERFORMANCE_EXPORT';
