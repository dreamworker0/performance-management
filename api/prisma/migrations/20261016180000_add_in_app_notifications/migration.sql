-- 인앱 알림을 Firestore(notifications)에서 PG로 옮긴다.
-- 계획: docs/plans/2026-09-12-firestore-exit-plan.md §2-2 (Firestore 종결 A4)
--
-- additive 변경이다(새 테이블 하나). 배포 순서는 migrate_only(호스티드 러너) → deploy_only
-- (CLAUDE.md 절대 규칙 2). 백필은 없다 — 운영 실측(2026-10-16) Firestore notifications 0건.
--
-- 멱등하게 쓴다(절대 규칙 8). ADD CONSTRAINT 는 IF NOT EXISTS 문법이 없어 DO 블록으로 감싼다.

-- CreateTable
CREATE TABLE IF NOT EXISTS "in_app_notifications" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "targetUid" TEXT NOT NULL,
    "type" VARCHAR(40) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "message" VARCHAR(2000) NOT NULL,
    "read" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "in_app_notifications_pkey" PRIMARY KEY ("id")
);

-- 알림 종의 두 조회(미읽음 10건 · 최근 20건)가 모두 이 인덱스의 앞부분을 쓴다
CREATE INDEX IF NOT EXISTS "in_app_notifications_targetUid_organizationId_read_createdA_idx" ON "in_app_notifications"("targetUid", "organizationId", "read", "createdAt" DESC);

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "in_app_notifications" ADD CONSTRAINT "in_app_notifications_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- 사용자가 지워지면 그 사람 알림도 함께 지운다
DO $$ BEGIN
  ALTER TABLE "in_app_notifications" ADD CONSTRAINT "in_app_notifications_targetUid_fkey" FOREIGN KEY ("targetUid") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
