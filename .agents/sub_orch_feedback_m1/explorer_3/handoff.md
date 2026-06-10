# Handoff: Feedback Migration Phase 1 - Model Analysis

## 1. Observation
- `src/types/feedback.ts` defines `Feedback` and `CreateFeedbackData` interfaces.
- The `Feedback` interface contains fields such as `organizationId`, `authorUid`, `status` (unread | read | resolved), `category`, `title`, `content`, `message`, `imageUrls`, AI-related fields (`aiDraft`, `aiMatchedFaqId`, etc.), and metadata.
- `src/lib/firestore/feedbacks.ts` shows `in_progress` is also used as a status in `getUnreadFeedbacksCount` (`where('status', 'in', ['unread', 'in_progress'])`).
- `api/prisma/schema.prisma` uses lowercase/camelCase for enums (e.g., `active`, `onLeave`) and specific `VarChar` limits for strings.
- `package.json` contains the migration script `api:db:migrate` (`npm --prefix api run db:migrate:dev`).

## 2. Logic Chain
- To migrate Firestore `Feedback` into PostgreSQL using Prisma, we need to add a `Feedback` model and `FeedbackStatus` enum to `api/prisma/schema.prisma`.
- We must match the Prisma style: mapping table name to plural `feedbacks`, adding indices on foreign keys (`organizationId`, `authorUid`), and mapping `authorUid` to `User.id`.
- The `FeedbackStatus` enum needs to accommodate the strings used in Firestore: `unread`, `read`, `in_progress`, and `resolved`.
- The existing Firestore models don't guarantee all fields are present. Therefore, many fields like `organizationId`, `title`, and `reply` should be optional in Prisma. `content` and `message` seem to be used interchangeably, so both should be supported, or mapped to one.
- Since we need a one-off migration, `scripts/migrate-feedback.ts` should be created. It will initialize `firebase-admin` to fetch documents from `feedbacks` collection, transform Firebase Timestamps to JavaScript Dates, handle optional fields, and `upsert` or `createMany` them using `@prisma/client`.

## 3. Caveats
- `content` vs `message`: The Firestore type has `content: string` and `message?: string`. They might have duplicate data or represent the same thing. The Prisma model proposes both to prevent data loss.
- `imageUrls`: Prisma on Postgres supports `String[]`. This maps cleanly to Firestore's array of strings.
- `User` model will need a new back-relation field: `feedbacks Feedback[] @relation("UserFeedbacks")` to satisfy Prisma's bidirectional requirement.
- `aiMatchedFaqIndex` is noted as "하위 호환성 유지용 (기존 데이터)". It should be included in Prisma to ensure older Firestore records are not lost.

## 4. Conclusion
We should propose the following additions to `schema.prisma`:

```prisma
model Feedback {
  id                String         @id @default(cuid())
  organizationId    String?
  authorUid         String
  authorName        String?        @db.VarChar(50)
  authorEmail       String?        @db.VarChar(255)
  userName          String?        @db.VarChar(50)
  userEmail         String?        @db.VarChar(255)
  category          String?        @db.VarChar(50)
  type              String?        @db.VarChar(50)
  title             String?        @db.VarChar(200)
  content           String?        @db.Text
  message           String?        @db.Text
  imageUrls         String[]       @default([])
  status            FeedbackStatus @default(unread)
  reply             String?        @db.Text
  aiDraft           String?        @db.Text
  aiMatchedFaqId    String?
  aiMatchedFaqIndex Int?
  aiConfidence      Float?
  repliedAt         DateTime?
  repliedBy         String?        @db.VarChar(50)
  createdAt         DateTime       @default(now())
  updatedAt         DateTime       @updatedAt

  organization      Organization?  @relation(fields: [organizationId], references: [id])
  author            User?          @relation("UserFeedbacks", fields: [authorUid], references: [id])

  @@index([organizationId])
  @@index([authorUid])
  @@index([status])
  @@map("feedbacks")
}

enum FeedbackStatus {
  unread
  read
  in_progress
  resolved
}
```
*Note: Ensure to add `feedbacks Feedback[] @relation("UserFeedbacks")` to `User` and `feedbacks Feedback[]` to `Organization` if required by Prisma rules.*

### Migration Script Outline (`scripts/migrate-feedback.ts`)
1. Import `getFirestore` from `firebase-admin/firestore`.
2. Import `PrismaClient` from `../api/prisma/client` or `@prisma/client`.
3. Fetch all docs from the `feedbacks` Firestore collection.
4. Iterate over documents:
   - Extract `data()`.
   - Convert `createdAt` and `repliedAt` (Firestore Timestamps) to JavaScript `Date` objects using `.toDate()`.
   - Map `status` to appropriate lowercase strings (handling missing/undefined statuses as `unread`).
   - Use `prisma.feedback.upsert()` with `id: doc.id` to safely run the script multiple times without inserting duplicates.
5. Provide logging for success and error records.

## 5. Verification Method
- Execute the migration script using `npx tsx scripts/migrate-feedback.ts` to see if records map correctly.
- Ensure Prisma schema validation passes: `npm run tsc` inside `api` folder and `npx prisma validate`.
- Inspect Postgres DB locally using Prisma Studio or equivalent to verify the `feedbacks` data matches Firestore.
