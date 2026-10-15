-- 공휴일 캐시를 Firestore(system/holidays · organizations/{id}/customHolidays)에서 PG로 옮긴다.
-- 계획: docs/plans/2026-09-12-firestore-exit-plan.md §2-3 (Firestore 종결 A3)
--
-- additive 변경이다(새 테이블 셋). 배포 순서는 migrate_only(호스티드 러너) → deploy_only
-- (CLAUDE.md 절대 규칙 2).
--   · holidays·holiday_years — 전국 공휴일 전역 캐시. 이관하지 않는다: /api/holidays 가 요청 때
--     공공데이터에서 다시 받아 채운다(스케줄러 syncHolidaysScheduled 폐기).
--   · custom_holidays — 기관 휴일. api/scripts/migrate-custom-holidays.ts 백필이 옮긴다
--     (운영 실측 2026-10-16: 1건, 중복 없음).
--
-- 멱등하게 쓴다(절대 규칙 8). ADD CONSTRAINT 는 IF NOT EXISTS 문법이 없어 DO 블록으로 감싼다.

-- CreateTable
CREATE TABLE IF NOT EXISTS "holidays" (
    "date" VARCHAR(10) NOT NULL,
    "name" VARCHAR(50) NOT NULL,
    "year" INTEGER NOT NULL,

    CONSTRAINT "holidays_pkey" PRIMARY KEY ("date")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "holiday_years" (
    "year" INTEGER NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "holiday_years_pkey" PRIMARY KEY ("year")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "custom_holidays" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "date" VARCHAR(10) NOT NULL,
    "name" VARCHAR(50) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "custom_holidays_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "holidays_year_idx" ON "holidays"("year");

-- 같은 기관에 같은 날짜를 두 번 넣지 않는다
CREATE UNIQUE INDEX IF NOT EXISTS "custom_holidays_organizationId_date_key" ON "custom_holidays"("organizationId", "date");

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "custom_holidays" ADD CONSTRAINT "custom_holidays_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
