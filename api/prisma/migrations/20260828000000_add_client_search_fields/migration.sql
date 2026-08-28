-- 이용자 검색 결과 표시 항목(기관 설정) — 비파괴 additive.
-- null이면 기존 화면과 같은 기본 조합(성별·나이·연락처)을 쓴다.

ALTER TABLE "organizations"
  ADD COLUMN "clientSearchFields" JSONB;
