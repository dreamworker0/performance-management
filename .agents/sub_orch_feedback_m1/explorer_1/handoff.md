# Handoff Report: Feedback Model Analysis & Prisma Schema Proposal

## Observation
1. **Firestore `Feedback` Type**: Found in `src/types/feedback.ts:8`. It has the following structure:
   - Optional fields: `organizationId`, `organizationName`, `authorName`, `authorEmail`, `userName`, `userEmail`, `category`, `title`, `imageUrls`, `message`, `reply`, `aiDraft`, `aiMatchedFaqId`, `aiMatchedFaqIndex`, `aiConfidence`, `repliedAt`, `repliedBy`.
   - Required fields: `authorUid`, `content`, `status`.
   - `status` is of type `'unread' | 'read' | 'resolved'`.
2. **PostgreSQL Schema (`api/prisma/schema.prisma`)**:
   - `cuid()` is used for `id`.
   - Table names are mapped to plural snake_case (e.g. `@@map("feedbacks")`).
   - Limits on string lengths using `@db.VarChar(...)` are common (e.g. name is 50, email 255).
   - Foreign keys to `Organization` exist when `organizationId` is present.
   - For user UIDs without strict referential integrity guarantees (like `Payment.uid`), standard string fields are used instead of strict Prisma relations to `User` to avoid FK constraint errors on orphaned data.
3. **Migration Command**: Checked `package.json` and verified that `"api:db:migrate"` exists, mapped to `"npm --prefix api run db:migrate:dev"`.

## Logic Chain
1. To port `Feedback` from Firestore to Prisma, we need an enum for `FeedbackStatus` and a `Feedback` model in `schema.prisma`.
2. The `Feedback` model will include all fields from the Firestore interface. `organizationId` is optional in Firestore, so the Prisma relation should also be optional: `organization Organization? @relation(...)`.
3. `authorUid` will be a standard `String` rather than a relation to `User` to mirror the `Payment.uid` pattern, preventing FK constraint errors during migration if the user was deleted or isn't in PostgreSQL.
4. Large text fields like `content`, `message`, `reply`, and `aiDraft` should use `@db.Text` to accommodate long entries.
5. `scripts/migrate-feedback.ts` will be a one-off script that:
   - Initializes Firebase Admin and Prisma Client.
   - Fetches all documents from the `feedbacks` collection.
   - Maps each document to the Prisma `Feedback` model format (e.g., converting `Timestamp` to JavaScript `Date` objects).
   - Uses `prisma.feedback.upsert()` to insert records while maintaining idempotency.

## Caveats
- Since we are enforcing strict `@db.VarChar` limits (e.g. `255` for emails, `100` for org names), if any Firestore data exceeds these, the migration script might throw errors. The migration script should ideally trim or handle overly long strings, or we just use `@db.Text` if length is highly variable. I propose standard VarChar limits but this is a point of potential failure.
- `aiMatchedFaqIndex` is typed as number, so `Int?` is appropriate. `aiConfidence` is number, so `Float?` is appropriate.

## Conclusion
1. Add `enum FeedbackStatus` to `schema.prisma`:
   ```prisma
   enum FeedbackStatus {
     unread
     read
     resolved
   }
   ```
2. Add `Feedback` model to `schema.prisma`:
   ```prisma
   model Feedback {
     id                String         @id @default(cuid())
     organizationId    String?
     organizationName  String?        @db.VarChar(100)
     authorUid         String         @db.VarChar(128)
     authorName        String?        @db.VarChar(50)
     authorEmail       String?        @db.VarChar(255)
     userName          String?        @db.VarChar(50)
     userEmail         String?        @db.VarChar(255)
     category          String?        @db.VarChar(50)
     title             String?        @db.VarChar(200)
     content           String         @db.Text
     imageUrls         String[]
     message           String?        @db.Text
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

     @@index([organizationId])
     @@index([authorUid])
     @@index([status])
     @@map("feedbacks")
   }
   ```
3. `scripts/migrate-feedback.ts` should iterate over `firestore().collection('feedbacks')`, parsing `createdAt` and `repliedAt` using `.toDate()`, mapping properties to Prisma's format, and using `prisma.feedback.upsert` with the document `id`.

## Verification Method
- **To verify schema**: Run `npm run api:db:migrate` (or `npx prisma format` / `npx prisma validate` inside `api/`) after updating `schema.prisma`.
- **To verify migration**: Run `npx ts-node scripts/migrate-feedback.ts` and then check PostgreSQL `feedbacks` table size against Firestore `feedbacks` collection size.
