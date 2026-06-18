-- CreateEnum
CREATE TYPE "FeedbackStatus" AS ENUM ('unread', 'read', 'in_progress', 'resolved');

-- CreateTable
CREATE TABLE "feedbacks" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT,
    "organizationName" VARCHAR(100),
    "authorUid" VARCHAR(128) NOT NULL,
    "authorName" VARCHAR(50),
    "authorEmail" VARCHAR(255),
    "category" VARCHAR(50),
    "title" VARCHAR(200),
    "content" TEXT NOT NULL,
    "imageUrls" TEXT[],
    "status" "FeedbackStatus" NOT NULL DEFAULT 'unread',
    "reply" TEXT,
    "aiDraft" TEXT,
    "aiMatchedFaqId" TEXT,
    "aiMatchedFaqIndex" INTEGER,
    "aiConfidence" DOUBLE PRECISION,
    "repliedAt" TIMESTAMP(3),
    "repliedBy" VARCHAR(50),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "feedbacks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "feedbacks_organizationId_idx" ON "feedbacks"("organizationId");

-- CreateIndex
CREATE INDEX "feedbacks_authorUid_idx" ON "feedbacks"("authorUid");

-- CreateIndex
CREATE INDEX "feedbacks_status_idx" ON "feedbacks"("status");

-- AddForeignKey
ALTER TABLE "feedbacks" ADD CONSTRAINT "feedbacks_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
