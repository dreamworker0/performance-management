-- 급식 운영일지를 Firestore(mealServiceLogs/*)에서 PG로 옮긴다.
-- 계획: docs/plans/2026-09-12-firestore-exit-plan.md §2-1 (Firestore 종결 A1)
--
-- additive 변경이다(새 테이블 하나). 배포 순서는 migrate_only(호스티드 러너) → deploy_only
-- (CLAUDE.md 절대 규칙 2). 데이터는 api/scripts/migrate-meal-service-logs.ts 백필이 옮긴다.
-- 운영 실측(A0, 2026-10-15): Firestore 문서 1건, 중복·깨진 값 없음.
--
-- categoryId·createdById 에는 FK 를 걸지 않는다 — 사업·직원이 지워져도 지난 일지는 남아야 한다.
-- 쓸 때 서버가 검증하고 이름은 스냅샷 칸에 둔다.
--
-- 멱등하게 쓴다(절대 규칙 8). ADD CONSTRAINT 는 IF NOT EXISTS 문법이 없어 DO 블록으로 감싼다.

-- CreateTable
CREATE TABLE IF NOT EXISTS "meal_service_logs" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "categoryName" VARCHAR(200) NOT NULL,
    "date" VARCHAR(10) NOT NULL,
    "menu" VARCHAR(1000) NOT NULL DEFAULT '',
    "photoUrls" TEXT[],
    "personnel" VARCHAR(500) NOT NULL DEFAULT '',
    "issues" VARCHAR(1000) NOT NULL DEFAULT '',
    "unreceivedReason" VARCHAR(500) NOT NULL DEFAULT '',
    "notes" VARCHAR(1000) NOT NULL DEFAULT '',
    "createdById" TEXT NOT NULL,
    "createdByName" VARCHAR(50) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "meal_service_logs_pkey" PRIMARY KEY ("id")
);

-- 목록: 본인 일지를 최신 날짜순으로
CREATE INDEX IF NOT EXISTS "meal_service_logs_organizationId_createdById_date_idx" ON "meal_service_logs"("organizationId", "createdById", "date" DESC);

-- 같은 사업·날짜에 한 사람이 두 번 쓰지 않는다
CREATE UNIQUE INDEX IF NOT EXISTS "meal_service_logs_organizationId_categoryId_date_createdByI_key" ON "meal_service_logs"("organizationId", "categoryId", "date", "createdById");

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "meal_service_logs" ADD CONSTRAINT "meal_service_logs_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
