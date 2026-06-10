import 'dotenv/config';
import { PrismaClient, FeedbackStatus } from '@prisma/client';
import admin from 'firebase-admin';

// Initialize Firebase Admin
if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.applicationDefault(),
  });
}

const db = admin.firestore();
const prisma = new PrismaClient();

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function parseDate(val: any, fallbackToNow = true): Date | null {
  if (!val) return fallbackToNow ? new Date() : null;
  if (val.toDate && typeof val.toDate === 'function') {
    return val.toDate();
  }
  if (val instanceof Date) return val;
  const parsed = new Date(val);
  if (!isNaN(parsed.getTime())) return parsed;
  return fallbackToNow ? new Date() : null;
}

async function migrateFeedbacks() {
  console.log('Starting Feedback migration...');
  
  const orgs = await prisma.organization.findMany({ select: { id: true } });
  const validOrgIds = new Set(orgs.map(o => o.id));
  
  const snapshot = await db.collection('feedbacks').get();
  
  let successCount = 0;
  let errorCount = 0;
  
  for (const doc of snapshot.docs) {
    const data = doc.data();
    
    try {
      const createdAt = parseDate(data.createdAt, true) as Date;
      const updatedAt = parseDate(data.updatedAt, true) as Date;
      const repliedAt = parseDate(data.repliedAt, false) as Date | null;
      
      let status: FeedbackStatus = FeedbackStatus.unread;
      if (['unread', 'read', 'in_progress', 'resolved'].includes(data.status)) {
        status = data.status as FeedbackStatus;
      }
      
      const content = data.content || data.message || '';
      
      let orgId = data.organizationId || null;
      if (orgId && !validOrgIds.has(orgId)) {
        orgId = null;
      }
      
      await prisma.feedback.upsert({
        where: { id: doc.id },
        update: {
          organizationId: orgId,
          organizationName: data.organizationName || null,
          authorUid: data.authorUid || data.userId || 'unknown_author',
          authorName: data.authorName || null,
          authorEmail: data.authorEmail || null,
          category: data.category || null,
          title: data.title || null,
          content: content,
          imageUrls: Array.isArray(data.imageUrls) ? data.imageUrls : [],
          status: status,
          reply: data.reply || null,
          aiDraft: data.aiDraft || null,
          aiMatchedFaqId: data.aiMatchedFaqId || null,
          aiMatchedFaqIndex: typeof data.aiMatchedFaqIndex === 'number' ? data.aiMatchedFaqIndex : null,
          aiConfidence: typeof data.aiConfidence === 'number' ? data.aiConfidence : null,
          repliedAt: repliedAt,
          repliedBy: data.repliedBy || null,
          createdAt: createdAt,
          updatedAt: updatedAt,
        },
        create: {
          id: doc.id,
          organizationId: orgId,
          organizationName: data.organizationName || null,
          authorUid: data.authorUid || data.userId || 'unknown_author',
          authorName: data.authorName || null,
          authorEmail: data.authorEmail || null,
          category: data.category || null,
          title: data.title || null,
          content: content,
          imageUrls: Array.isArray(data.imageUrls) ? data.imageUrls : [],
          status: status,
          reply: data.reply || null,
          aiDraft: data.aiDraft || null,
          aiMatchedFaqId: data.aiMatchedFaqId || null,
          aiMatchedFaqIndex: typeof data.aiMatchedFaqIndex === 'number' ? data.aiMatchedFaqIndex : null,
          aiConfidence: typeof data.aiConfidence === 'number' ? data.aiConfidence : null,
          repliedAt: repliedAt,
          repliedBy: data.repliedBy || null,
          createdAt: createdAt,
          updatedAt: updatedAt,
        }
      });
      
      successCount++;
    } catch (error) {
      console.error(`Error migrating feedback ${doc.id}:`, error);
      errorCount++;
    }
  }
  
  console.log(`Migration completed. Success: ${successCount}, Errors: ${errorCount}`);
  
  await prisma.$disconnect();
}

migrateFeedbacks().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
