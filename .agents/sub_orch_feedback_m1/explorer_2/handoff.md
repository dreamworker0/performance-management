# Handoff: Feedback Domain Data Model Analysis

## 1. Observation
- `src/types/feedback.ts` defines the `Feedback` interface. Key fields include: `organizationId`, `authorUid`, `authorName`, `authorEmail`, `userName`, `userEmail`, `content` (and `message` as fallback), `imageUrls`, `status` ('unread' | 'read' | 'resolved'), `reply`, `aiDraft`, `aiMatchedFaqId`, `aiConfidence`, `repliedAt`, `repliedBy`, `createdAt`.
- `api/prisma/schema.prisma` uses conventions like:
  - String `@id @default(cuid())`
  - relations to `Organization` and `User`
  - enum usage for status values.
  - table names mapped to plural snake_case (e.g., `@@map("feedbacks")`).
- `package.json` contains `"api:db:migrate": "npm --prefix api run db:migrate:dev"`.

## 2. Logic Chain
1. **Prisma Model Design**: The Prisma model `Feedback` should match the Firestore `Feedback` interface. `organizationId` and `authorId` (renamed from `authorUid` for Prisma conventions) should be optional relations, as feedbacks might be global or from users whose accounts were deleted. We should use an enum `FeedbackStatus` for the status field. The `content` field should use `@db.Text` to accommodate long feedback messages.
2. **Migration Logic (`scripts/migrate-feedback.ts`)**: 
   - We need a one-off script to read from Firestore `feedbacks` collection and write to PostgreSQL via Prisma.
   - Missing fields in legacy data need fallback: `content` can fallback to `message`, `authorName` can fallback to `userName`, `authorEmail` can fallback to `userEmail`.
   - Firestore `Timestamp` objects need to be converted to JS `Date` objects (`createdAt`, `repliedAt`).
   - We need to check if the referenced `organizationId` and `authorId` (from `authorUid`) exist in Prisma before inserting, to avoid foreign key constraint violations.

## 3. Caveats
- `aiMatchedFaqIndex` is marked as for backward compatibility. It should probably be kept in the schema to avoid losing data, or migrated to `aiMatchedFaqId` if a mapping exists.
- Users who submitted feedback in Firestore might not exist in Prisma if they were deleted. Their feedbacks' `authorId` will need to be `null` or ignored depending on the project's retention policy.
- The `FeedbackStatus` enum needs to be added to `api/prisma/schema.prisma`.

## 4. Conclusion
We should add the `Feedback` model and `FeedbackStatus` enum to `api/prisma/schema.prisma`, update `Organization` and `User` models to include the reverse relations, and then create `scripts/migrate-feedback.ts` to perform the ETL process.

**Proposed Prisma Enum and Model**:
```prisma
enum FeedbackStatus {
  unread
  read
  resolved
}

model Feedback {
  id                String          @id @default(cuid())
  organizationId    String?
  authorId          String?
  authorName        String?         @db.VarChar(50)
  authorEmail       String?         @db.VarChar(255)
  category          String?         @db.VarChar(50)
  title             String?         @db.VarChar(200)
  content           String          @db.Text
  imageUrls         String[]        @default([])
  status            FeedbackStatus  @default(unread)
  reply             String?         @db.Text
  aiDraft           String?         @db.Text
  aiMatchedFaqId    String?         @db.VarChar(100)
  aiMatchedFaqIndex Int?
  aiConfidence      Float?
  repliedAt         DateTime?
  repliedBy         String?         @db.VarChar(50)
  createdAt         DateTime        @default(now())
  updatedAt         DateTime        @updatedAt

  organization      Organization?   @relation(fields: [organizationId], references: [id], onDelete: SetNull)
  author            User?           @relation(fields: [authorId], references: [id], onDelete: SetNull)

  @@index([organizationId, status])
  @@index([authorId])
  @@index([createdAt])
  @@map("feedbacks")
}
```
*(Note: reverse relations `feedbacks Feedback[]` will need to be added to `User` and `Organization` models)*

**Proposed Migration Script Logic**:
1. Init Firebase Admin and Prisma Client.
2. Read all docs from `feedbacks` collection.
3. Map docs:
   - `id` = doc.id
   - `content` = `doc.content || doc.message || ""`
   - `authorName` = `doc.authorName || doc.userName`
   - `authorEmail` = `doc.authorEmail || doc.userEmail`
   - `status` = map `doc.status` to valid enum.
   - Convert `createdAt`, `repliedAt` to `Date`.
4. Validate foreign keys (`organizationId`, `authorUid`) against existing Prisma records. If `authorUid` does not exist in `users`, set `authorId = null` to avoid FK errors.
5. Batch insert via `prisma.feedback.createMany` or iterating `create` to handle individual failures gracefully.

## 5. Verification Method
- Ensure `npx prisma format` and `npx prisma validate` pass after updating `api/prisma/schema.prisma`.
- Run `npm run api:db:migrate` (mapped from `package.json`) to apply the schema.
- Run `tsx scripts/migrate-feedback.ts` on a development database to verify data is correctly migrated.
