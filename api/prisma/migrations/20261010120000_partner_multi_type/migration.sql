-- 단체 하나에 유형을 여러 개 붙인다 (additive).
--
-- 배경 (2026-10-10 현장 요청, 9월 회의 때도 나온 건): "미누플레르" 같은 상가가 상가인사
-- 캠페인 대상이면서 후원처이고 자원봉사단체이기도 하다. 단체에 유형이 하나뿐이라
-- 같은 이름을 유형마다 따로 등록해야 했고(20260916120000), 실적도 여러 줄로 나뉘었다.
--
-- 이 마이그레이션은:
--   1. 단체 ↔ 유형 연결 테이블을 만들고 기존 partnerTypeId를 옮겨 담는다.
--   2. partnerTypeId를 NULL 허용으로 푼다 — 새 코드는 첫 유형을 계속 비춰 적지만(옛 코드로
--      되돌려도 깨지지 않게), 컬럼은 후속 마이그레이션에서 지운다.
--   3. (기관, 유형, 이름) UNIQUE를 지운다 — 유형이 여러 개라 이 제약은 의미를 잃었다.
--      같은 이름·같은 유형 중복은 서비스가 409로 막는다.
-- 제약을 넓히기만 하므로 먼저 적용돼도 옛 코드가 그대로 돈다.
--
-- 멱등하게 쓴다 — scripts/check-migration-ddl.ts 가 강제한다.
-- 배포 순서: additive → migrate_only 먼저, 이후 deploy_only. (CLAUDE.md 절대 규칙 2)

CREATE TABLE IF NOT EXISTS "partner_organization_types" (
    "organizationId" TEXT NOT NULL,
    "partnerId" TEXT NOT NULL,
    "partnerTypeId" TEXT NOT NULL,

    CONSTRAINT "partner_organization_types_pkey" PRIMARY KEY ("partnerId", "partnerTypeId")
);

CREATE INDEX IF NOT EXISTS "partner_organization_types_organizationId_idx"
  ON "partner_organization_types" ("organizationId");
CREATE INDEX IF NOT EXISTS "partner_organization_types_partnerTypeId_idx"
  ON "partner_organization_types" ("partnerTypeId");

-- 복합 테넌트 FK — 단체는 반드시 같은 기관 소속. 단체를 지우면 연결도 지운다.
DO $$ BEGIN
  ALTER TABLE "partner_organization_types"
    ADD CONSTRAINT "partner_organization_types_organizationId_partnerId_fkey"
    FOREIGN KEY ("organizationId", "partnerId") REFERENCES "partner_organizations"("organizationId", "id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

-- 쓰이는 유형은 지울 수 없다(예전 단일 FK와 같은 RESTRICT).
DO $$ BEGIN
  ALTER TABLE "partner_organization_types"
    ADD CONSTRAINT "partner_organization_types_partnerTypeId_fkey"
    FOREIGN KEY ("partnerTypeId") REFERENCES "partner_types"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null;
END $$;

-- 기존 단일 유형을 옮겨 담는다. 다시 돌려도 이미 있는 연결은 건너뛴다.
INSERT INTO "partner_organization_types" ("organizationId", "partnerId", "partnerTypeId")
SELECT "organizationId", "id", "partnerTypeId"
FROM "partner_organizations"
WHERE "partnerTypeId" IS NOT NULL
ON CONFLICT DO NOTHING;

ALTER TABLE "partner_organizations" ALTER COLUMN "partnerTypeId" DROP NOT NULL;

DROP INDEX IF EXISTS "partner_organizations_organizationId_partnerTypeId_name_key";
