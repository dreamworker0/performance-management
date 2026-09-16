-- 단체명을 유형별로만 유일하게 한다.
--
-- 같은 이름의 단체가 유형을 달리해 존재하는 경우가 있다(예: "미누플레르"가 상가이면서
-- 후원처). 기관+이름 UNIQUE 때문에 둘째를 아예 등록할 수 없었다.
--
-- 순서: 새 인덱스를 먼저 만들고 옛 것을 지운다. 제약이 넓어지기만 하므로
-- 마이그레이션이 먼저 적용돼도 옛 코드가 그대로 돈다(절대 규칙 2의 additive 경로).
--
-- 멱등하게 쓴다(절대 규칙 8) — 이미 있으면 그냥 지나간다.
CREATE UNIQUE INDEX IF NOT EXISTS "partner_organizations_organizationId_partnerTypeId_name_key"
  ON "partner_organizations" ("organizationId", "partnerTypeId", "name");

-- 이름만으로 찾는 경로가 남아 있다(실적 일괄 등록의 단체명 매칭). 유니크가 사라지면
-- 그 조회가 인덱스를 잃으므로 일반 인덱스로 대체한다.
CREATE INDEX IF NOT EXISTS "partner_organizations_organizationId_name_idx"
  ON "partner_organizations" ("organizationId", "name");

DROP INDEX IF EXISTS "partner_organizations_organizationId_name_key";
