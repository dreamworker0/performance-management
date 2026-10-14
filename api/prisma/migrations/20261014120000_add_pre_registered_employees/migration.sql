-- 직원 사전 등록을 Firestore(organizations/{orgId}/preRegistered/*)에서 PG로 옮긴다.
-- 계획: docs/plans/2026-09-12-firestore-exit-plan.md §2-4 (Firestore 종결 A2)
--
-- additive 변경이다(새 테이블 + teams 에 unique 인덱스 하나). 배포 순서는
-- migrate_only → deploy_only (CLAUDE.md 절대 규칙 2). 데이터는 이 마이그레이션이 옮기지 않는다 —
-- api/scripts/migrate-pre-registered.ts 백필을 따로 돌린다.
--
-- 멱등하게 쓴다(절대 규칙 8). ADD CONSTRAINT 는 IF NOT EXISTS 문법이 없어 DO 블록으로 감싼다.

-- CreateTable
CREATE TABLE IF NOT EXISTS "pre_registered_employees" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" VARCHAR(50) NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "teamId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pre_registered_employees_pkey" PRIMARY KEY ("id")
);

-- 같은 기관 안 이메일 중복 금지. (organizationId 로 시작해 기관별 목록 조회 인덱스도 겸한다)
CREATE UNIQUE INDEX IF NOT EXISTS "pre_registered_employees_organizationId_email_key" ON "pre_registered_employees"("organizationId", "email");

-- 복합 FK 대상. id 가 이미 PK 라 중복이 생길 수 없다 — 기존 데이터로 실패하지 않는다.
CREATE UNIQUE INDEX IF NOT EXISTS "teams_organizationId_id_key" ON "teams"("organizationId", "id");

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "pre_registered_employees" ADD CONSTRAINT "pre_registered_employees_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- 같은 기관의 팀만 가리킨다. teamId 가 NULL 이면 MATCH SIMPLE 로 검사를 건너뛴다.
-- NO ACTION: 복합 FK 의 SET NULL 은 NOT NULL organizationId 까지 비우려다 실패한다
-- (20260711000000_add_composite_tenant_fk 와 같은 판단). 팀은 기관 파기 때만 지워지고
-- organizationPurgeService 가 이 표를 먼저 지운다.
DO $$ BEGIN
  ALTER TABLE "pre_registered_employees" ADD CONSTRAINT "pre_registered_employees_organizationId_teamId_fkey" FOREIGN KEY ("organizationId", "teamId") REFERENCES "teams"("organizationId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
