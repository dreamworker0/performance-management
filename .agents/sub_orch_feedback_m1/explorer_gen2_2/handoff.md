# Handoff Report: Fix Strategy for Feedback Migration (Iteration 2)

## 1. Observation
- `api/prisma/schema.prisma` contains redundant fields in the `Feedback` model: `userName`, `userEmail`, and `message`. These are legacy fields from Firestore.
- `scripts/migrate-feedback.ts` uses `// @ts-ignore` before the Prisma upsert call, which bypasses type safety.
- Date parsing in the migration script (`data.createdAt?.toDate ? data.createdAt.toDate() : new Date()`) fails to handle valid string/number date formats, falling back to `new Date()` and losing historical dates.
- Foreign Key (FK) constraints on `organizationId` are not handled. If Firestore data contains an `organizationId` that does not exist in the Postgres `Organization` table, Prisma throws a `P2003` constraint error.

## 2. Logic Chain
- **Normalize Schema**: Removing `userName`, `userEmail`, and `message` from `schema.prisma` will eliminate redundancy. To prevent data loss, the migration script must map Firestore's `userName` to `authorName`, `userEmail` to `authorEmail`, and `message` to `content`.
- **Restore Type Safety**: Removing `// @ts-ignore` and the deleted fields from the script's `upsert` payload will restore TypeScript compilation and Prisma client validation.
- **Robust Date Parsing**: Implementing a helper function `parseDate` that checks for `.toDate()`, then falls back to `new Date(d)` for strings/numbers, will prevent the loss of historical dates.
- **FK Error Handling**: Pre-fetching valid `organizationId`s from Postgres and checking against that `Set` before upserting is more performant and cleaner than catching `P2003` exceptions in a loop. If an `organizationId` is invalid, it can safely fall back to `null`.

## 3. Caveats
- After modifying `schema.prisma`, `npx prisma generate` must be run to update the Prisma Client types so that the TypeScript compiler recognizes the removed fields and the migration script types properly.
- The `Feedback` table in Postgres will need a migration generated (e.g. `npx prisma migrate dev` or `prisma db push`) if the database is already provisioned. Ensure we communicate with the Auditor regarding database sync.

## 4. Conclusion
The Worker should implement the following changes:
1. In `api/prisma/schema.prisma`, remove `userName`, `userEmail`, and `message` from the `Feedback` model.
2. In `scripts/migrate-feedback.ts`, implement a robust date parsing function to handle both Firestore `Timestamp` objects and standard ISO strings.
3. Fetch all valid `organizationId`s from Postgres before the loop in `scripts/migrate-feedback.ts` to validate the relations and prevent `P2003` FK constraint errors. Fall back to `null` if the `organizationId` is missing from Postgres.
4. Remove the `// @ts-ignore` comment and update the Prisma payload mapping:
    - Map `data.userName` -> `authorName` (if `authorName` is absent).
    - Map `data.userEmail` -> `authorEmail` (if `authorEmail` is absent).
    - Map `data.message` -> `content` (if `content` is absent).
    - Remove the `userName`, `userEmail`, and `message` mappings from the payload.

## 5. Verification Method
- Run `npx prisma generate` to verify the new schema.
- Run `npx tsc --noEmit` on the `scripts` directory to verify type safety has been restored.
- Execute the migration script against a test DB/Firestore project to confirm dates are properly migrated and no `P2003` errors are thrown.
