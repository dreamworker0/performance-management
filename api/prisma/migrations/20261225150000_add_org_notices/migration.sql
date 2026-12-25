-- 기관 공지 원본과 받는 사람별 읽음 시각을 저장한다(보낸 공지·공지 모아보기).
-- 그전에는 받는 사람마다 인앱 알림만 남아, 알림을 지우면 공지를 다시 볼 수 없었다.
--
-- additive 변경이다(새 테이블 둘). 배포 순서는 migrate_only → deploy_only(CLAUDE.md 절대 규칙 2).
-- 백필은 없다 — 예전 공지는 원본·보낸 사람이 저장돼 있지 않다.
-- 멱등하게 쓴다(절대 규칙 8).

-- CreateTable
CREATE TABLE IF NOT EXISTS "org_notices" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "senderUid" TEXT,
    "title" VARCHAR(100) NOT NULL,
    "message" VARCHAR(1000) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "org_notices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "org_notice_recipients" (
    "noticeId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "readAt" TIMESTAMP(3),

    CONSTRAINT "org_notice_recipients_pkey" PRIMARY KEY ("noticeId","userId")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "org_notices_organizationId_createdAt_idx" ON "org_notices"("organizationId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "org_notice_recipients_userId_organizationId_readAt_idx" ON "org_notice_recipients"("userId", "organizationId", "readAt");

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "org_notices" ADD CONSTRAINT "org_notices_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- 보낸 사람 계정이 지워져도 공지는 남는다
DO $$ BEGIN
  ALTER TABLE "org_notices" ADD CONSTRAINT "org_notices_senderUid_fkey" FOREIGN KEY ("senderUid") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "org_notice_recipients" ADD CONSTRAINT "org_notice_recipients_noticeId_fkey" FOREIGN KEY ("noticeId") REFERENCES "org_notices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "org_notice_recipients" ADD CONSTRAINT "org_notice_recipients_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
