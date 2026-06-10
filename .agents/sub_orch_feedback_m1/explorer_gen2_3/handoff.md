# Handoff Report: Feedback Migration Fix Strategy

## Observation
1. In `api/prisma/schema.prisma`, the `Feedback` model (lines 452-458) contains the fields `userName`, `userEmail`, and `message`.
2. In `scripts/migrate-feedback.ts`, the script uses `@ts-ignore` (line 37) to bypass type checking during the Prisma `upsert`.
3. In `scripts/migrate-feedback.ts`, date parsing (lines 26-28) is limited to `.toDate()` or defaults to `new Date()`. String formats (like ISO dates) are not properly converted to Date objects, causing historical data loss if they are stored as strings.
4. In `scripts/migrate-feedback.ts`, the `upsert` operation sets `organizationId: data.organizationId || null` without checking if the organization actually exists in the PostgreSQL database, leading to potential Prisma `P2003` foreign key constraint errors.

## Logic Chain
1. **Normalize schema.prisma**: Removing `userName`, `userEmail`, and `message` from the `Feedback` model will eliminate redundancy. `authorName`, `authorEmail`, and `content` should be used instead.
2. **Restore Type Safety**: Removing the redundant fields from the `upsert` payload will match the updated schema, making the `@ts-ignore` directive unnecessary and restoring type safety.
3. **Robust Date Parsing**: A helper function that handles both Firestore `Timestamp.toDate()` and standard string/number parsing `new Date(val)` will preserve historical dates accurately.
4. **FK Error Handling**: By keeping a cache (`Set`) of verified `organizationId`s or catching the `P2003` error specifically, the script can gracefully handle invalid foreign keys (e.g., setting `organizationId` to `null` instead of crashing).

## Caveats
- After modifying the Prisma schema, the worker must run `npx prisma db push` (or create a migration) and `npx prisma generate` to update the Prisma client types before running the migration script.
- The date helper should ensure `new Date(val)` results in a valid date (e.g., `!isNaN(date.getTime())`), otherwise fallback to `new Date()`.

## Conclusion
The Worker should implement the following changes:
1. Delete `userName`, `userEmail`, and `message` fields from the `Feedback` model in `api/prisma/schema.prisma`.
2. Update `scripts/migrate-feedback.ts` to:
   - Remove `@ts-ignore`.
   - Remove `userName`, `userEmail`, and `message` from the `update` and `create` blocks in the `upsert`.
   - Add a robust date parsing utility `parseDate(val)` that handles Firestore Timestamps, strings, and falls back to `new Date()`. Use it for `createdAt`, `updatedAt`, and `repliedAt`.
   - Implement FK error handling by catching `Prisma.PrismaClientKnownRequestError` with code `P2003` and retrying with `organizationId: null`, or pre-validate `organizationId` against the `Organization` table using a Set cache.

## Verification Method
- Run `npx prisma generate` to verify the schema compiles without errors.
- Run `npx tsc --noEmit` to verify type safety in `scripts/migrate-feedback.ts`.
- Execute `npx ts-node scripts/migrate-feedback.ts` and ensure no `P2003` errors crash the script and the records are migrated successfully.
