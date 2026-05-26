-- leaf 사업 단위(isLeaf=true)는 같은 (organizationId, fiscalYear) 안에서 name이 유일해야 한다.
-- Prisma는 partial unique index를 미지원하므로 raw SQL로 적용한다.
--
-- 적용 전 반드시 다음 스크립트로 중복을 점검·정리할 것:
--   npx tsx api/scripts/check-duplicate-leaf-names.ts
--
-- 적용 (운영 DB):
--   psql "$DATABASE_URL" -f api/scripts/add-leaf-name-unique-index.sql

CREATE UNIQUE INDEX IF NOT EXISTS categories_org_year_leaf_name_unique
  ON categories ("organizationId", "fiscalYear", "name")
  WHERE "isLeaf" = true;
