-- 마이그레이션 이력과 schema.prisma의 드리프트 보정 (baseline repair).
--
-- 배경
--   빈 PostgreSQL에 기존 마이그레이션 25개를 전부 적용해도 아래 객체가 만들어지지 않았다.
--   운영 DB에는 `prisma db push` 또는 수동 DDL로 들어가 있어 지금까지 드러나지 않았고,
--   유일한 검증 수단이 "운영에 적용해 보기"였다. 2026-09-03 CI에 postgres 컨테이너를
--   붙이면서 통합 테스트 beforeAll이 P2022(users.status 없음)로 죽어 처음 드러났다.
--
--   파장: DB를 새로 세울 수 없다 — 재해 복구·스테이징 구축·신규 리전이 전부 막힌다.
--
-- 이 파일의 DDL은 `prisma migrate diff --from-empty --to-schema-datamodel`이 낸 것을
-- 그대로 옮겼다. 즉 `db push`가 운영에 만들었을 것과 같은 정의다.
--
-- 운영 적용 방법 — 이 DDL을 운영에서 실행하지 않는다.
--   운영에는 이미 객체가 있으므로 적용 표시만 한다:
--     npx prisma migrate resolve --applied 20260903120000_baseline_drift_repair
--   실제 DDL은 빈 DB(신규 환경·CI·로컬)에서만 실행된다.
--   CLAUDE.md 절대 규칙 2에 따라 migration과 deploy는 한 run에 하나씩 분리한다.
--
-- 그럼에도 모든 문을 IF NOT EXISTS로 감쌌다. resolve를 빠뜨리고 실수로 실행해도
-- 기존 객체를 건드리지 않고 통과하도록 하기 위한 안전망이다.
-- (CREATE TYPE에는 IF NOT EXISTS가 없어 DO 블록으로 대신한다.)

-- ── enum: EmploymentStatus ──────────────────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'EmploymentStatus') THEN
    CREATE TYPE "EmploymentStatus" AS ENUM ('active', 'onLeave', 'resigned', 'disabled');
  END IF;
END
$$;

-- ── users: 재직 상태 ────────────────────────────────────────────
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "disabledAt" TIMESTAMP(3);
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "status" "EmploymentStatus" NOT NULL DEFAULT 'active';

-- ── organizations: 활성 회계연도 ────────────────────────────────
ALTER TABLE "organizations" ADD COLUMN IF NOT EXISTS "activeFiscalYear" INTEGER;

-- ── categories: 급식 사업 여부 (영양사 일지 연동 대상) ──────────
ALTER TABLE "categories" ADD COLUMN IF NOT EXISTS "isMealService" BOOLEAN NOT NULL DEFAULT false;

-- ── payments: 테이블 전체가 이력에 없었다 ───────────────────────
CREATE TABLE IF NOT EXISTS "payments" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "uid" TEXT NOT NULL,
    "paymentKey" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "totalAmount" INTEGER NOT NULL,
    "method" VARCHAR(50) NOT NULL,
    "status" VARCHAR(20) NOT NULL,
    "requestedAt" TIMESTAMP(3),
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "payments_paymentKey_key" ON "payments"("paymentKey");
CREATE UNIQUE INDEX IF NOT EXISTS "payments_orderId_key" ON "payments"("orderId");
CREATE INDEX IF NOT EXISTS "payments_organizationId_createdAt_idx" ON "payments"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "payments_uid_idx" ON "payments"("uid");

-- FK는 IF NOT EXISTS를 지원하지 않아 존재 여부를 직접 확인한다.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'payments_organizationId_fkey'
  ) THEN
    ALTER TABLE "payments"
      ADD CONSTRAINT "payments_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "organizations"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END
$$;
