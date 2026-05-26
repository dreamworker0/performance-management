-- 카테고리 회계연도 스코프 + 단계 정책 가변화
--
-- 변경 요약
-- 1) organizations.categoryLevelCount 제거(있을 때만)
-- 2) category_year_policies 신규 테이블 (orgId + fiscalYear → levelLabels[])
--    기존 organizations.categoryLevelCount 값(없으면 4)을 2026년 정책으로 이관 (기본 라벨)
-- 3) categories.fiscalYear 추가, 모든 기존 row를 2026으로 백필
-- 4) categories 유니크/인덱스를 (orgId, fiscalYear, path) 기준으로 갱신
--
-- 회계연도는 항상 양력 1월 시작(고정).

-- 1) category_year_policies 테이블
CREATE TABLE "category_year_policies" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "fiscalYear" INTEGER NOT NULL,
  "levelLabels" TEXT[] NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "category_year_policies_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "category_year_policies_organizationId_fiscalYear_key"
  ON "category_year_policies"("organizationId", "fiscalYear");
CREATE INDEX "category_year_policies_organizationId_idx"
  ON "category_year_policies"("organizationId");

ALTER TABLE "category_year_policies"
  ADD CONSTRAINT "category_year_policies_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 2-1) 기존 organizations.categoryLevelCount → 2026년 CategoryYearPolicy 1행 백필
--      categoryLevelCount 컬럼이 있는 경우: 그 값으로 라벨 구성
--      없는 경우: 기본값 4단계로 백필
DO $$
DECLARE
  has_column BOOLEAN;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'organizations' AND column_name = 'categoryLevelCount'
  ) INTO has_column;

  IF has_column THEN
    EXECUTE $sql$
      INSERT INTO "category_year_policies" ("id", "organizationId", "fiscalYear", "levelLabels", "updatedAt")
      SELECT
        'cylp_' || substr(md5(random()::text || clock_timestamp()::text), 1, 20),
        o."id",
        2026,
        CASE
          WHEN o."categoryLevelCount" = 3 THEN ARRAY['대분류','중분류','소분류']
          WHEN o."categoryLevelCount" = 5 THEN ARRAY['대분류','중분류','소분류','세목','세부사업']
          WHEN o."categoryLevelCount" = 2 THEN ARRAY['대분류','중분류']
          WHEN o."categoryLevelCount" = 1 THEN ARRAY['사업명']
          ELSE ARRAY['대분류','중분류','소분류','세목']
        END,
        CURRENT_TIMESTAMP
      FROM "organizations" o
    $sql$;
    EXECUTE 'ALTER TABLE "organizations" DROP COLUMN "categoryLevelCount"';
  ELSE
    INSERT INTO "category_year_policies" ("id", "organizationId", "fiscalYear", "levelLabels", "updatedAt")
    SELECT
      'cylp_' || substr(md5(random()::text || clock_timestamp()::text), 1, 20),
      o."id",
      2026,
      ARRAY['대분류','중분류','소분류','세목'],
      CURRENT_TIMESTAMP
    FROM "organizations" o;
  END IF;
END $$;

-- 3) categories.fiscalYear 추가 + 백필
ALTER TABLE "categories" ADD COLUMN "fiscalYear" INTEGER;
UPDATE "categories" SET "fiscalYear" = 2026 WHERE "fiscalYear" IS NULL;
ALTER TABLE "categories" ALTER COLUMN "fiscalYear" SET NOT NULL;

-- 4) 인덱스/유니크 갱신
DROP INDEX IF EXISTS "categories_organizationId_path_key";
DROP INDEX IF EXISTS "categories_organizationId_isLeaf_idx";

CREATE UNIQUE INDEX "categories_organizationId_fiscalYear_path_key"
  ON "categories"("organizationId", "fiscalYear", "path");
CREATE INDEX "categories_organizationId_fiscalYear_isLeaf_idx"
  ON "categories"("organizationId", "fiscalYear", "isLeaf");
CREATE INDEX "categories_organizationId_fiscalYear_idx"
  ON "categories"("organizationId", "fiscalYear");
